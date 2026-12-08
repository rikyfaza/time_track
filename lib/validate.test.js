const assert = require('assert');
const {
  normalizeTask,
  normalizeState,
  normalizeProject,
  normalizeUserPayload,
  normalizeProfilePayload,
  asEnum,
  STATUSES,
} = require('./validate');
const { signSessionToken, verifySessionToken, parseCookies } = require('./auth');

const sampleTask = {
  id: 'TSK-01',
  sprintId: 'SPRINT-1',
  name: 'Task satu',
  category: 'Backend API',
  pic: 'RIKY',
  priority: 'High',
  status: 'Complete',
  sp: 3,
  pct: 100,
  start: '2026-07-01',
  due: '2026-07-05',
  note: 'ok',
};

const task = normalizeTask(sampleTask);
assert.strictEqual(task.id, 'TSK-01');
assert.strictEqual(task.sp, 3);

assert.throws(() => normalizeTask({ ...sampleTask, status: 'Nope' }), /Status tidak valid/);
assert.throws(() => normalizeTask({ ...sampleTask, sp: 0 }), /Story points/);
assert.throws(() => normalizeTask({ ...sampleTask, start: '2026-02-30' }), /Start date tidak valid/);
assert.strictEqual(asEnum('Complete', 'Status', STATUSES), 'Complete');

const state = normalizeState({
  sprints: [{ id: 'SPRINT-1', name: 'S1', goal: '', start: '2026-07-01', end: '2026-07-17' }],
  tasks: [sampleTask],
});
assert.strictEqual(state.sprints.length, 1);

assert.throws(
  () => normalizeState({
    sprints: [{ id: 'SPRINT-1', name: 'S1', goal: '', start: '2026-07-01', end: '2026-07-17' }],
    tasks: [{ ...sampleTask, sprintId: 'MISSING' }],
  }),
  /tidak ada/
);

const proj = normalizeProject({ id: 'PRJ-01', name: 'tunc helpdesk', description: '', status: 'Active' });
assert.strictEqual(proj.id, 'PRJ-01');
assert.throws(() => normalizeProject({ id: 'PRJ-01', name: 'Test', status: 'Invalid' }), /Status project tidak valid/);

const newUser = normalizeUserPayload({ name: 'BUDI', role: 'member' }, { isCreate: true });
assert.strictEqual(newUser.username, 'BUDI');
assert.strictEqual(newUser.password, '1234');
assert.throws(() => normalizeUserPayload({ name: 'BUDI', username: 'LAIN' }), /sama dengan nama executor/);

const updProfile = normalizeProfilePayload({ name: 'BUDI_NEW', password: '' });
assert.strictEqual(updProfile.name, 'BUDI_NEW');
assert.strictEqual(updProfile.password, null);

const token = signSessionToken(42);
const verified = verifySessionToken(token);
assert.deepStrictEqual(verified, { uid: 42 });
assert.strictEqual(verifySessionToken(token + 'tampered'), null);
assert.deepStrictEqual(parseCookies('a=1; st_session=abc%2Edef'), { a: '1', st_session: 'abc.def' });

console.log('validate.test.js ok');
