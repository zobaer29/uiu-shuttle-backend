-- Apply during a maintenance window after resolving existing duplicate active trips.
-- These constraints make concurrent trip starts safe, including across replicas.
BEGIN;
CREATE UNIQUE INDEX IF NOT EXISTS uq_trips_active_driver ON trips (driver_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS uq_trips_active_bus ON trips (bus_id) WHERE status = 'active';
COMMIT;
