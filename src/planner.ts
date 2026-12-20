import { FixedBlock, FocusSession, Priority, Task } from './types';
import { minutesToTime, timeToMinutes } from './utils';

export type LoadLevel = 'easy' | 'balanced' | 'heavy' | 'overloaded';
export interface DayAnalysis {
  level: LoadLevel;
  label: string;
  taskMinutes: number;
  fixedMinutes: number;
  breakMinutes: number;
  availableMinutes: number;
  freeMinutes: number;
  warnings: string[];
}
export interface ScheduleProposal {
  tasks: Task[];
  moved: number;
  unresolved: Task[];
  explanation: string[];
}

const DAY_START = 8 * 60;
const DAY_END = 22 * 60;
const priorityWeight: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

function getPaceFactors(tasks: Task[], sessions: FocusSession[]) {
  const actualByTask = new Map<string, number>();
  sessions.forEach(session => {
    if (session.taskId) actualByTask.set(session.taskId, (actualByTask.get(session.taskId) || 0) + session.durationMinutes);
  });
  const samples = tasks.filter(task => task.completed && (actualByTask.get(task.id) || 0) + task.actualMinutes > 0)
    .map(task => ({ category: task.category, ratio: ((actualByTask.get(task.id) || 0) + task.actualMinutes) / Math.max(5, task.durationMinutes) }));
  const stable = samples.filter(sample => Number.isFinite(sample.ratio)).map(sample => Math.min(1.6, Math.max(0.75, sample.ratio)));
  const overall = stable.length >= 3 ? stable.reduce((sum, value) => sum + value, 0) / stable.length : 1;
  const byCategory = new Map<string, number[]>();
  samples.forEach(sample => {
    const values = byCategory.get(sample.category) || [];
    values.push(Math.min(1.6, Math.max(0.75, sample.ratio)));
    byCategory.set(sample.category, values);
  });
  const factorFor = (category: string) => {
    const values = byCategory.get(category) || [];
    return values.length >= 2 ? values.reduce((sum, value) => sum + value, 0) / values.length : overall;
  };
  return { factorFor, hasHistory: stable.length >= 3 || [...byCategory.values()].some(values => values.length >= 2) };
}

export function analyzeDay(tasks: Task[], blocks: FixedBlock[], date: string, sessions: FocusSession[] = []): DayAnalysis {
  const dayTasks = tasks.filter(task => task.date === date && !task.completed);
  const dayBlocks = blocks.filter(block => block.weekdays.includes(new Date(`${date}T12:00:00`).getDay()));
  const pace = getPaceFactors(tasks, sessions);
  const taskMinutes = dayTasks.reduce((sum, task) => sum + Math.ceil(task.durationMinutes * pace.factorFor(task.category) / 5) * 5, 0);
  const completedSlots = tasks
    .filter(task => task.date === date && task.completed && task.startTime && task.endTime)
    .map(task => ({ start: timeToMinutes(task.startTime!), end: timeToMinutes(task.endTime!) }));
  // Count occupied time once: overlapping school blocks must not inflate the load.
  const occupied = mergeIntervals([
    ...dayBlocks.map(block => ({ start: timeToMinutes(block.startTime), end: timeToMinutes(block.endTime) })),
    ...completedSlots,
  ]);
  const fixedMinutes = occupied.reduce((sum, item) => sum + item.end - item.start, 0);
  const breakMinutes = Math.floor(taskMinutes / 50) * 10;
  const availableMinutes = Math.max(0, DAY_END - DAY_START - fixedMinutes);
  const freeMinutes = Math.max(0, availableMinutes - taskMinutes - breakMinutes);
  const warnings: string[] = [];
  const totalLoad = taskMinutes + fixedMinutes + breakMinutes;
  const overCapacity = taskMinutes + breakMinutes > availableMinutes;
  const level: LoadLevel = overCapacity ? 'overloaded'
    : totalLoad > 8 * 60 ? 'heavy'
      : totalLoad > 5 * 60 ? 'balanced' : 'easy';
  if (overCapacity) warnings.push(`Для задач и пауз не хватает ${Math.ceil((taskMinutes + breakMinutes - availableMinutes) / 60)} ч.`);
  const intervals = dayBlocks.map(block => ({ start: timeToMinutes(block.startTime), end: timeToMinutes(block.endTime) })).sort((a, b) => a.start - b.start);
  let latestBlock = intervals[0];
  for (let i = 1; i < intervals.length; i++) {
    const current = intervals[i];
    if (latestBlock && current.start < latestBlock.end) warnings.push('В регулярном расписании есть пересекающиеся занятия.');
    if (!latestBlock || current.end > latestBlock.end) latestBlock = current;
  }
  const scheduled = tasks.filter(task => task.date === date && task.startTime && task.endTime);
  for (const task of scheduled) {
    const start = timeToMinutes(task.startTime!);
    const end = timeToMinutes(task.endTime!);
    if (!task.completed && end - start < task.durationMinutes) warnings.push(`Для «${task.title}» выделено меньше времени, чем требуется.`);
  }
  const events = [
    ...dayBlocks.map(block => ({ title: block.title, start: timeToMinutes(block.startTime), end: timeToMinutes(block.endTime) })),
    ...scheduled.map(task => ({ title: task.title, start: timeToMinutes(task.startTime!), end: timeToMinutes(task.endTime!) })),
  ].sort((a, b) => a.start - b.start);
  let previousEvent = events[0];
  for (let i = 1; i < events.length; i++) {
    const current = events[i];
    const gap = current.start - (previousEvent?.end ?? current.start);
    if (gap < 0) warnings.push(`«${previousEvent?.title}» и «${current.title}» пересекаются.`);
    else if (gap < 10) warnings.push(`Между «${previousEvent?.title}» и «${current.title}» меньше 10 минут.`);
    if (!previousEvent || current.end > previousEvent.end) previousEvent = current;
  }
  const label = level === 'overloaded' ? 'Перегрузка' : level === 'heavy' ? 'Плотный день' : level === 'balanced' ? 'Сбалансированно' : 'Лёгкий день';
  return { level, label, taskMinutes, fixedMinutes, breakMinutes, availableMinutes, freeMinutes, warnings: [...new Set(warnings)] };
}

