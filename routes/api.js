const express = require('express');
const { asyncHandler } = require('../lib/http');
const { ready } = require('../lib/db');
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

router.get('/state', asyncHandler(state.getState));
router.put('/state', asyncHandler(state.replaceState));
router.post('/reset', asyncHandler(state.resetState));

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
router.post('/executors', asyncHandler(executors.create));
router.put('/executors/:id', asyncHandler(executors.update));
router.delete('/executors/:id', asyncHandler(executors.remove));

module.exports = router;
