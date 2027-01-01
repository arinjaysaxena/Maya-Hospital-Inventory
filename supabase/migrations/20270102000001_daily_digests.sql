-- One row per day and channel for the owner's daily update. The primary key stops a
-- repeated cron run from messaging the owner twice. Written only by the server (service role).
create table daily_digests (
  day date not null,
  channel text not null check (channel in ('whatsapp', 'email')),
  status text not null check (status in ('sending', 'sent', 'failed')),
  provider_message_id text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (day, channel)
);

alter table daily_digests enable row level security;
create policy daily_digests_read on daily_digests for select to authenticated
  using (app_role() = 'admin');
