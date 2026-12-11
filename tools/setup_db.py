"""
Applies schema.sql to the Supabase Postgres database.

Why this exists
---------------
The Supabase "Data API" (PostgREST) cannot run DDL, so the tables can only be
created by talking to Postgres directly.  The Supabase SQL editor works too, but
this script does the same thing from the command line.

Usage
-----
1. In Supabase -> Project Settings -> Database -> Connection string, copy the
   "URI" string and put it in `.env` as:

       DATABASE_URL=postgresql://postgres:<password>@db.<project-ref>.supabase.co:5432/postgres

2. Then run:

       python tools/setup_db.py

The script is idempotent - schema.sql only uses `create table if not exists`,
`create index if not exists` and `on conflict do nothing`, so running it again
is safe.
"""
import os
import sys
from urllib.parse import urlparse, unquote

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SCHEMA = os.path.join(ROOT, "schema.sql")
ENV_FILE = os.path.join(ROOT, ".env")


def load_env():
    """Minimal .env reader so the script works without python-dotenv."""
    if not os.path.exists(ENV_FILE):
        return
    with open(ENV_FILE, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            # strip a trailing inline comment ("KEY=value   # note")
            if " #" in value:
                value = value.split(" #", 1)[0].strip()
            os.environ.setdefault(key, value)


def build_dsn():
    """Returns a postgres:// DSN from the environment, or None."""
    url = os.getenv("DATABASE_URL") or os.getenv("SUPABASE_DB_URL")
    if url:
        return url

    project_url = os.getenv("SUPABASE_URL", "")
    password = os.getenv("SUPABASE_DB_PASSWORD") or os.getenv("DB_PASSWORD")
    if not project_url or not password:
        return None

    host = project_url.split("//", 1)[-1].split(".", 1)[0]
    return f"postgresql://postgres:{unquote(password)}@db.{host}.supabase.co:5432/postgres"


def main():
    load_env()
    dsn = build_dsn()
    if not dsn:
        print("Could not find a Postgres connection string.\n")
        print("Add this to your .env file (Supabase -> Project Settings -> Database):\n")
        print("  DATABASE_URL=postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres\n")
        print("or paste schema.sql into the Supabase SQL editor instead.")
        return 1

    try:
        import psycopg2
    except ImportError:
        print("psycopg2 is missing. Install it with:  pip install -r requirements.txt")
        return 1

    parsed = urlparse(dsn)
    print(f"Connecting to {parsed.hostname or 'postgres'} ...")
    try:
        conn = psycopg2.connect(dsn)
    except Exception as e:  # noqa: BLE001
        print("Connection failed:", e)
        print("Check the password in DATABASE_URL and that your IP is allowed.")
        return 1

    try:
        with open(SCHEMA, encoding="utf-8") as fh:
            sql = fh.read()
        with conn.cursor() as cur:
            cur.execute(sql)
        conn.commit()
        print("schema.sql applied. Tables are ready:")
        for table in ("users", "emergency_contacts", "sos_alerts", "location_history",
                      "incident_reports", "safety_checkins"):
            print(f"  - {table}")
    except Exception as e:  # noqa: BLE001
        conn.rollback()
        print("Failed to apply schema.sql:", e)
        return 1
    finally:
        conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
