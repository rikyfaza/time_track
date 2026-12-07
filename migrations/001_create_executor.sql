-- Migration: Create executor table and seed initial PICs (idempotent)

CREATE TABLE IF NOT EXISTS executor (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) UNIQUE NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS executor_active_sort_idx
  ON executor (is_active, sort_order, name);

INSERT INTO executor (name, is_active, sort_order) VALUES
  ('RIKY', TRUE, 1),
  ('FAUZEIN', TRUE, 2),
  ('ILHAM', TRUE, 3),
  ('SEKAR', TRUE, 4),
  ('SYIFA', TRUE, 5),
  ('GUSDIO', TRUE, 6),
  ('AZMI', TRUE, 7),
  ('ISMI', TRUE, 8),
  ('FADHIL', TRUE, 9)
ON CONFLICT (name) DO NOTHING;
