#!/bin/sh
# Official postgres entrypoint sources non-executable .sh hooks on an empty volume.
set -eu
: "${DB_APP_PASSWORD:?Set DB_APP_PASSWORD}"
: "${DB_MIGRATOR_PASSWORD:?Set DB_MIGRATOR_PASSWORD}"
if [ "$DB_APP_PASSWORD" = "$DB_MIGRATOR_PASSWORD" ] || [ "$DB_APP_PASSWORD" = "$POSTGRES_PASSWORD" ] || [ "$DB_MIGRATOR_PASSWORD" = "$POSTGRES_PASSWORD" ]; then
  echo 'Database bootstrap, migration and runtime passwords must differ.' >&2
  exit 1
fi
psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --no-psqlrc --set ON_ERROR_STOP=1 --file /opt/shuttle/db/init.sql
