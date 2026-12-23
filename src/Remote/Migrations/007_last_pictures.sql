-- The last still of a desktop, shown large on the start page: one small WebP or JPEG per person and connection, sealed (RowSecret, bound to the person and this row; it shows what was on the screen).
-- The connection itself may be in the JulOS vault, so there is no reference to it; deleting a connection deletes its picture. picture_off: the persons who switched the pictures off (then none is kept).
create table last_pictures (
  id             uuid primary key,
  user_id        uuid not null references users (id) on delete cascade,
  connection_id  uuid not null,
  body           text not null,
  taken_at       timestamptz not null default now(),
  unique (user_id, connection_id)
);

create table picture_off (
  user_id  uuid primary key references users (id) on delete cascade
);
