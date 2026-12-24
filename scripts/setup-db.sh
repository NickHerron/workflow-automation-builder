#!/usr/bin/env bash
set -euo pipefail

# Creates the local demo role and databases. Safe to re-run.
# Requires a local PostgreSQL install. Docker is optional and not required.

if ! command -v psql >/dev/null 2>&1; then
  echo "psql was not found. Install PostgreSQL locally, then re-run this script."
  echo "On Ubuntu: sudo apt-get install postgresql postgresql-contrib"
  exit 1
fi

if command -v pg_isready >/dev/null 2>&1; then
  if ! pg_isready -h 127.0.0.1 -p 5432 >/dev/null 2>&1; then
    if command -v pg_ctlcluster >/dev/null 2>&1; then
      sudo pg_ctlcluster 16 main start || true
    fi
  fi
fi

sudo -u postgres psql -v ON_ERROR_STOP=1 <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'workflow') THEN
    CREATE ROLE workflow LOGIN PASSWORD 'workflow';
  END IF;
END
$$;
SQL

sudo -u postgres psql -v ON_ERROR_STOP=1 -c "SELECT 1 FROM pg_database WHERE datname = 'workflow_automation'" | grep -q 1 \
  || sudo -u postgres psql -v ON_ERROR_STOP=1 -c "CREATE DATABASE workflow_automation OWNER workflow;"

sudo -u postgres psql -v ON_ERROR_STOP=1 -c "SELECT 1 FROM pg_database WHERE datname = 'workflow_automation_test'" | grep -q 1 \
  || sudo -u postgres psql -v ON_ERROR_STOP=1 -c "CREATE DATABASE workflow_automation_test OWNER workflow;"

sudo -u postgres psql -v ON_ERROR_STOP=1 -c "GRANT ALL PRIVILEGES ON DATABASE workflow_automation TO workflow;"
sudo -u postgres psql -v ON_ERROR_STOP=1 -c "GRANT ALL PRIVILEGES ON DATABASE workflow_automation_test TO workflow;"
sudo -u postgres psql -d workflow_automation -v ON_ERROR_STOP=1 -c "GRANT ALL ON SCHEMA public TO workflow;"
sudo -u postgres psql -d workflow_automation_test -v ON_ERROR_STOP=1 -c "GRANT ALL ON SCHEMA public TO workflow;"

echo "PostgreSQL databases workflow_automation and workflow_automation_test are ready."
