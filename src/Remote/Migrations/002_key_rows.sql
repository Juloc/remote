-- A person's own keys (the key rows of the phone, the saved combinations and the own actions), so they are the same on every device (docs/DECISIONS.md 35).
--   value    the rows as the browser draws them (checked by KeyRowsRules before they are written; texts typed into a key may be private).
--   version  counts every change; a change is written only at the version that was read, so two devices never overwrite each other.
create table key_rows (
  user_id     uuid primary key references users (id) on delete cascade,
  value       jsonb not null,
  version     bigint not null,
  updated_at  timestamptz not null default now()
);
