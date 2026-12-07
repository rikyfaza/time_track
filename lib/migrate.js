const fs = require('fs');
const path = require('path');
const { neon } = require('@neondatabase/serverless');
const { loadEnv } = require('./env');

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

async function migrateExecutors(sql) {
  if (!sql) {
    loadEnv();
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL belum diatur.');
    }
    sql = neon(process.env.DATABASE_URL);
  }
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

async function runSqlMigrationFile() {
  const filePath = path.join(__dirname, '..', 'migrations', '001_create_executor.sql');
  const sqlText = fs.readFileSync(filePath, 'utf8');
  return sqlText;
}

if (require.main === module) {
  migrateExecutors()
    .then(() => {
      console.log('Migration executor selesai.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migration executor gagal:', err);
      process.exit(1);
    });
}

module.exports = {
  DEFAULT_EXECUTORS,
  migrateExecutors,
  runSqlMigrationFile,
};
