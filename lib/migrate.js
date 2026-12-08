const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { neon } = require('@neondatabase/serverless');
const { loadEnv } = require('./env');

const DEFAULT_PROJECT = {
  id: 'PRJ-01',
  name: 'tunc helpdesk',
  description: 'Project utama Sprint Tracker untuk tunc helpdesk.',
  status: 'Active',
};

const DEFAULT_EXECUTORS = [
  { name: 'RIKY', isActive: true, sortOrder: 1 },
  { name: 'FAUZEIN', isActive: true, sortOrder: 2 },
  { name: 'ILHAM', isActive: true, sortOrder: 3 },
  { name: 'SEKAR', isActive: true, sortOrder: 4 },
  { name: 'SYIFA', isActive: true, sortOrder: 5 },
  { name: 'GUSDIO', isActive: true, sortOrder: 6 },
  { name: 'AZMI', isActive: true, sortOrder: 7 },
  { name: 'ISMI', isActive: true, sortOrder: 8 },
  { name: 'FADHIL', isActive: true, sortOrder: 9 },
];

function getMigrationSql(sql) {
  if (sql) return sql;
  loadEnv();
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL belum diatur.');
  }
  return neon(process.env.DATABASE_URL);
}

async function migrateProjects(sql) {
  sql = getMigrationSql(sql);

  await sql.transaction([
    sql`CREATE TABLE IF NOT EXISTS projects (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(200) NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status VARCHAR(40) NOT NULL DEFAULT 'Active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    sql`INSERT INTO projects (id, name, description, status)
      VALUES (${DEFAULT_PROJECT.id}, ${DEFAULT_PROJECT.name}, ${DEFAULT_PROJECT.description}, ${DEFAULT_PROJECT.status})
      ON CONFLICT (id) DO NOTHING`,
    sql`ALTER TABLE sprints ADD COLUMN IF NOT EXISTS project_id VARCHAR(64)`,
    sql`UPDATE sprints SET project_id = ${DEFAULT_PROJECT.id} WHERE project_id IS NULL`,
    sql`ALTER TABLE sprints ALTER COLUMN project_id SET NOT NULL`,
    sql`DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sprints_project_id_fkey') THEN
          ALTER TABLE sprints
            ADD CONSTRAINT sprints_project_id_fkey
            FOREIGN KEY (project_id) REFERENCES projects(id)
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$`,
    sql`CREATE INDEX IF NOT EXISTS sprints_project_id_idx ON sprints (project_id)`,
    sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS project_id VARCHAR(64)`,
    sql`UPDATE tasks t
      SET project_id = COALESCE(
        (SELECT s.project_id FROM sprints s WHERE s.id = t.sprint_id LIMIT 1),
        ${DEFAULT_PROJECT.id}
      )
      WHERE t.project_id IS NULL`,
    sql`ALTER TABLE tasks ALTER COLUMN project_id SET NOT NULL`,
    sql`DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_project_id_fkey') THEN
          ALTER TABLE tasks
            ADD CONSTRAINT tasks_project_id_fkey
            FOREIGN KEY (project_id) REFERENCES projects(id)
            ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$`,
    sql`CREATE INDEX IF NOT EXISTS tasks_project_id_idx ON tasks (project_id)`,
  ]);
}

async function migrateExecutors(sql) {
  sql = getMigrationSql(sql);

  await sql.transaction([
    sql`CREATE TABLE IF NOT EXISTS executor (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) UNIQUE NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    sql`CREATE INDEX IF NOT EXISTS executor_active_sort_idx
      ON executor (is_active, sort_order, name)`,
    sql`CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`,
  ]);

  const seeded = await sql`SELECT value FROM app_meta WHERE key = 'executor_seeded'`;
  if (seeded.length === 0) {
    const queries = [
      ...DEFAULT_EXECUTORS.map((ex) => sql`
        INSERT INTO executor (name, is_active, sort_order)
        VALUES (${ex.name}, ${ex.isActive}, ${ex.sortOrder})
        ON CONFLICT (name) DO NOTHING
      `),
      sql`INSERT INTO app_meta (key, value) VALUES ('executor_seeded', '1') ON CONFLICT (key) DO NOTHING`,
    ];
    await sql.transaction(queries);
  }
}

async function migrateUsers(sql) {
  sql = getMigrationSql(sql);

  await sql.transaction([
    sql`CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(100) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
      executor_id INTEGER UNIQUE NOT NULL REFERENCES executor(id) ON DELETE CASCADE ON UPDATE CASCADE,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    sql`CREATE INDEX IF NOT EXISTS users_role_active_idx ON users (role, is_active)`,
  ]);

  const seeded = await sql`SELECT value FROM app_meta WHERE key = 'users_seeded'`;
  if (seeded.length === 0) {
    const defaultHash = await bcrypt.hash('1234', 10);
    await sql.transaction([
      sql`INSERT INTO executor (name, is_active, sort_order)
        VALUES ('admin', TRUE, 0)
        ON CONFLICT (name) DO NOTHING`,
      sql`INSERT INTO users (username, password_hash, role, executor_id, is_active)
        SELECT e.name, ${defaultHash}, CASE WHEN LOWER(e.name) = 'admin' THEN 'admin' ELSE 'member' END, e.id, e.is_active
        FROM executor e
        ON CONFLICT (executor_id) DO NOTHING`,
      sql`INSERT INTO app_meta (key, value) VALUES ('users_seeded', '1') ON CONFLICT (key) DO NOTHING`,
    ]);
  }
}

async function runMigrations(sql) {
  sql = getMigrationSql(sql);
  await migrateProjects(sql);
  await migrateExecutors(sql);
  await migrateUsers(sql);
}

async function runSqlMigrationFile() {
  const filePath = path.join(__dirname, '..', 'migrations', '001_create_executor.sql');
  return fs.readFileSync(filePath, 'utf8');
}

if (require.main === module) {
  runMigrations()
    .then(() => {
      console.log('Migration projects & executor selesai.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migration gagal:', err);
      process.exit(1);
    });
}

module.exports = {
  DEFAULT_PROJECT,
  DEFAULT_EXECUTORS,
  migrateProjects,
  migrateExecutors,
  migrateUsers,
  runMigrations,
  runSqlMigrationFile,
};
