import * as SQLite from 'expo-sqlite';
import { AppSettings, DEFAULT_SETTINGS, DEFAULT_TIMER, FixedBlock, FocusSession, FocusTimerState, Task } from './types';
import { dateKey, uuid } from './utils';

let database: SQLite.SQLiteDatabase | null = null;

export async function initDatabase() {
  if (database) return database;
  database = await SQLite.openDatabaseAsync('tempo.db');
  await database.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, category TEXT NOT NULL,
      date TEXT NOT NULL, durationMinutes INTEGER NOT NULL DEFAULT 30,
      actualMinutes INTEGER NOT NULL DEFAULT 0, priority TEXT NOT NULL DEFAULT 'medium',
      startTime TEXT, endTime TEXT, completed INTEGER NOT NULL DEFAULT 0,
      main INTEGER NOT NULL DEFAULT 0, difficulty INTEGER NOT NULL DEFAULT 2,
      createdAt TEXT NOT NULL, completedAt TEXT
    );
    CREATE INDEX IF NOT EXISTS tasks_date_idx ON tasks(date);
    CREATE TABLE IF NOT EXISTS fixed_blocks (
      id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, category TEXT NOT NULL,
      weekdays TEXT NOT NULL, startTime TEXT NOT NULL, endTime TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS focus_sessions (
      id TEXT PRIMARY KEY NOT NULL, taskId TEXT, date TEXT NOT NULL,
      durationMinutes INTEGER NOT NULL, createdAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS focus_date_idx ON focus_sessions(date);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
  `);
  return database;
}

function mapTask(row: any): Task {
  return { ...row, completed: !!row.completed, main: !!row.main } as Task;
}
function mapBlock(row: any): FixedBlock {
  let weekdays: number[] = [1, 2, 3, 4, 5];
  try {
    const parsed: unknown = JSON.parse(row.weekdays);
    if (Array.isArray(parsed)) weekdays = parsed.filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6);
  } catch { /* Recover with a weekday default if a local record is damaged. */ }
  return { ...row, weekdays } as FixedBlock;
}

export async function loadAll() {
  const db = await initDatabase();
  const [taskRows, blockRows, sessionRows] = await Promise.all([
    db.getAllAsync<any>('SELECT * FROM tasks ORDER BY date, COALESCE(startTime, "99:99"), createdAt'),
    db.getAllAsync<any>('SELECT * FROM fixed_blocks ORDER BY startTime'),
    db.getAllAsync<FocusSession>('SELECT * FROM focus_sessions ORDER BY createdAt DESC'),
  ]);
  const settings = await getSetting<AppSettings>('app-settings', DEFAULT_SETTINGS);
  const timer = await getSetting<FocusTimerState>('focus-timer', { ...DEFAULT_TIMER, remainingSeconds: settings.workMinutes * 60, workMinutes: settings.workMinutes, breakMinutes: settings.breakMinutes });
  return { tasks: taskRows.map(mapTask), blocks: blockRows.map(mapBlock), sessions: sessionRows, settings, timer };
}

export async function saveTask(task: Task) {
  const db = await initDatabase();
  await db.runAsync(`INSERT INTO tasks (id,title,category,date,durationMinutes,actualMinutes,priority,startTime,endTime,completed,main,difficulty,createdAt,completedAt)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET title=excluded.title,category=excluded.category,date=excluded.date,durationMinutes=excluded.durationMinutes,
    actualMinutes=excluded.actualMinutes,priority=excluded.priority,startTime=excluded.startTime,endTime=excluded.endTime,
    completed=excluded.completed,main=excluded.main,difficulty=excluded.difficulty,completedAt=excluded.completedAt`,
    task.id, task.title, task.category, task.date, task.durationMinutes, task.actualMinutes, task.priority,
    task.startTime, task.endTime, task.completed ? 1 : 0, task.main ? 1 : 0, task.difficulty, task.createdAt, task.completedAt);
}

export async function saveTasksBatch(tasks: Task[]) {
  if (!tasks.length) return;
  const db = await initDatabase();
  await db.withTransactionAsync(async () => {
    for (const task of tasks) {
      await db.runAsync(`INSERT INTO tasks (id,title,category,date,durationMinutes,actualMinutes,priority,startTime,endTime,completed,main,difficulty,createdAt,completedAt)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET title=excluded.title,category=excluded.category,date=excluded.date,durationMinutes=excluded.durationMinutes,
        actualMinutes=excluded.actualMinutes,priority=excluded.priority,startTime=excluded.startTime,endTime=excluded.endTime,
        completed=excluded.completed,main=excluded.main,difficulty=excluded.difficulty,completedAt=excluded.completedAt`,
        task.id, task.title, task.category, task.date, task.durationMinutes, task.actualMinutes, task.priority,
        task.startTime, task.endTime, task.completed ? 1 : 0, task.main ? 1 : 0, task.difficulty, task.createdAt, task.completedAt);
    }
  });
}
export async function deleteTask(id: string) {
  const db = await initDatabase();
  await db.runAsync('DELETE FROM tasks WHERE id = ?', id);
}
export async function saveBlock(block: FixedBlock) {
  const db = await initDatabase();
  await db.runAsync(`INSERT INTO fixed_blocks (id,title,category,weekdays,startTime,endTime) VALUES (?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET title=excluded.title,category=excluded.category,weekdays=excluded.weekdays,startTime=excluded.startTime,endTime=excluded.endTime`,
    block.id, block.title, block.category, JSON.stringify(block.weekdays), block.startTime, block.endTime);
}
export async function deleteBlock(id: string) {
  const db = await initDatabase();
  await db.runAsync('DELETE FROM fixed_blocks WHERE id = ?', id);
}
export async function saveSession(session: FocusSession) {
  const db = await initDatabase();
  await db.runAsync('INSERT OR IGNORE INTO focus_sessions (id,taskId,date,durationMinutes,createdAt) VALUES (?,?,?,?,?)',
    session.id, session.taskId, session.date, session.durationMinutes, session.createdAt);
}
export async function saveSetting<T>(key: string, value: T) {
  const db = await initDatabase();
  await db.runAsync('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value));
}
export async function saveFocusPreferences(settings: AppSettings, timer: FocusTimerState) {
  const db = await initDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'app-settings', JSON.stringify(settings));
    await db.runAsync('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'focus-timer', JSON.stringify(timer));
  });
}
export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const db = await initDatabase();
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  if (!row) return fallback;
  try { return JSON.parse(row.value) as T; } catch { return fallback; }
}
export async function exportData() {
  const all = await loadAll();
  return JSON.stringify({ exportedAt: new Date().toISOString(), ...all }, null, 2);
}
export async function clearAllData() {
  const db = await initDatabase();
  await db.execAsync('DELETE FROM tasks; DELETE FROM fixed_blocks; DELETE FROM focus_sessions; DELETE FROM settings;');
  await saveSetting('app-settings', DEFAULT_SETTINGS);
  await saveSetting('focus-timer', DEFAULT_TIMER);
}

export function createEmptyTask(date = dateKey()): Task {
  return {
    id: uuid(), title: '', category: 'Учёба', date, durationMinutes: 30, actualMinutes: 0,
    priority: 'medium', startTime: null, endTime: null, completed: false, main: false,
    difficulty: 2, createdAt: new Date().toISOString(), completedAt: null,
  };
}
