-- Battles with others: one at a time for each player, so one row each. Kept a day.
CREATE TABLE seats (
  player TEXT PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  room TEXT NOT NULL,            -- random: what the invite link names
  battle TEXT NOT NULL,          -- random: what the battle server calls it. Only who has a seat is told
  opened INTEGER NOT NULL,       -- when the player last claimed this seat. Only ever goes up: the battle server honours the latest
  session TEXT                   -- which sign-in has it: sessions.hash. Signing out there takes the key along
) STRICT;
CREATE INDEX seats_room ON seats (room);
