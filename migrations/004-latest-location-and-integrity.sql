-- Additive live state. History is never deleted or rewritten by this migration.
-- Match the write path lock order: trip -> account -> GPS. Taking history
-- locks first could deadlock an in-flight trip GPS write during later ALTERs.
-- This is a maintenance-window migration, not an online index build.
LOCK TABLE trips IN ACCESS EXCLUSIVE MODE;
LOCK TABLE app_users IN ACCESS EXCLUSIVE MODE;
LOCK TABLE trip_locations, user_locations IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE trip_latest_locations (
 trip_id uuid PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 latitude numeric(10,7) NOT NULL CHECK(latitude BETWEEN -90 AND 90),
 longitude numeric(10,7) NOT NULL CHECK(longitude BETWEEN -180 AND 180),
 accuracy_meters numeric(8,2) CHECK(accuracy_meters>=0),
 recorded_at timestamptz NOT NULL
);
CREATE TABLE user_latest_locations (
 user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 latitude numeric(10,7) NOT NULL CHECK(latitude BETWEEN -90 AND 90),
 longitude numeric(10,7) NOT NULL CHECK(longitude BETWEEN -180 AND 180),
 accuracy_meters numeric(8,2) CHECK(accuracy_meters>=0),
 recorded_at timestamptz NOT NULL
);
-- id refers to the source observation but deliberately has no history FK:
-- an explicitly approved history purge must not cascade into newer live state.
CREATE FUNCTION maintain_trip_latest_location() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 INSERT INTO trip_latest_locations AS l(trip_id,id,latitude,longitude,accuracy_meters,recorded_at)
 VALUES(NEW.trip_id,NEW.id,NEW.latitude,NEW.longitude,NEW.accuracy_meters,NEW.recorded_at)
 ON CONFLICT(trip_id) DO UPDATE SET id=EXCLUDED.id,latitude=EXCLUDED.latitude,
 longitude=EXCLUDED.longitude,accuracy_meters=EXCLUDED.accuracy_meters,recorded_at=EXCLUDED.recorded_at
 WHERE (EXCLUDED.recorded_at,EXCLUDED.id)>(l.recorded_at,l.id);
 RETURN NEW;
END $$;
CREATE FUNCTION maintain_user_latest_location() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 INSERT INTO user_latest_locations AS l(user_id,id,latitude,longitude,accuracy_meters,recorded_at)
 VALUES(NEW.user_id,NEW.id,NEW.latitude,NEW.longitude,NEW.accuracy_meters,NEW.recorded_at)
 ON CONFLICT(user_id) DO UPDATE SET id=EXCLUDED.id,latitude=EXCLUDED.latitude,
 longitude=EXCLUDED.longitude,accuracy_meters=EXCLUDED.accuracy_meters,recorded_at=EXCLUDED.recorded_at
 WHERE (EXCLUDED.recorded_at,EXCLUDED.id)>(l.recorded_at,l.id);
 RETURN NEW;
END $$;
CREATE TRIGGER trip_location_live_state AFTER INSERT ON trip_locations FOR EACH ROW EXECUTE FUNCTION maintain_trip_latest_location();
CREATE TRIGGER user_location_live_state AFTER INSERT ON user_locations FOR EACH ROW EXECUTE FUNCTION maintain_user_latest_location();
ALTER TABLE user_locations ALTER COLUMN recorded_at SET DEFAULT clock_timestamp();
CREATE INDEX trip_locations_history_page_idx ON trip_locations(trip_id,recorded_at DESC,id DESC);
CREATE INDEX user_locations_history_page_idx ON user_locations(user_id,recorded_at DESC,id DESC);
-- Keep all legacy rows, including any invalid historical observations. Only valid
-- coordinates participate in live state. New history inserts enforce these rules.
INSERT INTO trip_latest_locations SELECT DISTINCT ON(trip_id) trip_id,id,latitude,longitude,accuracy_meters,recorded_at
 FROM trip_locations WHERE latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180 AND (accuracy_meters IS NULL OR accuracy_meters>=0)
 ORDER BY trip_id,recorded_at DESC,id DESC;
INSERT INTO user_latest_locations SELECT DISTINCT ON(user_id) user_id,id,latitude,longitude,accuracy_meters,recorded_at
 FROM user_locations WHERE latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180 AND (accuracy_meters IS NULL OR accuracy_meters>=0)
 ORDER BY user_id,recorded_at DESC,id DESC;
ALTER TABLE trip_locations ADD CONSTRAINT trip_location_coordinates CHECK(latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180 AND (accuracy_meters IS NULL OR accuracy_meters>=0)) NOT VALID;
ALTER TABLE user_locations ADD CONSTRAINT user_location_coordinates CHECK(latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180 AND (accuracy_meters IS NULL OR accuracy_meters>=0)) NOT VALID;
ALTER TABLE buses ADD CONSTRAINT bus_capacity_bounds CHECK(capacity BETWEEN 1 AND 1000) NOT VALID;
ALTER TABLE trips ADD CONSTRAINT trip_lifecycle CHECK(
 (status='active' AND ended_at IS NULL) OR (status IN ('completed','cancelled') AND ended_at IS NOT NULL AND ended_at>=started_at)
) NOT VALID;
ALTER TABLE trips ADD CONSTRAINT trip_occupancy_version_nonnegative CHECK(occupancy_version>=0) NOT VALID;
ALTER TABLE occupancy_events ADD CONSTRAINT occupancy_nonnegative CHECK(passenger_count>=0 AND (revision IS NULL OR revision>0)) NOT VALID;
CREATE FUNCTION preserve_trip_identity() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF (NEW.route_id,NEW.bus_id,NEW.driver_id,NEW.direction,NEW.assignment_id,NEW.capacity,NEW.started_at)
 IS DISTINCT FROM (OLD.route_id,OLD.bus_id,OLD.driver_id,OLD.direction,OLD.assignment_id,OLD.capacity,OLD.started_at) THEN
 RAISE EXCEPTION 'Trip identity and capacity snapshot are immutable' USING ERRCODE='23514'; END IF;
 IF OLD.status<>'active' AND (NEW.status,NEW.ended_at) IS DISTINCT FROM (OLD.status,OLD.ended_at) THEN
 RAISE EXCEPTION 'A terminal trip cannot be reopened or rewritten' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER trip_identity_immutable BEFORE UPDATE ON trips FOR EACH ROW EXECUTE FUNCTION preserve_trip_identity();
