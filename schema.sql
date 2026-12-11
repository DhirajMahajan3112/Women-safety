-- Run this whole file in Supabase -> SQL Editor
-- Safe to re-run: uses IF NOT EXISTS / IF EXISTS guards for additive migrations.

create table if not exists users (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  phone         text unique not null,
  email         text,
  password_hash text not null,
  fcm_token     text,
  created_at    timestamptz default now()
);

-- Additive profile/security columns (preserve existing rows)
alter table users add column if not exists email_verified boolean default false;
alter table users add column if not exists verification_token text;
alter table users add column if not exists verification_expires timestamptz;
alter table users add column if not exists reset_token text;
alter table users add column if not exists reset_expires timestamptz;
alter table users add column if not exists blood_group text;
alter table users add column if not exists medical_info text;
alter table users add column if not exists emergency_notes text;
alter table users add column if not exists address text;
alter table users add column if not exists profile_photo_url text;
alter table users add column if not exists phone_verified boolean default false;
alter table users add column if not exists otp_hash text;
alter table users add column if not exists otp_expires timestamptz;
alter table users add column if not exists otp_attempts int default 0;
alter table users add column if not exists google_id text;
alter table users add column if not exists role text default 'user'; -- 'user' | 'admin'
alter table users add column if not exists updated_at timestamptz default now();

create table if not exists emergency_contacts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  name       text not null,
  phone      text not null,
  relation   text default '',
  created_at timestamptz default now()
);
create index if not exists idx_contacts_user on emergency_contacts(user_id);
alter table emergency_contacts add column if not exists is_priority boolean default false;
alter table emergency_contacts add column if not exists is_guardian boolean default false;

create table if not exists sos_alerts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  trigger_type text default 'button',        -- button / shake / voice
  status       text default 'active',        -- active / resolved
  track_token  text unique not null,
  lat          double precision,
  lng          double precision,
  started_at   timestamptz default now(),
  ended_at     timestamptz
);
create index if not exists idx_alerts_user on sos_alerts(user_id, status);

create table if not exists location_history (
  id       bigserial primary key,
  alert_id uuid not null references sos_alerts(id) on delete cascade,
  lat      double precision not null,
  lng      double precision not null,
  ts       timestamptz default now()
);
create index if not exists idx_loc_alert on location_history(alert_id, ts);

create table if not exists incident_reports (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  alert_id    uuid references sos_alerts(id) on delete set null,
  description text default '',
  media_url   text,                          -- storage path inside the bucket
  media_type  text,
  created_at  timestamptz default now()
);

-- Capture location for reported unsafe incidents
alter table incident_reports add column if not exists lat double precision;
alter table incident_reports add column if not exists lng double precision;
alter table incident_reports add column if not exists status text default 'open'; -- open/reviewed/closed (admin)
alter table incident_reports add column if not exists is_anonymous boolean default false;

-- Safety journal: every risk assessment the user runs from the app
create table if not exists safety_checkins (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  lat        double precision not null,
  lng        double precision not null,
  risk_level int not null default 0,         -- 0 low / 1 medium / 2 high
  hour       int,
  day        int,
  crowd      int,
  light      int,
  note       text default '',
  created_at timestamptz default now()
);
create index if not exists idx_checkins_user on safety_checkins(user_id, created_at);
create index if not exists idx_incidents_user on incident_reports(user_id, created_at);
create index if not exists idx_incidents_status on incident_reports(status);

-- The backend uses the service_role key (bypasses RLS).
-- Enabling RLS with no policies blocks anyone using the public anon key.
alter table users              enable row level security;
alter table emergency_contacts enable row level security;
alter table sos_alerts         enable row level security;
alter table location_history   enable row level security;
alter table incident_reports   enable row level security;
alter table safety_checkins    enable row level security;

-- Private bucket for audio/video evidence
insert into storage.buckets (id, name, public)
values ('evidence', 'evidence', false)
on conflict (id) do nothing;
