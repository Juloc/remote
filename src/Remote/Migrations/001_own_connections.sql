-- The connections Remote keeps itself (docs/DECISIONS.md 33): without JulOS every connection, with JulOS those made before it was connected.
--   id        the connection's id, the same one its pages have in their address.
--   sealed    the whole connection as JSON (address, user, password, key: ConnectionJson), sealed with the SecretBox (AES-256-GCM, the key is not in the database) and bound to this row and this person,
--             so a copy of the table opens nothing and a value moved to another row or person does not open.
--   version   counts every change; a change is written only at the version that was read, so two devices never overwrite each other.
create table own_connections (
  user_id     uuid not null references users (id) on delete cascade,
  id          uuid not null,
  sealed      text not null,
  version     bigint not null default 1 check (version > 0),
  updated_at  timestamptz not null default now(),
  primary key (user_id, id)
);
