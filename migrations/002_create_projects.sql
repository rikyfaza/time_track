-- Migration: Create projects table, seed "tunc helpdesk", and relate sprints & tasks (idempotent)

CREATE TABLE IF NOT EXISTS projects (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status VARCHAR(40) NOT NULL DEFAULT 'Active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO projects (id, name, description, status)
VALUES ('PRJ-01', 'tunc helpdesk', 'Project utama Sprint Tracker untuk tunc helpdesk.', 'Active')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE sprints ADD COLUMN IF NOT EXISTS project_id VARCHAR(64);
UPDATE sprints SET project_id = 'PRJ-01' WHERE project_id IS NULL;
ALTER TABLE sprints ALTER COLUMN project_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sprints_project_id_fkey'
  ) THEN
    ALTER TABLE sprints
      ADD CONSTRAINT sprints_project_id_fkey
      FOREIGN KEY (project_id) REFERENCES projects(id)
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS sprints_project_id_idx ON sprints (project_id);

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS project_id VARCHAR(64);
UPDATE tasks t
SET project_id = COALESCE(
  (SELECT s.project_id FROM sprints s WHERE s.id = t.sprint_id LIMIT 1),
  'PRJ-01'
)
WHERE t.project_id IS NULL;
ALTER TABLE tasks ALTER COLUMN project_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tasks_project_id_fkey'
  ) THEN
    ALTER TABLE tasks
      ADD CONSTRAINT tasks_project_id_fkey
      FOREIGN KEY (project_id) REFERENCES projects(id)
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS tasks_project_id_idx ON tasks (project_id);
