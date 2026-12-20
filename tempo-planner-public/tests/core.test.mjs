import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tempo-core-'));
for (const filename of ['types.ts', 'utils.ts', 'planner.ts']) {
  const sourcePath = path.join(projectRoot, 'src', filename);
  const source = fs.readFileSync(sourcePath, 'utf8');
  const result = ts.transpileModule(source, {
    fileName: filename,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      strict: true,
    },
  });
  const errors = (result.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
  fs.writeFileSync(path.join(buildDir, filename.replace(/\.ts$/, '.js')), result.outputText);
}
const require = createRequire(import.meta.url);
const { analyzeDay, buildScheduleProposal } = require(path.join(buildDir, 'planner.js'));
const { calculateStreak, getDayMetrics } = require(path.join(buildDir, 'utils.js'));

const date = '2026-12-21'; // Monday
function makeTask(id, priority = 'medium', duration = 30, options = {}) {
  return {
    id,
    title: id,
    category: 'Учёба',
    date,
    durationMinutes: duration,
    actualMinutes: 0,
    priority,
    startTime: options.startTime ?? null,
    endTime: options.endTime ?? null,
    completed: options.completed ?? false,
    main: options.main ?? false,
    difficulty: options.difficulty ?? 2,
    createdAt: '2026-12-20T08:00:00.000Z',
    completedAt: options.completedAt ?? null,
  };
}
function makeBlock(id, startTime, endTime, weekdays = [1]) {
  return { id, title: id, category: 'Учёба', weekdays, startTime, endTime };
}

test('overlapping fixed commitments count only once in the workload', () => {
  const result = analyzeDay([], [
    makeBlock('school', '07:30', '17:00'),
    makeBlock('short-event-a', '09:00', '10:00'),
    makeBlock('short-event-b', '11:00', '12:00'),
  ], date);
  assert.equal(result.fixedMinutes, 540); // 08:00–17:00 inside the planning window
  assert.equal(result.availableMinutes, 300);
  assert.ok(result.warnings.some(warning => warning.includes('пересека')));
});

test('planner preserves completed task slots and never places over them', () => {
  const tasks = [
    makeTask('already-done', 'high', 60, { startTime: '15:00', endTime: '16:00', completed: true }),
    makeTask('important', 'high', 60),
    makeTask('optional', 'low', 30),
  ];
  const proposal = buildScheduleProposal(tasks, [makeBlock('school', '08:00', '14:00')], date);
  const byId = Object.fromEntries(proposal.tasks.map(task => [task.id, task]));
  assert.deepEqual([byId.important.startTime, byId.important.endTime], ['14:00', '15:00']);
  assert.deepEqual([byId.optional.startTime, byId.optional.endTime], ['16:00', '16:30']);
  assert.equal(tasks[1].startTime, null); // proposal does not mutate source data
});

test('lower-priority tasks do not backfill an earlier gap ahead of an important task', () => {
  const proposal = buildScheduleProposal([
    makeTask('important', 'high', 90),
    makeTask('optional', 'low', 30),
  ], [makeBlock('morning-class', '09:00', '12:00')], date);
  const byId = Object.fromEntries(proposal.tasks.map(task => [task.id, task]));
  assert.deepEqual([byId.important.startTime, byId.important.endTime], ['12:00', '13:30']);
  assert.deepEqual([byId.optional.startTime, byId.optional.endTime], ['13:40', '14:10']); // includes the 10-minute rest buffer
});

test('main tasks win ties among tasks with the same priority', () => {
  const proposal = buildScheduleProposal([
    makeTask('regular', 'high', 30),
    makeTask('main', 'high', 30, { difficulty: 1, main: true }),
  ], [], date);
  const byId = Object.fromEntries(proposal.tasks.map(task => [task.id, task]));
  assert.equal(byId.main.startTime, '08:00');
  assert.equal(byId.regular.startTime, '08:30');
});

test('tasks that cannot fit remain unchanged and are reported', () => {
  const original = makeTask('too-long', 'high', 600);
  const proposal = buildScheduleProposal([original], [makeBlock('all-day', '08:00', '22:00')], date);
  assert.equal(proposal.unresolved.length, 1);
  assert.equal(proposal.tasks[0].startTime, null);
  assert.equal(original.startTime, null);
});


test('streak dates use the device local date, not the UTC date prefix', () => {
  const completedAt = '2026-12-20T22:30:00.000Z';
  const task = makeTask('late-task', 'medium', 20, { completed: true, completedAt });
  const expectedLocalDate = new Date(completedAt);
  const localKey = `${expectedLocalDate.getFullYear()}-${String(expectedLocalDate.getMonth() + 1).padStart(2, '0')}-${String(expectedLocalDate.getDate()).padStart(2, '0')}`;
  const streak = calculateStreak([task], [], localKey);
  assert.equal(streak.current, 1);
  assert.equal(streak.best, 1);
});

test('streak and day metrics are derived from actual stored events', () => {
  const tasks = [
    makeTask('one', 'medium', 30, { completed: true, completedAt: '2026-12-21T18:00:00.000Z' }),
    makeTask('two', 'medium', 45, { completed: false }),
  ];
  const sessions = [{ id: 's1', taskId: 'one', date: '2026-12-21', durationMinutes: 25, createdAt: '2026-12-21T18:25:00.000Z' }];
  const metrics = getDayMetrics(tasks, sessions, date);
  assert.equal(metrics.total, 2);
  assert.equal(metrics.done, 1);
  assert.equal(metrics.planned, 75);
  assert.equal(metrics.percent, 50);
  const streak = calculateStreak(tasks, sessions, date);
  assert.equal(streak.current, 1); // today is an active day
  assert.equal(streak.best, 1);
});
