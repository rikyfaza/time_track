const express = require('express');
const { asyncHandler } = require('../lib/http');
const { ready } = require('../lib/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const auth = require('../controllers/authController');
const users = require('../controllers/userController');
const state = require('../controllers/stateController');
const tasks = require('../controllers/taskController');
const sprints = require('../controllers/sprintController');
const executors = require('../controllers/executorController');
const projects = require('../controllers/projectController');

const router = express.Router();

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/health', (req, res) => {
  res.json({ ok: true });
});

router.use(asyncHandler(async (req, res, next) => {
  await ready();
  next();
}));

router.post('/auth/login', asyncHandler(auth.login));
router.post('/auth/logout', asyncHandler(auth.logout));

router.use(requireAuth);

router.get('/auth/me', asyncHandler(auth.me));
router.put('/auth/profile', asyncHandler(auth.updateProfile));

router.get('/users', requireRole('admin'), asyncHandler(users.list));
router.post('/users', requireRole('admin'), asyncHandler(users.create));
router.put('/users/:id', requireRole('admin'), asyncHandler(users.update));
router.delete('/users/:id', requireRole('admin'), asyncHandler(users.remove));

router.get('/state', asyncHandler(state.getState));
router.put('/state', asyncHandler(state.replaceState));
router.post('/reset', requireRole('admin'), asyncHandler(state.resetState));

router.post('/tasks', asyncHandler(tasks.create));
router.post('/tasks/:id/carry-over', asyncHandler(tasks.carryOver));
router.put('/tasks/:id', asyncHandler(tasks.update));
router.patch('/tasks/:id', asyncHandler(tasks.patchStatus));
router.delete('/tasks/:id', asyncHandler(tasks.remove));

router.put('/sprints', asyncHandler(sprints.save));

router.get('/projects', asyncHandler(projects.list));
router.post('/projects', asyncHandler(projects.create));
router.put('/projects/:id', asyncHandler(projects.update));
router.delete('/projects/:id', asyncHandler(projects.remove));

router.get('/executors', asyncHandler(executors.list));
router.post('/executors', requireRole('admin'), asyncHandler(executors.create));
router.put('/executors/:id', requireRole('admin'), asyncHandler(executors.update));
router.delete('/executors/:id', requireRole('admin'), asyncHandler(executors.remove));

module.exports = router;
