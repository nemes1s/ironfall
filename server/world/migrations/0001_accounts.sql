-- What we keep, and why: docs/ONLINE.md, Data and Privacy. No email, name, IP address or device, ever.
CREATE TABLE players (
  id TEXT PRIMARY KEY,           -- random
  callsign TEXT NOT NULL UNIQUE, -- generated, never typed
  created TEXT NOT NULL,         -- days only
  seen TEXT NOT NULL
) STRICT;
CREATE INDEX players_seen ON players (seen);
CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,
  player TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL
) STRICT;
CREATE INDEX passkeys_player ON passkeys (player);
CREATE TABLE sessions (
  hash TEXT PRIMARY KEY,         -- SHA-256 of the cookie: a stolen table opens no account
  player TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  signed_in INTEGER NOT NULL,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_player ON sessions (player);
-- A question we asked a browser, good for one answer.
CREATE TABLE challenges (
  challenge TEXT PRIMARY KEY,
  what TEXT NOT NULL,            -- 'new' or 'in'
  player TEXT,
  callsign TEXT,                 -- only for a new account
  expires INTEGER NOT NULL
) STRICT;
-- Repeated after a backup is restored, so nobody comes back.
CREATE TABLE deletions (
  player TEXT NOT NULL,
  what TEXT NOT NULL,            -- 'account' or 'email'
  at TEXT NOT NULL
) STRICT;
