-- No institutional assignments are inferred. Existing trips remain completable.
CREATE TABLE driver_assignments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 driver_id uuid NOT NULL REFERENCES app_users(id),
 bus_id uuid NOT NULL REFERENCES buses(id),
 route_id uuid NOT NULL REFERENCES routes(id),
 direction varchar(20) NOT NULL CHECK(direction IN ('outbound','return')),
 is_active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX driver_assignment_active_tuple ON driver_assignments(driver_id,bus_id,route_id,direction) WHERE is_active;
ALTER TABLE trips ADD COLUMN assignment_id uuid REFERENCES driver_assignments(id),
 ADD COLUMN capacity integer CHECK(capacity BETWEEN 1 AND 1000),
 ADD COLUMN passenger_count integer,
 ADD COLUMN occupancy_version integer NOT NULL DEFAULT 0,
 ADD CONSTRAINT trip_occupancy_bounds CHECK(passenger_count >= 0 AND passenger_count <= capacity);
-- Snapshot actual bus capacity; reject invalid legacy capacities before deployment.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM buses WHERE capacity NOT BETWEEN 1 AND 1000) THEN
 RAISE EXCEPTION 'Correct invalid bus capacities before migrating'; END IF;
END $$;
UPDATE trips t SET capacity=b.capacity FROM buses b WHERE b.id=t.bus_id;
ALTER TABLE trips ALTER COLUMN capacity SET NOT NULL;
ALTER TABLE occupancy_events ADD COLUMN revision integer;
CREATE UNIQUE INDEX occupancy_trip_revision ON occupancy_events(trip_id,revision) WHERE revision IS NOT NULL;
CREATE INDEX occupancy_latest ON occupancy_events(trip_id,recorded_at DESC,id);
ALTER TABLE trip_locations ALTER COLUMN recorded_at SET DEFAULT clock_timestamp();

CREATE FUNCTION enforce_assignment() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 -- Starts and assignment edits are rare; one transaction lock makes their ordering explicit.
 PERFORM pg_advisory_xact_lock(7192846130202);
 IF TG_OP='UPDATE' THEN
  IF (NEW.driver_id,NEW.bus_id,NEW.route_id,NEW.direction) IS DISTINCT FROM
     (OLD.driver_id,OLD.bus_id,OLD.route_id,OLD.direction) THEN
   RAISE EXCEPTION 'Assignments are immutable; deactivate and create a new assignment' USING ERRCODE='23514';
  END IF;
  IF NOT NEW.is_active AND EXISTS(SELECT 1 FROM trips WHERE assignment_id=OLD.id AND status='active') THEN
   RAISE EXCEPTION 'Complete or cancel the active trip before reassignment' USING ERRCODE='23505';
  END IF;
 END IF;
 IF NEW.is_active AND NOT EXISTS(SELECT 1 FROM app_users u,buses b,routes r WHERE u.id=NEW.driver_id AND u.role='driver' AND u.status='active' AND b.id=NEW.bus_id AND b.is_active AND r.id=NEW.route_id AND r.is_active) THEN
  RAISE EXCEPTION 'Assignment resources unavailable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assignment_consistency BEFORE INSERT OR UPDATE ON driver_assignments FOR EACH ROW EXECUTE FUNCTION enforce_assignment();
CREATE FUNCTION enforce_trip_assignment() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(7192846130202);
 SELECT a.id,b.capacity INTO NEW.assignment_id,NEW.capacity FROM driver_assignments a
 JOIN app_users u ON u.id=a.driver_id AND u.status='active' AND u.role='driver'
 JOIN buses b ON b.id=a.bus_id AND b.is_active JOIN routes r ON r.id=a.route_id AND r.is_active
 WHERE a.driver_id=NEW.driver_id AND a.bus_id=NEW.bus_id AND a.route_id=NEW.route_id AND a.direction=NEW.direction AND a.is_active;
 IF NEW.assignment_id IS NULL THEN RAISE EXCEPTION 'No authorized driver bus route direction assignment' USING ERRCODE='42501'; END IF;
 NEW.passenger_count=NULL; NEW.occupancy_version=0;
 RETURN NEW;
END $$;
CREATE TRIGGER trip_assignment BEFORE INSERT ON trips FOR EACH ROW EXECUTE FUNCTION enforce_trip_assignment();
CREATE FUNCTION apply_occupancy() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE current_trip trips%ROWTYPE;
BEGIN
 SELECT * INTO current_trip FROM trips WHERE id=NEW.trip_id FOR UPDATE;
 IF current_trip.status IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'Trip is no longer active' USING ERRCODE='23505'; END IF;
 IF NEW.passenger_count<0 OR NEW.passenger_count>current_trip.capacity THEN
 RAISE EXCEPTION 'Passenger count exceeds bus capacity' USING ERRCODE='23514'; END IF;
 IF NEW.revision IS NOT NULL AND NEW.revision<>current_trip.occupancy_version+1 THEN
 RAISE EXCEPTION 'Occupancy changed; reload before updating' USING ERRCODE='23505'; END IF;
 NEW.revision=current_trip.occupancy_version+1;
 NEW.recorded_at=clock_timestamp();
 UPDATE trips SET passenger_count=NEW.passenger_count,occupancy_version=NEW.revision WHERE id=NEW.trip_id;
 RETURN NEW;
END $$;
CREATE TRIGGER occupancy_state BEFORE INSERT ON occupancy_events FOR EACH ROW EXECUTE FUNCTION apply_occupancy();
REVOKE ALL ON FUNCTION enforce_assignment(),enforce_trip_assignment(),apply_occupancy() FROM PUBLIC;
GRANT SELECT,INSERT ON driver_assignments TO shuttle_app;
GRANT UPDATE(is_active) ON driver_assignments TO shuttle_app;
