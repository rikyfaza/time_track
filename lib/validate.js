const { httpError } = require('./http');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const STATUSES = ['Not Started', 'In Progress', 'Test & Review', 'Complete', 'On Hold', 'Cancel'];
const PRIORITIES = ['High', 'Medium', 'Low'];
const PROJECT_STATUSES = ['Active', 'On Hold', 'Completed', 'Archived'];
const ROLES = ['admin', 'member'];

function asText(value, field, { max, required = true } = {}) {
  const text = String(value ?? '').trim();
  if (required && !text) throw httpError(400, `${field} wajib diisi`);
  if (text.length > max) throw httpError(400, `${field} terlalu panjang`);
  return text;
}

function asDate(value, field) {
  const text = String(value ?? '').trim().slice(0, 10);
  if (!DATE_RE.test(text)) throw httpError(400, `${field} tidak valid`);
  const d = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== text) {
    throw httpError(400, `${field} tidak valid`);
  }
  return text;
}

function asInt(value, field, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw httpError(400, `${field} harus bilangan ${min}–${max}`);
  }
  return n;
}

function asEnum(value, field, allowed) {
  const text = asText(value, field, { max: 64 });
  if (!allowed.includes(text)) throw httpError(400, `${field} tidak valid`);
  return text;
}

function assertUnique(items, label) {
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item.id)) throw httpError(400, `${label} duplikat: ${item.id}`);
    seen.add(item.id);
  }
}

function normalizeTask(body = {}) {
  return {
    id: asText(body.id, 'Task ID', { max: 64 }),
    sprintId: asText(body.sprintId, 'Sprint', { max: 64 }),
    name: asText(body.name, 'Nama task', { max: 500 }),
    category: asText(body.category, 'Kategori', { max: 100 }),
    pic: asText(body.pic, 'PIC', { max: 100 }),
    priority: asEnum(body.priority, 'Priority', PRIORITIES),
    status: asEnum(body.status, 'Status', STATUSES),
    sp: asInt(body.sp, 'Story points', 1, 21),
    pct: asInt(body.pct, 'Progress', 0, 100),
    start: asDate(body.start, 'Start date'),
    due: asDate(body.due, 'Due date'),
    note: asText(body.note, 'Catatan', { max: 8000, required: false }),
  };
}

function normalizeSprint(body = {}) {
  return {
    id: asText(body.id, 'Sprint ID', { max: 64 }),
    name: asText(body.name, 'Nama sprint', { max: 200 }),
    goal: asText(body.goal, 'Sprint goal', { max: 4000, required: false }),
    start: asDate(body.start, 'Start date sprint'),
    end: asDate(body.end, 'End date sprint'),
  };
}

function normalizeSprintList(list) {
  if (!Array.isArray(list)) throw httpError(400, 'Daftar sprint tidak valid');
  const sprints = list.map(normalizeSprint);
  assertUnique(sprints, 'Sprint ID');
  return sprints;
}

function normalizeState(body = {}) {
  if (!Array.isArray(body.sprints) || !Array.isArray(body.tasks)) {
    throw httpError(400, 'Format JSON tidak valid');
  }
  const sprints = body.sprints.map(normalizeSprint);
  const tasks = body.tasks.map(normalizeTask);
  assertUnique(sprints, 'Sprint ID');
  assertUnique(tasks, 'Task ID');
  const sprintIds = new Set(sprints.map((s) => s.id));
  for (const task of tasks) {
    if (!sprintIds.has(task.sprintId)) {
      throw httpError(400, `Task ${task.id} merujuk sprint yang tidak ada`);
    }
  }
  return { sprints, tasks };
}

function normalizeProject(body = {}) {
  return {
    id: asText(body.id, 'Project ID', { max: 64 }),
    name: asText(body.name, 'Nama project', { max: 200 }),
    description: asText(body.description, 'Deskripsi project', { max: 4000, required: false }),
    status: asEnum(body.status || 'Active', 'Status project', PROJECT_STATUSES),
  };
}

function normalizeExecutor(body = {}) {
  const isActive = body.isActive === undefined ? true : Boolean(body.isActive);
  const sortOrder = body.sortOrder === undefined ? 0 : asInt(body.sortOrder, 'Sort order', 0, 10000);
  return {
    name: asText(body.name, 'Nama executor', { max: 100 }),
    isActive,
    sortOrder,
  };
}

function normalizeUserPayload(body = {}, { isCreate = false } = {}) {
  const nameSource = body.name !== undefined && String(body.name).trim() !== ''
    ? body.name
    : body.username;
  const name = asText(nameSource, 'Nama / Username', { max: 100 });
  if (body.username !== undefined && String(body.username).trim() !== '' && String(body.username).trim() !== name) {
    throw httpError(400, 'Username harus sama dengan nama executor');
  }

  const role = asEnum(body.role || 'member', 'Role', ROLES);
  const isActive = body.isActive === undefined ? true : Boolean(body.isActive);
  const sortOrder = body.sortOrder === undefined ? 0 : asInt(body.sortOrder, 'Sort order', 0, 10000);

  let password = null;
  if (body.password !== undefined && String(body.password) !== '') {
    const raw = String(body.password);
    if (!raw.trim()) throw httpError(400, 'Password tidak boleh hanya spasi');
    if (raw.length > 200) throw httpError(400, 'Password terlalu panjang');
    password = raw;
  } else if (isCreate) {
    password = '1234';
  }

  return {
    name,
    username: name,
    role,
    isActive,
    sortOrder,
    password,
  };
}

function normalizeProfilePayload(body = {}) {
  const name = asText(body.name, 'Nama', { max: 100 });
  let password = null;
  if (body.password !== undefined && String(body.password) !== '') {
    const raw = String(body.password);
    if (!raw.trim()) throw httpError(400, 'Password tidak boleh hanya spasi');
    if (raw.length > 200) throw httpError(400, 'Password terlalu panjang');
    password = raw;
  }
  return { name, password };
}

module.exports = {
  STATUSES,
  PRIORITIES,
  PROJECT_STATUSES,
  ROLES,
  normalizeTask,
  normalizeSprintList,
  normalizeState,
  normalizeExecutor,
  normalizeProject,
  normalizeUserPayload,
  normalizeProfilePayload,
  asText,
  asInt,
  asEnum,
};
