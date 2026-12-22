-- A person's pinned texts and commands of the clipboard, the same on every device (docs/DECISIONS.md 39).
--   body      the text, sealed (RowSecret, bound to the person and this row): a pinned command may hold something private.
--   position  the order the person sees; a new one goes to the end. At most 100 per person, a text at most 8 KiB (the services).
create table clip_pins (
  id          uuid primary key,
  user_id     uuid not null references users (id) on delete cascade,
  body        text not null,
  position    integer not null,
  created_at  timestamptz not null default now()
);

create index clip_pins_user on clip_pins (user_id, position);
