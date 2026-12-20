export type Category = 'Учёба' | 'Личное' | 'Отдых' | 'Кружки' | 'Дом';
export type Priority = 'high' | 'medium' | 'low';
export type ThemeMode = 'dark' | 'light';
export type TabKey = 'home' | 'day' | 'focus' | 'progress' | 'profile';

export interface Task {
  id: string;
  title: string;
  category: Category;
  date: string;
  durationMinutes: number;
  actualMinutes: number;
  priority: Priority;
  startTime: string | null;
  endTime: string | null;
  completed: boolean;
  main: boolean;
  difficulty: number;
  createdAt: string;
  completedAt: string | null;
}

export interface FixedBlock {
  id: string;
  title: string;
  category: Category;
  weekdays: number[];
  startTime: string;
  endTime: string;
}

export interface FocusSession {
  id: string;
  taskId: string | null;
  date: string;
  durationMinutes: number;
  createdAt: string;
}

export interface FocusTimerState {
  phase: 'work' | 'break';
  status: 'idle' | 'running' | 'paused';
  endAt: number | null;
  remainingSeconds: number;
  taskId: string | null;
  workMinutes: number;
  breakMinutes: number;
  notificationId: string | null;
  /** Local date when the current work interval first started; survives pause/resume. */
  sessionDate?: string | null;
}

export interface AppSettings {
  theme: ThemeMode;
  displayName: string;
  onboardingDone: boolean;
  workMinutes: number;
  breakMinutes: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  displayName: '',
  onboardingDone: false,
  workMinutes: 25,
  breakMinutes: 5,
};

export const DEFAULT_TIMER: FocusTimerState = {
  phase: 'work',
  status: 'idle',
  endAt: null,
  remainingSeconds: 25 * 60,
  taskId: null,
  workMinutes: 25,
  breakMinutes: 5,
  notificationId: null,
  sessionDate: null,
};

export const CATEGORIES: Category[] = ['Учёба', 'Личное', 'Отдых', 'Кружки', 'Дом'];
export const CATEGORY_COLORS: Record<Category, string> = {
  Учёба: '#8B7CFF', Личное: '#60A5FA', Отдых: '#4ADE80', Кружки: '#FBBF24', Дом: '#F472B6',
};
export const PRIORITY_LABELS: Record<Priority, string> = {
  high: 'Высокий', medium: 'Обычный', low: 'Низкий',
};
