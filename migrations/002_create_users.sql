CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(100) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  executor_id INTEGER UNIQUE NOT NULL REFERENCES executor(id) ON DELETE CASCADE ON UPDATE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS users_role_active_idx ON users (role, is_active);

-- Contoh seed awal admin (password '1234' di-hash dengan bcrypt cost 10):
-- INSERT INTO executor (name, is_active, sort_order)
-- VALUES ('admin', TRUE, 0)
-- ON CONFLICT (name) DO NOTHING;
--
-- INSERT INTO users (username, password_hash, role, executor_id, is_active)
-- SELECT 'admin', '<BCRYPT_HASH_OF_1234>', 'admin', id, TRUE
-- FROM executor WHERE name = 'admin'
-- ON CONFLICT (username) DO NOTHING;
