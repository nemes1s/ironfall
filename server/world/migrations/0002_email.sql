-- Sign-in by email code. The address itself is never kept, only a hash made with a key that is not in here.
ALTER TABLE players ADD COLUMN email_hash TEXT;
CREATE UNIQUE INDEX players_email ON players (email_hash);
CREATE TABLE codes (
  browser TEXT PRIMARY KEY,      -- SHA-256 of what only the asking page holds
  email_hash TEXT NOT NULL,
  code_hmac TEXT NOT NULL,
  tries INTEGER NOT NULL,
  proved INTEGER NOT NULL,       -- 0: not typed in yet, 1: right, waiting for a callsign, 2: used
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX codes_email ON codes (email_hash);
CREATE TABLE mails (             -- how many we sent today, to nobody in particular
  day TEXT PRIMARY KEY,
  n INTEGER NOT NULL
) STRICT;
