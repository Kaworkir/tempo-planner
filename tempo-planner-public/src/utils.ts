import { FocusSession, Task } from './types';

export const pad = (n: number) => String(n).padStart(2, '0');
export const dateKey = (date = new Date()) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const addDays = (date: string, amount: number) => {
  const value = new Date(`${date}T12:00:00`);
  value.setDate(value.getDate() + amount);
  return dateKey(value);
};
export const timeToMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
export const minutesToTime = (minutes: number) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
export const formatDuration = (minutes: number) => {
  if (minutes < 60) return `${minutes} мин`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} ч ${m} мин` : `${h} ч`;
};
export const formatClock = (date = new Date()) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
export const formatDateTitle = (date: string) => {
  const d = new Date(`${date}T12:00:00`);
  const raw = d.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  return raw.charAt(0).toUpperCase() + raw.slice(1);
};
export const formatShortDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
export const uuid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function calculateStreak(tasks: Task[], sessions: FocusSession[], today = dateKey()) {
  const active = new Set<string>();
  tasks.forEach(task => {
    if (task.completed && task.completedAt) active.add(dateKey(new Date(task.completedAt)));
  });
  sessions.forEach(session => active.add(session.date));
  const hasToday = active.has(today);
  let cursor = hasToday ? today : addDays(today, -1);
  let streak = 0;
  while (active.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  const sorted = [...active].sort();
  let best = 0;
  let current = 0;
  let previous: string | null = null;
  sorted.forEach(day => {
    current = previous && addDays(previous, 1) === day ? current + 1 : 1;
    best = Math.max(best, current);
    previous = day;
  });
  return { current: streak, best: Math.max(best, streak), activeDays: active };
}

export function getDayMetrics(tasks: Task[], sessions: FocusSession[], date: string) {
  const dayTasks = tasks.filter(task => task.date === date);
  const done = dayTasks.filter(task => task.completed).length;
  const planned = dayTasks.reduce((sum, task) => sum + task.durationMinutes, 0);
  const actual = dayTasks.reduce((sum, task) => sum + task.actualMinutes, 0)
    + sessions.filter(session => session.date === date).reduce((sum, session) => sum + session.durationMinutes, 0);
  const focus = sessions.filter(session => session.date === date).reduce((sum, session) => sum + session.durationMinutes, 0);
  return { dayTasks, done, total: dayTasks.length, planned, actual, focus, percent: dayTasks.length ? Math.round(done / dayTasks.length * 100) : 0 };
}
