-- Core MVP schema (project plan §4). Apply with `npm run db:init`; safe to re-run.
-- Tables are ordered so every REFERENCES target already exists.
-- The `session` table is managed by connect-pg-simple; don't define it here.

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          VARCHAR(100) NOT NULL CHECK (length(trim(name)) > 0), 
  username      VARCHAR(30)  NOT NULL CHECK (username ~ '^[A-Za-z0-9_]{3,30}$'),
  contact       VARCHAR(255),                    -- private: never return in API responses
  password_hash TEXT         NOT NULL,           -- bcrypt hash only
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Also upgrades existing databases; CREATE TABLE IF NOT EXISTS does not add columns.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS biography TEXT NOT NULL DEFAULT ''
  CHECK (length(biography) <= 1000);
ALTER TABLE users ADD COLUMN IF NOT EXISTS major VARCHAR(100) NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS interests TEXT NOT NULL DEFAULT ''
  CHECK (length(interests) <= 300);

-- Image bytes are loaded only when serving a picture, not in profile/comment queries.
-- The primary key allows one stored picture per user; revision versions its URL.
CREATE TABLE IF NOT EXISTS user_avatars (
  user_id     INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  image_data  BYTEA NOT NULL CHECK (octet_length(image_data) > 0),
  revision    UUID NOT NULL
);

-- Case-insensitive uniqueness: "Corbin" and "corbin" are the same user.
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_idx ON users (lower(username));

CREATE TABLE IF NOT EXISTS activities (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  creator_id  INTEGER      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title       VARCHAR(120) NOT NULL CHECK (length(trim(title)) > 0),
  starts_at   TIMESTAMPTZ  NOT NULL,
  location    VARCHAR(200) NOT NULL CHECK (length(trim(location)) > 0),
  description TEXT         NOT NULL,
  latitude    DOUBLE PRECISION CHECK (latitude  BETWEEN -90  AND 90),
  longitude   DOUBLE PRECISION CHECK (longitude BETWEEN -180 AND 180),
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),  -- set by the app on edit
  CHECK ((latitude IS NULL) = (longitude IS NULL))   -- coords: both or neither
);

CREATE INDEX IF NOT EXISTS activities_starts_at_idx ON activities (starts_at);
CREATE INDEX IF NOT EXISTS activities_creator_id_idx ON activities (creator_id);

-- Existing activities remain unlimited; rerunning initialization preserves limits.
ALTER TABLE activities ADD COLUMN IF NOT EXISTS capacity INTEGER
  CHECK (capacity BETWEEN 1 AND 100000);

-- Optional covers and categories upgrade existing rows without replacing their data.
ALTER TABLE activities ADD COLUMN IF NOT EXISTS cover_url TEXT
  CHECK (length(cover_url) <= 2048 AND cover_url ~* '^https://');
ALTER TABLE activities ADD COLUMN IF NOT EXISTS category VARCHAR(20) NOT NULL DEFAULT 'Other'
  CHECK (category IN ('Social', 'Sports', 'Arts', 'Academic', 'Service', 'Other'));
CREATE INDEX IF NOT EXISTS activities_category_starts_at_idx
  ON activities (category, starts_at);

CREATE TABLE IF NOT EXISTS attendance (
  user_id     INTEGER     NOT NULL REFERENCES users (id)      ON DELETE CASCADE,
  activity_id INTEGER     NOT NULL REFERENCES activities (id) ON DELETE CASCADE,
  status      VARCHAR(20) NOT NULL DEFAULT 'going' CHECK (status IN ('going', 'withdrawn')),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, activity_id)               -- one row per user per activity
);

CREATE INDEX IF NOT EXISTS attendance_activity_id_idx ON attendance (activity_id);

CREATE TABLE IF NOT EXISTS comments (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  activity_id INTEGER     NOT NULL REFERENCES activities (id) ON DELETE CASCADE,
  author_id   INTEGER     NOT NULL REFERENCES users (id)      ON DELETE CASCADE,
  message     TEXT        NOT NULL CHECK (length(trim(message)) BETWEEN 1 AND 2000),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS comments_activity_id_idx ON comments (activity_id, created_at);

-- Preserve replies as standalone comments if their parent is removed.
ALTER TABLE comments ADD COLUMN IF NOT EXISTS parent_id INTEGER REFERENCES comments(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS comments_parent_id_idx ON comments(parent_id);