function mergeIntervals(intervals: { start: number; end: number }[]) {
  const sorted = intervals
    .filter(item => Number.isFinite(item.start) && Number.isFinite(item.end) && item.end > item.start)
    .map(item => ({ start: Math.max(DAY_START, item.start), end: Math.min(DAY_END, item.end) }))
    .filter(item => item.end > item.start)
    .sort((a, b) => a.start - b.start);
  const merged: { start: number; end: number }[] = [];
  for (const item of sorted) {
    const previous = merged[merged.length - 1];
    if (!previous || item.start > previous.end) merged.push({ ...item });
    else previous.end = Math.max(previous.end, item.end);
  }
  return merged;
}

function subtractIntervals(start: number, end: number, blocked: { start: number; end: number }[]) {
  let windows = [{ start, end }];
  blocked.sort((a, b) => a.start - b.start).forEach(item => {
    windows = windows.flatMap(window => {
      if (item.end <= window.start || item.start >= window.end) return [window];
      const pieces: { start: number; end: number }[] = [];
      if (item.start > window.start) pieces.push({ start: window.start, end: item.start });
      if (item.end < window.end) pieces.push({ start: item.end, end: window.end });
      return pieces;
    });
  });
  return windows.filter(w => w.end > w.start);
}

export function buildScheduleProposal(tasks: Task[], blocks: FixedBlock[], date: string, sessions: FocusSession[] = []): ScheduleProposal {
  const candidates = tasks.filter(task => task.date === date && !task.completed);
  const weekday = new Date(`${date}T12:00:00`).getDay();
  const fixed = [
    ...blocks.filter(block => block.weekdays.includes(weekday)).map(block => ({
      start: timeToMinutes(block.startTime), end: timeToMinutes(block.endTime),
    })),
    ...tasks.filter(task => task.date === date && task.completed && task.startTime && task.endTime).map(task => ({
      start: timeToMinutes(task.startTime!), end: timeToMinutes(task.endTime!),
    })),
  ];
  const windows = subtractIntervals(DAY_START, DAY_END, fixed);
  const pace = getPaceFactors(tasks, sessions);
  const effectiveDuration = (task: Task) => Math.ceil(task.durationMinutes * pace.factorFor(task.category) / 5) * 5;
  // Priority order is also chronological: a lower-priority item is never placed
  // into an earlier gap after a higher-priority item has been scheduled later.
  const ordered = [...candidates].sort((a, b) =>
    priorityWeight[a.priority] - priorityWeight[b.priority]
    || Number(b.main) - Number(a.main)
    || b.difficulty - a.difficulty
    || effectiveDuration(a) - effectiveDuration(b)
  );
  const placements = new Map<string, { startTime: string; endTime: string }>();
  const unresolved: Task[] = [];
  let windowIndex = 0;
  let cursor = windows[0]?.start ?? DAY_END;
  let placedSinceBreak = 0;
  let moved = 0;

  for (const task of ordered) {
    const slotMinutes = effectiveDuration(task);
    let assigned: { start: number; end: number } | null = null;
    while (windowIndex < windows.length) {
      const window = windows[windowIndex];
      cursor = Math.max(cursor, window.start);
      if (cursor + slotMinutes <= window.end) {
        assigned = { start: cursor, end: cursor + slotMinutes };
        cursor = assigned.end;
        placedSinceBreak += slotMinutes;
        const breakCount = Math.floor(placedSinceBreak / 50);
        if (breakCount > 0) {
          // Keep the task intact and reserve its accumulated rest buffer after it.
          const restMinutes = breakCount * 10;
          if (cursor + restMinutes <= window.end) cursor += restMinutes;
          // A fixed commitment/short gap can itself provide time away from the task.
          placedSinceBreak = placedSinceBreak % 50;
        }
        break;
      }
      // A fixed commitment (or a too-short window) ends this planning interval.
      windowIndex += 1;
      cursor = windows[windowIndex]?.start ?? DAY_END;
      placedSinceBreak = 0;
    }
    if (!assigned) { unresolved.push(task); continue; }
    const slot = { startTime: minutesToTime(assigned.start), endTime: minutesToTime(assigned.end) };
    placements.set(task.id, slot);
    if (task.startTime !== slot.startTime || task.endTime !== slot.endTime) moved += 1;
  }

  const proposedTasks = candidates.map(task => {
    const slot = placements.get(task.id);
    return slot ? { ...task, ...slot } : task;
  });
  const explanation = [
    'Сначала расставлены задачи с высоким приоритетом; среди равных приоритетов — главные и более сложные.',
    'Регулярные занятия оставлены без изменений.',
    'После примерно 50 минут работы оставляется 10-минутный буфер, когда он помещается в свободное окно.',
  ];
  if (pace.hasHistory) explanation.push('Длина слотов учитывает фактическое время твоих завершённых задач; для новой категории используется обычная оценка.');
  if (unresolved.length) explanation.push(`${unresolved.length} задачам не хватило свободного окна — они не будут перенесены автоматически.`);
  return { tasks: proposedTasks, moved, unresolved, explanation };
}