CREATE INDEX assignments_active_page_idx ON driver_assignments(id) WHERE is_active;
CREATE INDEX assignments_active_driver_page_idx ON driver_assignments(driver_id,id) WHERE is_active;
CREATE INDEX users_directory_page_idx ON app_users(role,id) INCLUDE(status);
CREATE INDEX trip_latest_expiry_idx ON trip_latest_locations(recorded_at);
CREATE INDEX user_latest_expiry_idx ON user_latest_locations(recorded_at);

-- Remove only catalog-proven duplicate/prefix indexes, never based on names alone.
-- Replacement history indexes preserve both ordering and FK lookup prefixes.
DO $$
DECLARE item record; old_index regclass; expected text;
BEGIN
 FOR item IN SELECT * FROM (VALUES
 ('idx_trip_locations_trip_recorded','trip_locations','btree (trip_id, recorded_at DESC)','btree (trip_id, recorded_at DESC, id DESC)',false),
 ('idx_trip_locations_trip_time','trip_locations','btree (trip_id, recorded_at DESC)','btree (trip_id, recorded_at DESC, id DESC)',false),
 ('user_locations_user_recorded_idx','user_locations','btree (user_id, recorded_at DESC)','btree (user_id, recorded_at DESC, id DESC)',false),
 ('idx_occupancy_events_trip','occupancy_events','btree (trip_id)','btree (trip_id, recorded_at DESC, id)',false),
 ('idx_app_users_email','app_users','btree (email)','btree (email)',true),
 ('idx_app_users_university_id','app_users','btree (university_id)','btree (university_id)',true)
 ) AS x(name,table_name,definition,cover_definition,must_be_unique)
 LOOP
  old_index=to_regclass('public.'||item.name);
  IF old_index IS NOT NULL AND EXISTS(
   SELECT 1 FROM pg_index i WHERE i.indexrelid=old_index AND i.indrelid=to_regclass('public.'||item.table_name)
   AND i.indisvalid AND NOT i.indisunique AND NOT i.indisprimary
   AND NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conindid=i.indexrelid)
   AND substring(pg_get_indexdef(i.indexrelid) FROM 'USING (.*)$')=item.definition
   AND EXISTS(SELECT 1 FROM pg_index cover WHERE cover.indrelid=i.indrelid AND cover.indisvalid
    AND (NOT item.must_be_unique OR cover.indisunique)
    AND substring(pg_get_indexdef(cover.indexrelid) FROM 'USING (.*)$')=item.cover_definition)
  ) THEN EXECUTE format('DROP INDEX public.%I',item.name); END IF;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION maintain_trip_latest_location(),maintain_user_latest_location(),preserve_trip_identity() FROM PUBLIC;
GRANT SELECT,INSERT ON trip_latest_locations,user_latest_locations TO shuttle_app;
GRANT UPDATE(id,latitude,longitude,accuracy_meters,recorded_at) ON trip_latest_locations,user_latest_locations TO shuttle_app;
-- Deletion is exclusively for the explicit retention workflow, not exposed by API.
GRANT DELETE ON trip_latest_locations,user_latest_locations TO shuttle_app;
-- Reports count trips once, not on every dashboard request. Low-frequency trip
-- lifecycle writes maintain these totals in the same transaction as the trip.
CREATE TABLE route_trip_totals (
 route_id uuid PRIMARY KEY REFERENCES routes(id) ON DELETE CASCADE,
 trip_count bigint NOT NULL CHECK(trip_count>=0)
);
INSERT INTO route_trip_totals SELECT route_id,count(*) FROM trips GROUP BY route_id;
CREATE FUNCTION maintain_route_trip_total() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  INSERT INTO route_trip_totals AS s(route_id,trip_count) VALUES(NEW.route_id,1)
  ON CONFLICT(route_id) DO UPDATE SET trip_count=s.trip_count+1;
  RETURN NEW;
 ELSE
  UPDATE route_trip_totals SET trip_count=trip_count-1 WHERE route_id=OLD.route_id;
  RETURN OLD;
 END IF;
END $$;
CREATE TRIGGER route_trip_total AFTER INSERT OR DELETE ON trips FOR EACH ROW EXECUTE FUNCTION maintain_route_trip_total();
CREATE INDEX trips_active_route_idx ON trips(route_id,id) WHERE status='active';
REVOKE ALL ON FUNCTION maintain_route_trip_total() FROM PUBLIC;
GRANT SELECT,INSERT ON route_trip_totals TO shuttle_app;
GRANT UPDATE(trip_count) ON route_trip_totals TO shuttle_app;
