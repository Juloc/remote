-- When a person last opened a connection, for the group "Last used" of the list. The connection itself may be in the JulOS vault, so there is no reference to it: an id that is gone is left out of the list.
-- At most 50 rows per person (LastUsed).
create table last_used (
  user_id        uuid not null references users (id) on delete cascade,
  connection_id  uuid not null,
  opened_at      timestamptz not null default now(),
  primary key (user_id, connection_id)
);
