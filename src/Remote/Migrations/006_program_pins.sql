-- The programs a person pinned to the bar of a connection (docs/GAPS-0.37.md row 24). The connection may live in the JulOS vault, so there is no reference to it.
--   program   the id the agent of the machine gives the program (the one the launch door takes).
--   position  the order in the bar. At most 20 per connection (ProgramPinServices).
create table program_pins (
  user_id        uuid not null references users (id) on delete cascade,
  connection_id  uuid not null,
  program        text not null check (length(program) between 1 and 200),
  position       integer not null,
  primary key (user_id, connection_id, program)
);
