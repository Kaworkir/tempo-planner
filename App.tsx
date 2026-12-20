import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, AppState, Modal, Platform, Pressable, Share,
  ScrollView, StatusBar as RNStatusBar, Text, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import {
  AppSettings, Category, CATEGORY_COLORS, DEFAULT_SETTINGS, DEFAULT_TIMER, FixedBlock,
  FocusSession, FocusTimerState, Priority, TabKey, Task,
} from './src/types';
import { getPalette, Palette } from './src/theme';
import { addDays, calculateStreak, dateKey, formatDateTitle, formatDuration, formatShortDate, getDayMetrics, uuid } from './src/utils';
import { analyzeDay, buildScheduleProposal } from './src/planner';
import { clearAllData, deleteBlock, deleteTask, exportData, initDatabase, loadAll, saveBlock, saveFocusPreferences, saveSession, saveSetting, saveTask, saveTasksBatch } from './src/db';
import { BlockEditor, TaskEditor } from './src/editors';
import { Card, Chip, EmptyState, Field, LoadingScreen, ModalHeader, PrimaryButton, ProgressBar, SectionTitle, StatTile } from './src/ui';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

type AppData = { tasks: Task[]; blocks: FixedBlock[]; sessions: FocusSession[]; settings: AppSettings; timer: FocusTimerState };

const NAV: { key: TabKey; title: string; icon: keyof typeof Ionicons.glyphMap; activeIcon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'home', title: 'Главная', icon: 'home-outline', activeIcon: 'home' },
  { key: 'day', title: 'Мой день', icon: 'calendar-outline', activeIcon: 'calendar' },
  { key: 'focus', title: 'Фокус', icon: 'timer-outline', activeIcon: 'timer' },
  { key: 'progress', title: 'Прогресс', icon: 'stats-chart-outline', activeIcon: 'stats-chart' },
  { key: 'profile', title: 'Профиль', icon: 'person-outline', activeIcon: 'person' },
];

const TEMPLATES: { title: string; category: Category; duration: number; priority: Priority; icon: keyof typeof Ionicons.glyphMap }[] = [
  { title: 'Домашнее задание', category: 'Учёба', duration: 45, priority: 'high', icon: 'book-outline' },
  { title: 'Повторить материал', category: 'Учёба', duration: 25, priority: 'medium', icon: 'refresh-outline' },
  { title: 'Подготовить рюкзак', category: 'Личное', duration: 10, priority: 'low', icon: 'bag-outline' },
  { title: 'Отдохнуть без экрана', category: 'Отдых', duration: 20, priority: 'low', icon: 'leaf-outline' },
];

function AppContent() {
  const [data, setData] = useState<AppData | null>(null);
  const [tab, setTab] = useState<TabKey>('home');
  const [selectedDate, setSelectedDate] = useState(dateKey());
  const [taskEditor, setTaskEditor] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [blockEditor, setBlockEditor] = useState(false);
  const [editingBlock, setEditingBlock] = useState<FixedBlock | null>(null);
  const [plannerVisible, setPlannerVisible] = useState(false);
  const [summaryVisible, setSummaryVisible] = useState(false);
  const [profileNameEdit, setProfileNameEdit] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [showAllTasks, setShowAllTasks] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const timerRef = useRef<FocusTimerState>(DEFAULT_TIMER);
  const finishGuard = useRef(false);
  const finishErrorAlerted = useRef(false);
  const p = getPalette(data?.settings.theme || 'dark');

  const patchData = useCallback((patch: Partial<AppData>) => {
    setData(current => current ? { ...current, ...patch } : current);
  }, []);

  const refreshTimer = useCallback((next: FocusTimerState) => {
    timerRef.current = next;
    setData(current => current ? { ...current, timer: next } : current);
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await initDatabase();
        const loaded = await loadAll();
        if (!mounted) return;
        timerRef.current = loaded.timer;
        setData(loaded);
        setNameDraft(loaded.settings.displayName);
      } catch (error) {
        console.error(error);
        if (mounted) setLoadError('Не удалось открыть локальную базу данных. Перезапусти приложение.');
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (Platform.OS === 'android') {
      Notifications.setNotificationChannelAsync('tempo-reminders', {
        name: 'Напоминания tempo.', importance: Notifications.AndroidImportance.HIGH, sound: 'default', vibrationPattern: [0, 250, 150, 250],
      }).catch(error => console.warn('Notification channel:', error));
    }
  }, []);

  useEffect(() => {
    if (!loading) SplashScreen.hideAsync().catch(error => console.warn('Splash screen:', error));
  }, [loading]);

  const saveSettings = async (settings: AppSettings): Promise<boolean> => {
    try {
      await saveSetting('app-settings', settings);
      patchData({ settings });
      return true;
    } catch (error) {
      console.error('Could not save app settings', error);
      Alert.alert('Не удалось сохранить настройки', 'Проверь свободное место на устройстве и попробуй ещё раз.');
      return false;
    }
  };

  const saveTimer = async (timer: FocusTimerState): Promise<boolean> => {
    try {
      await saveSetting('focus-timer', timer);
      refreshTimer(timer);
      return true;
    } catch (error) {
      console.error('Could not save focus timer', error);
      Alert.alert('Не удалось сохранить таймер', 'Текущее состояние не изменено. Попробуй ещё раз.');
      return false;
    }
  };

  const createTask = () => { setEditingTask(null); setTaskEditor(true); };
  const editTask = (task: Task) => { setEditingTask(task); setTaskEditor(true); };

  const handleSaveTask = async (task: Task) => {
    const currentTasks = data?.tasks || [];
    const selectedMainCount = currentTasks.filter(item => item.date === task.date && item.main && item.id !== task.id).length;
    if (task.main && selectedMainCount >= 3) {
      Alert.alert('Уже выбраны три главные задачи', 'Сними отметку с одной из них, чтобы назначить новую.');
      return;
    }
    try {
      await saveTask(task);
      patchData({ tasks: [...currentTasks.filter(item => item.id !== task.id), task].sort((a, b) => a.date.localeCompare(b.date) || (a.startTime || '99:99').localeCompare(b.startTime || '99:99')) });
      setTaskEditor(false); setEditingTask(null);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    } catch (error) { Alert.alert('Не удалось сохранить', 'Попробуй ещё раз.'); console.error(error); }
  };

  const handleDeleteTask = (task: Task) => Alert.alert('Удалить задачу?', `«${task.title}» исчезнет из плана.`, [
    { text: 'Не удалять', style: 'cancel' },
    { text: 'Удалить', style: 'destructive', onPress: async () => {
      try {
        await deleteTask(task.id);
        patchData({ tasks: (data?.tasks || []).filter(item => item.id !== task.id) });
      } catch (error) { console.error(error); Alert.alert('Не удалось удалить', 'Попробуй ещё раз.'); }
    } },
  ]);

  const toggleTask = async (task: Task) => {
    const next: Task = { ...task, completed: !task.completed, completedAt: !task.completed ? new Date().toISOString() : null };
    try {
      await saveTask(next);
      patchData({ tasks: (data?.tasks || []).map(item => item.id === task.id ? next : item) });
      if (next.completed) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } catch (error) { console.error(error); Alert.alert('Не удалось обновить задачу', 'Попробуй ещё раз.'); }
  };

  const toggleMain = async (task: Task) => {
    const dayMain = (data?.tasks || []).filter(item => item.date === task.date && item.main && item.id !== task.id).length;
    if (!task.main && dayMain >= 3) { Alert.alert('Три главных — достаточно', 'Сначала сними отметку с другой главной задачи.'); return; }
    const next = { ...task, main: !task.main };
    try {
      await saveTask(next);
      patchData({ tasks: (data?.tasks || []).map(item => item.id === task.id ? next : item) });
    } catch (error) { console.error(error); Alert.alert('Не удалось изменить приоритет', 'Попробуй ещё раз.'); }
  };

  const handleSaveBlock = async (block: FixedBlock) => {
    try {
      await saveBlock(block);
      patchData({ blocks: [...(data?.blocks || []).filter(item => item.id !== block.id), block].sort((a, b) => a.startTime.localeCompare(b.startTime)) });
      setBlockEditor(false); setEditingBlock(null);
    } catch (error) { console.error(error); Alert.alert('Не удалось сохранить занятие', 'Проверь данные и попробуй ещё раз.'); }
  };

  const handleDeleteBlock = (block: FixedBlock) => Alert.alert('Удалить занятие?', `«${block.title}» будет удалено из регулярного расписания.`, [
    { text: 'Отмена', style: 'cancel' },
    { text: 'Удалить', style: 'destructive', onPress: async () => {
      try {
        await deleteBlock(block.id);
        patchData({ blocks: (data?.blocks || []).filter(item => item.id !== block.id) });
      } catch (error) { console.error(error); Alert.alert('Не удалось удалить занятие', 'Попробуй ещё раз.'); }
    } },
  ]);

  const dayTasks = useMemo(() => (data?.tasks || []).filter(task => task.date === selectedDate), [data?.tasks, selectedDate]);
  const metrics = useMemo(() => getDayMetrics(data?.tasks || [], data?.sessions || [], selectedDate), [data?.tasks, data?.sessions, selectedDate]);
  const analysis = useMemo(() => analyzeDay(data?.tasks || [], data?.blocks || [], selectedDate, data?.sessions || []), [data?.tasks, data?.blocks, data?.sessions, selectedDate]);
  const streak = useMemo(() => calculateStreak(data?.tasks || [], data?.sessions || []), [data?.tasks, data?.sessions]);

  const addTemplate = (template: typeof TEMPLATES[number]) => {
    const next: Task = {
      id: uuid(), title: template.title, category: template.category, date: selectedDate,
      durationMinutes: template.duration, actualMinutes: 0, priority: template.priority,
      startTime: null, endTime: null, completed: false, main: false, difficulty: 2,
      createdAt: new Date().toISOString(), completedAt: null,
    };
    handleSaveTask(next);
  };

  const applySchedule = async () => {
    if (!data) return;
    const proposal = buildScheduleProposal(data.tasks, data.blocks, selectedDate, data.sessions);
    try {
      await saveTasksBatch(proposal.tasks);
      patchData({ tasks: data.tasks.map(task => proposal.tasks.find(item => item.id === task.id) || task) });
      setPlannerVisible(false);
      Alert.alert('План обновлён', proposal.unresolved.length
        ? `Распределено ${proposal.tasks.length - proposal.unresolved.length} задач. Ещё ${proposal.unresolved.length} задачам не хватило места — они оставлены без изменений.`
        : 'Задачи распределены по свободным промежуткам. Регулярные занятия не менялись.');
    } catch (error) { console.error(error); Alert.alert('Не удалось применить план', 'Расписание не изменено. Попробуй ещё раз.'); }
  };

  const openTimerNotification = async (endAt: number, phase: FocusTimerState['phase']) => {
    let notificationId: string | null = null;
    try {
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('tempo-reminders', {
          name: 'Напоминания tempo.', importance: Notifications.AndroidImportance.HIGH,
          sound: 'default', vibrationPattern: [0, 250, 150, 250],
        });
      }
      let permission = await Notifications.getPermissionsAsync();
      if (!permission.granted) permission = await Notifications.requestPermissionsAsync();
      if (permission.granted) {
        notificationId = await Notifications.scheduleNotificationAsync({
          content: {
            title: phase === 'work' ? 'Время отдохнуть' : 'Перерыв завершён',
            body: phase === 'work' ? 'Фокус-сессия закончилась. Сделай небольшую паузу.' : 'Можно возвращаться к следующей задаче.',
            sound: true,
          },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(endAt), channelId: 'tempo-reminders' },
        });
      }
    } catch (error) { console.warn('Timer notification:', error); }
    return notificationId;
  };

  const cancelTimerNotification = async (id: string | null) => {
    if (!id) return;
    try { await Notifications.cancelScheduledNotificationAsync(id); } catch (error) { console.warn(error); }
  };

  const finishTimer = useCallback(async (finished: FocusTimerState) => {
    if (finishGuard.current) return;
    finishGuard.current = true;
    try {
      await cancelTimerNotification(finished.notificationId);
      if (finished.phase === 'work') {
        // A stable primary key makes completion idempotent if the OS closes the app
        // after inserting the session but before persisting the next timer phase.
        const session: FocusSession = {
          id: `focus-${finished.endAt || Date.now()}-${finished.taskId || 'none'}`,
          taskId: finished.taskId,
          date: finished.sessionDate || dateKey(),
          durationMinutes: finished.workMinutes,
          createdAt: new Date().toISOString(),
        };
        await saveSession(session);
        setData(current => {
          if (!current || current.sessions.some(item => item.id === session.id)) return current;
          return { ...current, sessions: [session, ...current.sessions] };
        });
      }
      const nextPhase = finished.phase === 'work' ? 'break' : 'work';
      const next: FocusTimerState = {
        ...finished, phase: nextPhase, status: 'paused', endAt: null,
        remainingSeconds: (nextPhase === 'work' ? finished.workMinutes : finished.breakMinutes) * 60,
        notificationId: null,
        sessionDate: null,
      };
      await saveSetting('focus-timer', next);
      timerRef.current = next;
      setData(current => current ? { ...current, timer: next } : current);
      finishErrorAlerted.current = false;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } catch (error) {
      console.error('Could not finish focus timer', error);
      if (!finishErrorAlerted.current) {
        finishErrorAlerted.current = true;
        Alert.alert('Сессию не удалось сохранить', 'Таймер попробует завершить её снова. Проверь свободное место на устройстве.');
      }
    } finally {
      finishGuard.current = false;
    }
  }, []);

  const tickTimer = useCallback(() => {
    const current = timerRef.current;
    if (current.status !== 'running' || !current.endAt) return;
    const remaining = Math.ceil((current.endAt - Date.now()) / 1000);
    if (remaining <= 0) {
      finishTimer(current);
    } else {
      setData(state => state ? { ...state, timer: { ...state.timer, remainingSeconds: remaining } } : state);
    }
  }, [finishTimer]);

  useEffect(() => {
    if (!data || data.timer.status !== 'running') return;
    tickTimer();
    const interval = setInterval(tickTimer, 1000);
    return () => clearInterval(interval);
  }, [data?.timer.status, data?.timer.endAt, tickTimer]);

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => { if (state === 'active') tickTimer(); });
    return () => listener.remove();
  }, [tickTimer]);

  const startPauseTimer = async () => {
    if (!data) return;
    const current = timerRef.current;
    if (current.status === 'running') {
      const remainingSeconds = Math.max(0, Math.ceil(((current.endAt || Date.now()) - Date.now()) / 1000));
      if (remainingSeconds <= 0) { await finishTimer(current); return; }
      const saved = await saveTimer({ ...current, status: 'paused', endAt: null, remainingSeconds, notificationId: null });
      if (saved) await cancelTimerNotification(current.notificationId);
      return;
    }
    const remainingSeconds = current.remainingSeconds > 0 ? current.remainingSeconds : (current.phase === 'work' ? current.workMinutes : current.breakMinutes) * 60;
    const endAt = Date.now() + remainingSeconds * 1000;
    const notificationId = await openTimerNotification(endAt, current.phase);
    const sessionDate = current.phase === 'work' ? current.sessionDate || dateKey() : null;
    const saved = await saveTimer({ ...current, status: 'running', endAt, remainingSeconds, notificationId, sessionDate });
    if (!saved) { await cancelTimerNotification(notificationId); return; }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
  };

  const resetTimer = async () => {
    const current = timerRef.current;
    const saved = await saveTimer({ ...current, phase: 'work', status: 'idle', endAt: null, remainingSeconds: current.workMinutes * 60, notificationId: null, sessionDate: null });
    if (saved) await cancelTimerNotification(current.notificationId);
  };

  const setFocusDuration = async (workMinutes: number, breakMinutes: number) => {
    if (!data || timerRef.current.status === 'running') return;
    const settings = { ...data.settings, workMinutes, breakMinutes };
    const current = timerRef.current;
    const next = { ...current, workMinutes, breakMinutes, remainingSeconds: (current.phase === 'work' ? workMinutes : breakMinutes) * 60, status: 'idle' as const, endAt: null, notificationId: null, sessionDate: null };
    try {
      await saveFocusPreferences(settings, next);
      timerRef.current = next;
      setData(state => state ? { ...state, settings, timer: next } : state);
      await cancelTimerNotification(current.notificationId);
    } catch (error) {
      console.error('Could not update focus preferences', error);
      Alert.alert('Не удалось изменить интервалы', 'Настройки и таймер остались без изменений. Попробуй ещё раз.');
    }
  };

  const chooseTimerTask = async (taskId: string | null) => {
    const current = timerRef.current;
    if (current.status === 'running') {
      Alert.alert('Сессия уже идёт', 'Менять задачу можно между фокус-сессиями.');
      return;
    }
    await saveTimer({ ...current, taskId });
  };

  const formatTimer = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  const saveName = async () => {
    if (!data) return;
    const settings = { ...data.settings, displayName: nameDraft.trim() };
    if (await saveSettings(settings)) setProfileNameEdit(false);
  };

  const moveOpenTasksToTomorrow = async () => {
    const tomorrow = addDays(selectedDate, 1);
    const leftovers = dayTasks.filter(task => !task.completed);
    const updates = leftovers.map(task => ({ ...task, date: tomorrow, main: false, startTime: null, endTime: null }));
    try {
      await saveTasksBatch(updates);
      patchData({ tasks: (data?.tasks || []).map(task => updates.find(item => item.id === task.id) || task) });
      setSummaryVisible(false);
      Alert.alert('Задачи перенесены', `${updates.length} задач добавлено на ${formatShortDate(tomorrow)}.`);
    } catch (error) { console.error(error); Alert.alert('Не удалось перенести задачи', 'Список не изменён. Попробуй ещё раз.'); }
  };

  const renderTask = (task: Task, compact = false) => {
    const trackedMinutes = task.actualMinutes + (data?.sessions || []).filter(session => session.taskId === task.id).reduce((sum, session) => sum + session.durationMinutes, 0);
    return (
    <View key={task.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: p.border }}>
      <Pressable onPress={() => toggleTask(task)} hitSlop={8} style={{ width: 23, height: 23, borderRadius: 8, borderWidth: 1.5, borderColor: task.completed ? p.green : p.faint, backgroundColor: task.completed ? p.green : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        {task.completed ? <Ionicons name="checkmark" size={15} color="#102019" /> : null}
      </Pressable>
      <Pressable style={{ flex: 1 }} onPress={() => editTask(task)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text numberOfLines={1} style={{ color: task.completed ? p.faint : p.text, fontSize: 13, fontWeight: '700', textDecorationLine: task.completed ? 'line-through' : 'none', flexShrink: 1 }}>{task.title}</Text>
          {task.main ? <Ionicons name="star" color={p.yellow} size={12} /> : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 5, flexWrap: 'wrap' }}>
          <Text style={{ color: CATEGORY_COLORS[task.category], fontSize: 10, fontWeight: '700' }}>{task.category}</Text>
          {task.startTime ? <Text style={{ color: p.muted, fontSize: 10 }}>{task.endTime ? `${task.startTime}–${task.endTime}` : task.startTime} · {task.durationMinutes} мин работы</Text> : <Text style={{ color: p.muted, fontSize: 10 }}>{task.durationMinutes} мин</Text>}
          {trackedMinutes > 0 ? <Text style={{ color: p.green, fontSize: 10 }}>факт {trackedMinutes} мин</Text> : null}
        </View>
      </Pressable>
      {!compact ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
        <Pressable onPress={() => toggleMain(task)} hitSlop={6}><Ionicons name={task.main ? 'star' : 'star-outline'} size={17} color={task.main ? p.yellow : p.faint} /></Pressable>
        <Pressable onPress={() => editTask(task)} hitSlop={6}><Ionicons name="create-outline" size={17} color={p.muted} /></Pressable>
        <Pressable onPress={() => handleDeleteTask(task)} hitSlop={6}><Ionicons name="trash-outline" size={16} color={p.faint} /></Pressable>
      </View> : null}
    </View>
    );
  };

  const renderHome = () => {
    const today = dateKey();
    const todayTasks = (data?.tasks || []).filter(task => task.date === today);
    const todayMetrics = getDayMetrics(data?.tasks || [], data?.sessions || [], today);
    const todayAnalysis = analyzeDay(data?.tasks || [], data?.blocks || [], today, data?.sessions || []);
    const mainTasks = todayTasks.filter(task => task.main).sort((a, b) => Number(a.completed) - Number(b.completed)).slice(0, 3);
    const secondary = todayTasks.filter(task => !task.main && !task.completed).slice(0, 3);
    const percent = todayMetrics.percent;
    return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, paddingBottom: 30, gap: 18 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View><Text style={{ color: p.accent, fontSize: 12, fontWeight: '900', letterSpacing: 2 }}>tempo.</Text><Text style={{ color: p.muted, fontSize: 11, marginTop: 3 }}>{formatDateTitle(today)}</Text></View>
        <Pressable onPress={() => setTab('profile')} style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: p.surface2, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.accent, fontWeight: '900', fontSize: 15 }}>{(data?.settings.displayName || 'Я').trim().slice(0, 1).toUpperCase()}</Text></Pressable>
      </View>
      <View style={{ gap: 6 }}>
        <Text style={{ color: p.text, fontSize: 27, fontWeight: '900', letterSpacing: -0.7 }}>{data?.settings.displayName ? `Привет, ${data.settings.displayName}!` : 'Привет!'}</Text>
        <Text style={{ color: p.muted, fontSize: 14 }}>Твой день. Твой ритм.</Text>
      </View>
      <Card p={p} style={{ padding: 18, overflow: 'hidden' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}><Text style={{ color: p.muted, fontSize: 12, fontWeight: '700' }}>ПЛАН НА СЕГОДНЯ</Text><Text style={{ color: p.text, fontSize: 29, fontWeight: '900', marginTop: 5 }}>{percent}%</Text><Text style={{ color: p.muted, fontSize: 11, marginTop: 2 }}>{todayMetrics.done} из {todayMetrics.total} задач выполнено</Text></View>
          <View style={{ width: 84, height: 84, borderRadius: 42, borderWidth: 7, borderColor: p.surface3, alignItems: 'center', justifyContent: 'center' }}><View style={{ position: 'absolute', width: 84, height: 84, borderRadius: 42, borderWidth: 7, borderColor: p.accent, borderRightColor: percent >= 25 ? p.accent : 'transparent', borderBottomColor: percent >= 50 ? p.accent : 'transparent', borderLeftColor: percent >= 75 ? p.accent : 'transparent', transform: [{ rotate: '-45deg' }] }} /><Ionicons name="sparkles" color={p.accent} size={23} /></View>
        </View>
        <View style={{ marginTop: 17 }}><ProgressBar value={percent} p={p} /></View>
        <View style={{ flexDirection: 'row', gap: 18, marginTop: 14 }}><Text style={{ color: p.muted, fontSize: 11 }}> <Text style={{ color: p.text, fontWeight: '800' }}>{formatDuration(todayMetrics.planned)}</Text> запланировано</Text><Text style={{ color: p.muted, fontSize: 11 }}><Text style={{ color: p.text, fontWeight: '800' }}>{formatDuration(todayMetrics.focus)}</Text> в фокусе</Text></View>
      </Card>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}><StatTile p={p} label="Нагрузка" value={todayAnalysis.level === 'easy' ? 'Лёгкая' : todayAnalysis.level === 'balanced' ? 'Умеренная' : todayAnalysis.level === 'heavy' ? 'Плотная' : 'Перегрузка'} detail={formatDuration(todayAnalysis.taskMinutes)} icon="speedometer-outline" tint={todayAnalysis.level === 'overloaded' ? p.red : todayAnalysis.level === 'heavy' ? p.yellow : p.green} /></View>
        <View style={{ flex: 1 }}><StatTile p={p} label="Серия дней" value={`${streak.current} ${streak.current === 1 ? 'день' : streak.current > 1 && streak.current < 5 ? 'дня' : 'дней'}`} detail={`Рекорд: ${streak.best}`} icon="flame-outline" tint={p.yellow} /></View>
      </View>
      <View>
        <SectionTitle title="Три главных дела" p={p} action="Мой день" onAction={() => { setSelectedDate(today); setTab('day'); }} />
        <Card p={p} style={{ paddingHorizontal: 14, paddingVertical: 4 }}>
          {mainTasks.length ? mainTasks.map(task => renderTask(task, true)) : <EmptyState p={p} icon="star-outline" title="Выбери главное на сегодня" caption="Отметь звёздочкой до трёх задач, которые важнее всего." action="Открыть план" onAction={() => setTab('day')} />}
        </Card>
      </View>
      <View>
        <SectionTitle title="Ещё в плане" p={p} action="Все задачи" onAction={() => setTab('day')} />
        <Card p={p} style={{ paddingHorizontal: 14, paddingVertical: 4 }}>
          {secondary.length ? secondary.map(task => renderTask(task, true)) : <Text style={{ color: p.muted, fontSize: 12, paddingVertical: 14 }}>Пока нет других задач. Можно выдохнуть или добавить что-нибудь полезное.</Text>}
          {todayTasks.length > 3 ? <Pressable onPress={() => setTab('day')} style={{ paddingVertical: 11 }}><Text style={{ color: p.accent, fontWeight: '700', fontSize: 12 }}>Посмотреть весь список →</Text></Pressable> : null}
        </Card>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <PrimaryButton title="Добавить задачу" icon="add" p={p} onPress={() => { setSelectedDate(today); createTask(); }} style={{ flex: 1 }} />
        <PrimaryButton title="Итоги дня" icon="sunny-outline" p={p} variant="secondary" onPress={() => { setSelectedDate(dateKey()); setSummaryVisible(true); }} style={{ flex: 1 }} />
      </View>
      {todayAnalysis.warnings.length > 0 ? <Card p={p} style={{ flexDirection: 'row', gap: 10, backgroundColor: `${p.yellow}0D`, borderColor: `${p.yellow}35` }}><Ionicons name="alert-circle-outline" color={p.yellow} size={18} /><View style={{ flex: 1 }}><Text style={{ color: p.text, fontSize: 12, fontWeight: '700' }}>Есть что проверить в плане</Text><Text style={{ color: p.muted, fontSize: 11, marginTop: 4 }}>{todayAnalysis.warnings[0]}</Text></View></Card> : null}
    </ScrollView>;
  };

  const renderDay = () => {
    const dateStrip = Array.from({ length: 7 }, (_, index) => addDays(selectedDate, index - 3));
    const weekday = new Date(`${selectedDate}T12:00:00`).getDay();
    const fixed = (data?.blocks || []).filter(block => block.weekdays.includes(weekday));
    const main = dayTasks.filter(task => task.main).sort((a, b) => (a.startTime || '99:99').localeCompare(b.startTime || '99:99'));
    const other = dayTasks.filter(task => !task.main).sort((a, b) => (a.startTime || '99:99').localeCompare(b.startTime || '99:99'));
    return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, paddingBottom: 28, gap: 17 }}>
      <View><Text style={{ color: p.text, fontSize: 25, fontWeight: '900' }}>Мой день</Text><Text style={{ color: p.muted, fontSize: 12, marginTop: 4 }}>Собери план, который подходит тебе.</Text></View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable onPress={() => setSelectedDate(addDays(selectedDate, -7))} hitSlop={8} style={{ width: 34, height: 34, borderRadius: 12, backgroundColor: p.surface, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" color={p.muted} size={18} /></Pressable>
        <Pressable onPress={() => setSelectedDate(dateKey())} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12, backgroundColor: p.surface2 }}><Text style={{ color: p.accent, fontSize: 11, fontWeight: '800' }}>Сегодня</Text></Pressable>
        <Pressable onPress={() => setSelectedDate(addDays(selectedDate, 7))} hitSlop={8} style={{ width: 34, height: 34, borderRadius: 12, backgroundColor: p.surface, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-forward" color={p.muted} size={18} /></Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {dateStrip.map(date => {
          const active = date === selectedDate;
          const d = new Date(`${date}T12:00:00`);
          return <Pressable key={date} onPress={() => setSelectedDate(date)} style={{ width: 54, paddingVertical: 11, borderRadius: 16, alignItems: 'center', backgroundColor: active ? p.accent : p.surface, borderWidth: 1, borderColor: active ? p.accent : p.border }}>
            <Text style={{ color: active ? '#fff' : p.muted, fontSize: 10, fontWeight: '700' }}>{d.toLocaleDateString('ru-RU', { weekday: 'short' }).replace('.', '')}</Text>
            <Text style={{ color: active ? '#fff' : p.text, fontSize: 17, fontWeight: '900', marginTop: 3 }}>{d.getDate()}</Text>
          </Pressable>;
        })}
      </ScrollView>
      <Card p={p} style={{ gap: 13 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><View><Text style={{ color: p.text, fontSize: 17, fontWeight: '800' }}>{formatDateTitle(selectedDate)}</Text><Text style={{ color: p.muted, fontSize: 11, marginTop: 3 }}>{metrics.done}/{metrics.total} готово · {formatDuration(metrics.planned)} запланировано</Text></View><Text style={{ color: p.accent, fontSize: 21, fontWeight: '900' }}>{metrics.percent}%</Text></View>
        <ProgressBar value={metrics.percent} p={p} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: analysis.level === 'overloaded' ? p.red : analysis.level === 'heavy' ? p.yellow : p.green }} /><Text style={{ color: p.muted, fontSize: 11 }}>Нагрузка: <Text style={{ color: p.text, fontWeight: '700' }}>{analysis.label.toLowerCase()}</Text> · свободно около {formatDuration(analysis.freeMinutes)}</Text></View>
        {analysis.warnings.map((warning, index) => <Text key={index} style={{ color: p.yellow, fontSize: 11 }}>• {warning}</Text>)}
        <PrimaryButton title="Предложить удобное расписание" icon="sparkles-outline" p={p} onPress={() => setPlannerVisible(true)} />
      </Card>
      <View>
        <SectionTitle title="Регулярные занятия" p={p} action="Настроить" onAction={() => setTab('profile')} />
        {fixed.length ? <Card p={p} style={{ paddingVertical: 5, paddingHorizontal: 14 }}>{fixed.sort((a, b) => a.startTime.localeCompare(b.startTime)).map(block => <View key={block.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: p.border, gap: 12 }}><Text style={{ color: p.blue, width: 88, fontSize: 11, fontWeight: '800' }}>{block.startTime} — {block.endTime}</Text><View style={{ flex: 1 }}><Text style={{ color: p.text, fontSize: 13, fontWeight: '700' }}>{block.title}</Text><Text style={{ color: p.muted, fontSize: 10, marginTop: 3 }}>{block.category}</Text></View><Ionicons name="lock-closed-outline" color={p.faint} size={14} /></View>)}</Card> : <Card p={p}><EmptyState p={p} title="Добавь школу и кружки" caption="Планировщик будет учитывать их и не ставить задачи поверх." action="Настроить расписание" onAction={() => setTab('profile')} /></Card>}
      </View>
      <View>
        <SectionTitle title="Главные задачи" p={p} subtitle={`${main.length} из 3 выбрано`} action="+ Добавить" onAction={createTask} />
        <Card p={p} style={{ paddingHorizontal: 14, paddingVertical: 4 }}>{main.length ? main.map(task => renderTask(task)) : <EmptyState p={p} title="Что сегодня важнее всего?" caption="Добавь задачу и отметь её звездой — так будет проще держать фокус." action="Добавить задачу" onAction={createTask} />}</Card>
      </View>
      <View>
        <SectionTitle title="Остальные задачи" p={p} action="+ Добавить" onAction={createTask} />
        <Card p={p} style={{ paddingHorizontal: 14, paddingVertical: 4 }}>{other.length ? other.map(task => renderTask(task)) : <EmptyState p={p} title="Здесь пока свободно" caption="Добавь учебные и личные дела или используй готовый шаблон." action="Добавить задачу" onAction={createTask} />}</Card>
      </View>
      <View>
        <SectionTitle title="Быстрые шаблоны" p={p} subtitle="Добавят задачу с готовой длительностью" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{TEMPLATES.map(template => <Pressable key={template.title} onPress={() => addTemplate(template)} style={{ flexDirection: 'row', gap: 7, alignItems: 'center', padding: 11, borderRadius: 13, backgroundColor: p.surface, borderWidth: 1, borderColor: p.border }}><Ionicons name={template.icon} color={p.accent} size={15} /><Text style={{ color: p.text, fontSize: 11, fontWeight: '700' }}>{template.title}</Text><Text style={{ color: p.muted, fontSize: 10 }}>{template.duration}м</Text></Pressable>)}</View>
      </View>
      <PrimaryButton title="Добавить свою задачу" icon="add" p={p} onPress={createTask} />
    </ScrollView>;
  };

  const renderFocus = () => {
    const timer = data?.timer || DEFAULT_TIMER;
    const selectedTask = (data?.tasks || []).find(task => task.id === timer.taskId);
    const pending = (data?.tasks || []).filter(task => !task.completed && task.date === dateKey());
    const timerProgress = timer.phase === 'work' ? 1 - timer.remainingSeconds / (timer.workMinutes * 60) : 1 - timer.remainingSeconds / (timer.breakMinutes * 60);
    return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, paddingBottom: 28, gap: 18 }}>
      <View><Text style={{ color: p.text, fontSize: 25, fontWeight: '900' }}>Фокус</Text><Text style={{ color: p.muted, fontSize: 12, marginTop: 4 }}>Один спокойный отрезок за раз.</Text></View>
      <Card p={p} style={{ alignItems: 'center', paddingVertical: 25, paddingHorizontal: 20 }}>
        <View style={{ paddingHorizontal: 13, paddingVertical: 7, borderRadius: 99, backgroundColor: `${timer.phase === 'work' ? p.accent : p.green}20` }}><Text style={{ color: timer.phase === 'work' ? p.accent : p.green, fontWeight: '800', fontSize: 11, letterSpacing: 0.6 }}>{timer.phase === 'work' ? 'ВРЕМЯ СОСРЕДОТОЧИТЬСЯ' : 'ВРЕМЯ ПЕРЕДОХНУТЬ'}</Text></View>
        <View style={{ width: 228, height: 228, borderRadius: 114, borderWidth: 12, borderColor: p.surface3, alignItems: 'center', justifyContent: 'center', marginTop: 26, marginBottom: 20 }}>
          <View style={{ position: 'absolute', top: -12, left: -12, right: -12, bottom: -12, borderRadius: 114, borderWidth: 12, borderColor: 'transparent', borderTopColor: timer.phase === 'work' ? p.accent : p.green, borderRightColor: timerProgress > 0.25 ? (timer.phase === 'work' ? p.accent : p.green) : 'transparent', borderBottomColor: timerProgress > 0.5 ? (timer.phase === 'work' ? p.accent : p.green) : 'transparent', borderLeftColor: timerProgress > 0.75 ? (timer.phase === 'work' ? p.accent : p.green) : 'transparent', transform: [{ rotate: '-45deg' }] }} />
          <Text style={{ color: p.text, fontSize: 48, fontWeight: '900', letterSpacing: -2, fontVariant: ['tabular-nums'] }}>{formatTimer(timer.remainingSeconds)}</Text>
          <Text style={{ color: p.muted, fontSize: 11, marginTop: 4 }}>{timer.status === 'running' ? 'Идёт сессия' : timer.status === 'paused' ? 'На паузе' : 'Готов к старту'}</Text>
        </View>
        <View style={{ width: '100%', gap: 9 }}>
          <PrimaryButton title={timer.status === 'running' ? 'Пауза' : 'Начать'} icon={timer.status === 'running' ? 'pause' : 'play'} p={p} onPress={startPauseTimer} />
          <PrimaryButton title="Сбросить" icon="refresh" p={p} variant="secondary" onPress={resetTimer} />
        </View>
      </Card>
      <View>
        <SectionTitle title="Моя задача" p={p} subtitle="Фокус-сессия будет привязана к выбранному делу" />
        <Card p={p} style={{ gap: 10 }}>
          <Text style={{ color: p.faint, fontSize: 10 }}>{timer.status === 'running' ? 'Выбор задачи заблокирован до конца сессии.' : 'Выбери задачу для следующей сессии.'}</Text>
          <Pressable disabled={timer.status === 'running'} onPress={() => chooseTimerTask(null)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, opacity: timer.status === 'running' ? 0.55 : 1 }}><Ionicons name={timer.taskId === null ? 'radio-button-on' : 'radio-button-off'} color={timer.taskId === null ? p.accent : p.faint} size={18} /><Text style={{ color: p.text, fontSize: 12, fontWeight: '600' }}>Без привязки к задаче</Text></Pressable>
          {pending.slice(0, 6).map(task => <Pressable key={task.id} disabled={timer.status === 'running'} onPress={() => chooseTimerTask(task.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, opacity: timer.status === 'running' ? 0.55 : 1 }}><Ionicons name={timer.taskId === task.id ? 'radio-button-on' : 'radio-button-off'} color={timer.taskId === task.id ? p.accent : p.faint} size={18} /><View style={{ flex: 1 }}><Text style={{ color: p.text, fontSize: 12, fontWeight: '700' }}>{task.title}</Text><Text style={{ color: p.muted, fontSize: 10, marginTop: 2 }}>{task.durationMinutes} мин · {task.category}</Text></View></Pressable>)}
          {selectedTask ? <Text style={{ color: p.green, fontSize: 10, marginTop: 3 }}>Выбрано: {selectedTask.title}</Text> : null}
          {!pending.length ? <Text style={{ color: p.muted, fontSize: 11 }}>На сегодня пока нет незавершённых задач.</Text> : null}
        </Card>
      </View>
      <View>
        <SectionTitle title="Длина цикла" p={p} />
        <View style={{ flexDirection: 'row', gap: 8 }}>{[{ label: '25 / 5', work: 25, rest: 5 }, { label: '40 / 10', work: 40, rest: 10 }, { label: '50 / 10', work: 50, rest: 10 }].map(item => <View key={item.label} style={{ flex: 1 }}><Chip p={p} title={item.label} active={timer.workMinutes === item.work && timer.breakMinutes === item.rest} onPress={() => setFocusDuration(item.work, item.rest)} /></View>)}</View>
        <Text style={{ color: p.faint, fontSize: 10, marginTop: 8 }}>Интервалы можно менять, когда таймер остановлен.</Text>
      </View>
      {timer.phase === 'break' ? <Card p={p} style={{ backgroundColor: `${p.green}0D`, borderColor: `${p.green}30` }}><Text style={{ color: p.green, fontWeight: '800', fontSize: 13 }}>Небольшая пауза — тоже часть плана</Text><Text style={{ color: p.muted, fontSize: 12, lineHeight: 18, marginTop: 6 }}>Встань, посмотри вдаль, попей воды или немного потянись. Выбери то, что сейчас приятно.</Text></Card> : <Card p={p} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Ionicons name="notifications-outline" color={p.blue} size={19} /><Text style={{ color: p.muted, fontSize: 11, lineHeight: 16, flex: 1 }}>При запуске можно разрешить уведомления. Они напомнят об окончании сессии, даже когда приложение свернуто.</Text></Card>}
      <Card p={p} style={{ gap: 6 }}><Text style={{ color: p.muted, fontSize: 11, fontWeight: '700' }}>СЕГОДНЯ В ФОКУСЕ</Text><Text style={{ color: p.text, fontSize: 24, fontWeight: '900' }}>{formatDuration((data?.sessions || []).filter(item => item.date === dateKey()).reduce((sum, item) => sum + item.durationMinutes, 0))}</Text><Text style={{ color: p.muted, fontSize: 11 }}>{(data?.sessions || []).filter(item => item.date === dateKey()).length} завершённых сессий</Text></Card>
    </ScrollView>;
  };

  const renderProgress = () => {
    const today = dateKey();
    const week = Array.from({ length: 7 }, (_, index) => addDays(today, index - 6));
    const weekly = week.map(date => ({ date, ...getDayMetrics(data?.tasks || [], data?.sessions || [], date) }));
    const totalDone = weekly.reduce((sum, item) => sum + item.done, 0);
    const totalPlanned = weekly.reduce((sum, item) => sum + item.total, 0);
    const focusTotal = weekly.reduce((sum, item) => sum + item.focus, 0);
    const monthStart = addDays(today, -29);
    const monthDone = (data?.tasks || []).filter(task => task.completed && task.completedAt && task.completedAt.slice(0, 10) >= monthStart && task.completedAt.slice(0, 10) <= today).length;
    const monthFocus = (data?.sessions || []).filter(session => session.date >= monthStart && session.date <= today).reduce((sum, session) => sum + session.durationMinutes, 0);
    const calendarStart = addDays(today, -27);
    const calendarOffset = (new Date(`${calendarStart}T12:00:00`).getDay() + 6) % 7;
    const calendarCells: (string | null)[] = [...Array.from({ length: calendarOffset }, () => null), ...Array.from({ length: 28 }, (_, index) => addDays(today, index - 27))];
    const byCategory = (['Учёба', 'Личное', 'Отдых', 'Кружки', 'Дом'] as Category[]).map(category => ({ category, minutes: (data?.sessions || []).filter(session => session.date >= week[0] && session.date <= today && (data?.tasks || []).find(task => task.id === session.taskId)?.category === category).reduce((sum, session) => sum + session.durationMinutes, 0) + (data?.tasks || []).filter(task => task.category === category && task.date >= week[0] && task.date <= today && task.actualMinutes > 0).reduce((sum, task) => sum + task.actualMinutes, 0) })).filter(item => item.minutes > 0);
    const maxCategory = Math.max(1, ...byCategory.map(item => item.minutes));
    return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, paddingBottom: 28, gap: 18 }}>
      <View><Text style={{ color: p.text, fontSize: 25, fontWeight: '900' }}>Прогресс</Text><Text style={{ color: p.muted, fontSize: 12, marginTop: 4 }}>Смотри на динамику, а не на идеальность.</Text></View>
      <View style={{ flexDirection: 'row', gap: 9 }}><StatTile p={p} label="Выполнено за 7 дней" value={`${totalDone}`} detail={`из ${totalPlanned} задач`} icon="checkmark-done-outline" tint={p.green} /><StatTile p={p} label="Фокус за неделю" value={formatDuration(focusTotal)} icon="timer-outline" tint={p.accent} /></View>
      <Text style={{ color: p.muted, fontSize: 11, marginTop: -7 }}>План: {formatDuration(weekly.reduce((sum, item) => sum + item.planned, 0))} · зафиксировано: {formatDuration(weekly.reduce((sum, item) => sum + item.actual, 0))}</Text>
      <Card p={p} style={{ gap: 15 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ color: p.text, fontSize: 15, fontWeight: '800' }}>Последние 7 дней</Text><Text style={{ color: p.muted, fontSize: 10 }}>{totalPlanned ? Math.round(totalDone / totalPlanned * 100) : 0}% выполнено</Text></View>
        <View style={{ height: 142, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 7 }}>
          {weekly.map(item => {
            const height = item.total ? item.done / Math.max(1, item.total) * 100 : 0;
            const d = new Date(`${item.date}T12:00:00`);
            return <View key={item.date} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%', gap: 7 }}>
              <Text style={{ color: p.muted, fontSize: 9 }}>{item.total ? `${item.done}/${item.total}` : '—'}</Text>
              <View style={{ height: 96, width: '100%', justifyContent: 'flex-end', backgroundColor: p.surface2, borderRadius: 8, overflow: 'hidden' }}><View style={{ height: `${height}%`, backgroundColor: item.date === today ? p.accent : p.blue, opacity: item.total ? 1 : 0.15, borderRadius: 8 }} /></View>
              <Text style={{ color: item.date === today ? p.accent : p.muted, fontSize: 9, fontWeight: item.date === today ? '800' : '600' }}>{d.toLocaleDateString('ru-RU', { weekday: 'short' }).replace('.', '')}</Text>
            </View>;
          })}
        </View>
      </Card>
      <Card p={p} style={{ gap: 15 }}>
        <Text style={{ color: p.text, fontSize: 15, fontWeight: '800' }}>Время по категориям</Text>
        {byCategory.length ? byCategory.map(item => <View key={item.category} style={{ gap: 6 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ color: p.text, fontSize: 12, fontWeight: '700' }}>{item.category}</Text><Text style={{ color: p.muted, fontSize: 11 }}>{formatDuration(item.minutes)}</Text></View><ProgressBar p={p} value={item.minutes / maxCategory * 100} color={CATEGORY_COLORS[item.category]} /></View>) : <Text style={{ color: p.muted, fontSize: 12, lineHeight: 18 }}>Когда появятся фокус-сессии с привязкой к задачам, здесь будет распределение времени по категориям.</Text>}
        <Text style={{ color: p.faint, fontSize: 10, lineHeight: 15 }}>Время считается по завершённым фокус-сессиям и записанному фактическому времени задач.</Text>
      </Card>
      <View style={{ flexDirection: 'row', gap: 10 }}><StatTile p={p} label="Текущая серия" value={`${streak.current}`} detail={`Лучший результат: ${streak.best}`} icon="flame-outline" tint={p.yellow} /><StatTile p={p} label="Активных дней" value={`${streak.activeDays.size}`} detail="За всё время" icon="calendar-outline" tint={p.blue} /></View>
      <Card p={p} style={{ gap: 13 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ color: p.text, fontSize: 15, fontWeight: '800' }}>Календарь активности</Text><Text style={{ color: p.muted, fontSize: 10 }}>28 дней</Text></View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>{['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(day => <Text key={day} style={{ width: '13%', color: p.faint, fontSize: 9, textAlign: 'center' }}>{day}</Text>)}</View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, justifyContent: 'space-between' }}>
          {calendarCells.map((date, index) => {
            if (!date) return <View key={`empty-${index}`} style={{ width: '11%', aspectRatio: 1 }} />;
            const active = streak.activeDays.has(date);
            const isToday = date === today;
            return <View key={date} style={{ width: '11%', aspectRatio: 1, borderRadius: 8, backgroundColor: active ? `${p.green}BB` : p.surface2, borderWidth: isToday ? 1 : 0, borderColor: p.accent, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: active ? '#102019' : p.faint, fontSize: 9, fontWeight: isToday ? '900' : '600' }}>{new Date(`${date}T12:00:00`).getDate()}</Text></View>;
          })}
        </View>
        <Text style={{ color: p.faint, fontSize: 10 }}>Активность отмечается, когда ты завершаешь задачу или фокус-сессию. Перерыв в серии — обычная часть жизни.</Text>
      </Card>
      <Card p={p} style={{ gap: 13 }}>
        <Text style={{ color: p.text, fontSize: 15, fontWeight: '800' }}>Достижения</Text>
        {[
          { title: 'Первый фокус', caption: 'Заверши первую фокус-сессию', unlocked: (data?.sessions || []).length >= 1, icon: 'timer-outline' as const },
          { title: 'Десять маленьких побед', caption: 'Отметь 10 задач выполненными', unlocked: (data?.tasks || []).filter(task => task.completed).length >= 10, icon: 'checkmark-done-outline' as const },
          { title: 'Час концентрации', caption: 'Набери 60 минут фокус-сессий', unlocked: (data?.sessions || []).reduce((sum, session) => sum + session.durationMinutes, 0) >= 60, icon: 'hourglass-outline' as const },
          { title: 'Неделя в своём ритме', caption: 'Собери серию из 7 активных дней', unlocked: streak.best >= 7, icon: 'flame-outline' as const },
        ].map(item => <View key={item.title} style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}><View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: item.unlocked ? `${p.yellow}22` : p.surface2, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={item.icon} color={item.unlocked ? p.yellow : p.faint} size={17} /></View><View style={{ flex: 1 }}><Text style={{ color: item.unlocked ? p.text : p.muted, fontSize: 12, fontWeight: '800' }}>{item.title}</Text><Text style={{ color: p.faint, fontSize: 10, marginTop: 2 }}>{item.caption}</Text></View><Ionicons name={item.unlocked ? 'checkmark-circle' : 'lock-closed-outline'} color={item.unlocked ? p.green : p.faint} size={17} /></View>)}
      </Card>
      <Card p={p} style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ color: p.text, fontSize: 15, fontWeight: '800' }}>Месяц в цифрах</Text><Text style={{ color: p.muted, fontSize: 10 }}>30 дней</Text></View>
        <View style={{ flexDirection: 'row', gap: 10 }}><View style={{ flex: 1 }}><Text style={{ color: p.accent, fontSize: 22, fontWeight: '900' }}>{monthDone}</Text><Text style={{ color: p.muted, fontSize: 10 }}>задач выполнено</Text></View><View style={{ flex: 1 }}><Text style={{ color: p.green, fontSize: 22, fontWeight: '900' }}>{formatDuration(monthFocus)}</Text><Text style={{ color: p.muted, fontSize: 10 }}>в фокусе</Text></View></View>
      </Card>
      <Card p={p} style={{ gap: 11 }}>
        <Text style={{ color: p.text, fontSize: 15, fontWeight: '800' }}>История продуктивности</Text>
        {weekly.slice().reverse().map(item => <View key={item.date} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Text style={{ color: p.muted, fontSize: 10, width: 66 }}>{formatShortDate(item.date)}</Text><View style={{ flex: 1 }}><ProgressBar p={p} value={item.percent} color={p.blue} /></View><Text style={{ color: p.text, fontSize: 10, fontWeight: '700', width: 48, textAlign: 'right' }}>{item.done}/{item.total}</Text></View>)}
      </Card>
      <Card p={p} style={{ gap: 8 }}><Text style={{ color: p.text, fontSize: 15, fontWeight: '800' }}>Итоги дня</Text><Text style={{ color: p.muted, fontSize: 11, lineHeight: 16 }}>Подведи итоги, посмотри, что получилось, и спокойно перенеси незавершённое.</Text><PrimaryButton title="Открыть итоги" icon="sunny-outline" p={p} onPress={() => { setSelectedDate(dateKey()); setSummaryVisible(true); }} /></Card>
    </ScrollView>;
  };

  const renderProfile = () => {
    const settings = data?.settings || DEFAULT_SETTINGS;
    const days = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
    return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, paddingBottom: 30, gap: 18 }}>
      <View><Text style={{ color: p.text, fontSize: 25, fontWeight: '900' }}>Профиль</Text><Text style={{ color: p.muted, fontSize: 12, marginTop: 4 }}>Настрой tempo. под себя.</Text></View>
      <Card p={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }}>
        <View style={{ width: 54, height: 54, borderRadius: 18, backgroundColor: `${p.accent}22`, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.accent, fontSize: 21, fontWeight: '900' }}>{settings.displayName ? settings.displayName.slice(0, 1).toUpperCase() : '✦'}</Text></View>
        <View style={{ flex: 1 }}><Text style={{ color: p.text, fontSize: 16, fontWeight: '800' }}>{settings.displayName || 'Твой профиль'}</Text><Text style={{ color: p.muted, fontSize: 11, marginTop: 3 }}>Твой день. Твой ритм.</Text></View>
        <Pressable onPress={() => { setNameDraft(settings.displayName); setProfileNameEdit(true); }}><Ionicons name="create-outline" size={20} color={p.accent} /></Pressable>
      </Card>
      <View>
        <SectionTitle title="Внешний вид" p={p} />
        <Card p={p} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Ionicons name={settings.theme === 'dark' ? 'moon' : 'sunny'} color={p.accent} size={19} /><View><Text style={{ color: p.text, fontWeight: '700', fontSize: 13 }}>Тема приложения</Text><Text style={{ color: p.muted, fontSize: 10, marginTop: 2 }}>Можно переключить в любой момент</Text></View></View>
          <View style={{ flexDirection: 'row', gap: 6 }}><Chip p={p} title="Тёмная" active={settings.theme === 'dark'} onPress={() => saveSettings({ ...settings, theme: 'dark' })} /><Chip p={p} title="Светлая" active={settings.theme === 'light'} onPress={() => saveSettings({ ...settings, theme: 'light' })} /></View>
        </Card>
      </View>
      <View>
        <SectionTitle title="Регулярное расписание" p={p} action="+ Добавить" onAction={() => { setEditingBlock(null); setBlockEditor(true); }} subtitle="Фиксированные занятия, которые планировщик не будет сдвигать" />
        <Card p={p} style={{ paddingHorizontal: 14, paddingVertical: 3 }}>
          {(data?.blocks || []).length ? (data?.blocks || []).map(block => <View key={block.id} style={{ paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: p.border, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: `${p.blue}18`, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="calendar" color={p.blue} size={17} /></View>
            <View style={{ flex: 1 }}><Text style={{ color: p.text, fontWeight: '700', fontSize: 12 }}>{block.title}</Text><Text style={{ color: p.muted, fontSize: 10, marginTop: 3 }}>{block.startTime}–{block.endTime} · {block.weekdays.map(day => days[day]).join(', ')}</Text></View>
            <Pressable onPress={() => { setEditingBlock(block); setBlockEditor(true); }} hitSlop={6}><Ionicons name="create-outline" color={p.muted} size={18} /></Pressable>
            <Pressable onPress={() => handleDeleteBlock(block)} hitSlop={6}><Ionicons name="trash-outline" color={p.faint} size={17} /></Pressable>
          </View>) : <EmptyState p={p} title="Пока нет постоянных занятий" caption="Добавь школу, секции и кружки — tempo. будет учитывать их в планировании." action="Добавить занятие" onAction={() => { setEditingBlock(null); setBlockEditor(true); }} />}
        </Card>
      </View>
      <View>
        <SectionTitle title="Фокус-сессии" p={p} subtitle="Настройки по умолчанию" />
        <Card p={p} style={{ gap: 12 }}><View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ color: p.text, fontSize: 12, fontWeight: '700' }}>Работа</Text><Text style={{ color: p.accent, fontWeight: '800', fontSize: 13 }}>{settings.workMinutes} минут</Text></View><View style={{ flexDirection: 'row', gap: 7 }}>{[15, 25, 30, 40, 50].map(value => <View key={value} style={{ flex: 1 }}><Chip p={p} compact title={`${value}`} active={settings.workMinutes === value} onPress={() => setFocusDuration(value, settings.breakMinutes)} /></View>)}</View><View style={{ height: 1, backgroundColor: p.border }} /><View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ color: p.text, fontSize: 12, fontWeight: '700' }}>Перерыв</Text><Text style={{ color: p.green, fontWeight: '800', fontSize: 13 }}>{settings.breakMinutes} минут</Text></View><View style={{ flexDirection: 'row', gap: 7 }}>{[5, 10, 15].map(value => <View key={value} style={{ flex: 1 }}><Chip p={p} compact title={`${value}`} active={settings.breakMinutes === value} onPress={() => setFocusDuration(settings.workMinutes, value)} /></View>)}</View></Card>
      </View>
      <View>
        <SectionTitle title="Мой tempo." p={p} />
        <Card p={p} style={{ gap: 12 }}>
          <Pressable onPress={() => { setSelectedDate(dateKey()); setSummaryVisible(true); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}><Ionicons name="sunny-outline" color={p.accent} size={19} /><Text style={{ color: p.text, fontSize: 12, fontWeight: '700', flex: 1 }}>Итоги дня</Text><Ionicons name="chevron-forward" color={p.faint} size={17} /></Pressable>
          <View style={{ height: 1, backgroundColor: p.border }} />
          <Pressable onPress={async () => { try { const backup = await exportData(); await Share.share({ title: 'Резервная копия tempo.', message: backup }); } catch (error) { console.error(error); Alert.alert('Не удалось подготовить копию', 'Попробуй ещё раз.'); } }} style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}><Ionicons name="cloud-download-outline" color={p.accent} size={19} /><View style={{ flex: 1 }}><Text style={{ color: p.text, fontSize: 12, fontWeight: '700' }}>Поделиться копией данных</Text><Text style={{ color: p.muted, fontSize: 10, marginTop: 3 }}>JSON с задачами и статистикой</Text></View><Ionicons name="chevron-forward" color={p.faint} size={17} /></Pressable>
          <View style={{ height: 1, backgroundColor: p.border }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}><Ionicons name="shield-checkmark-outline" color={p.green} size={19} /><View style={{ flex: 1 }}><Text style={{ color: p.text, fontSize: 12, fontWeight: '700' }}>Данные хранятся на устройстве</Text><Text style={{ color: p.muted, fontSize: 10, marginTop: 3 }}>Аккаунт и облачная синхронизация не требуются.</Text></View></View>
          <View style={{ height: 1, backgroundColor: p.border }} />
          <Pressable onPress={() => Alert.alert('Сбросить данные?', 'Все задачи, расписание и статистика будут удалены с этого устройства.', [{ text: 'Отмена', style: 'cancel' }, { text: 'Сбросить', style: 'destructive', onPress: async () => { try { await cancelTimerNotification(timerRef.current.notificationId); await clearAllData(); const loaded = await loadAll(); timerRef.current = loaded.timer; patchData(loaded); setTab('home'); } catch (error) { console.error(error); Alert.alert('Не удалось удалить данные', 'Данные не удалось полностью сбросить. Перезапусти приложение и попробуй ещё раз.'); } } }])} style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}><Ionicons name="trash-outline" color={p.red} size={19} /><Text style={{ color: p.red, fontSize: 12, fontWeight: '700', flex: 1 }}>Удалить все данные</Text><Ionicons name="chevron-forward" color={p.faint} size={17} /></Pressable>
        </Card>
      </View>
      <Text style={{ color: p.faint, fontSize: 10, textAlign: 'center' }}>tempo. · версия 1.0.0 · без гонки за идеальностью</Text>
    </ScrollView>;
  };

  const renderPlannerModal = () => {
    const proposal = buildScheduleProposal(data?.tasks || [], data?.blocks || [], selectedDate, data?.sessions || []);
    const dayAnalysis = analyzeDay(data?.tasks || [], data?.blocks || [], selectedDate, data?.sessions || []);
    return <Modal visible={plannerVisible} transparent animationType="slide" onRequestClose={() => setPlannerVisible(false)}>
      <View style={{ flex: 1, backgroundColor: p.overlay, justifyContent: 'flex-end' }}>
        <View style={{ maxHeight: '90%', backgroundColor: p.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, borderWidth: 1, borderColor: p.border }}>
          <ModalHeader title="Умное планирование" subtitle="Предложение можно применить или закрыть без изменений" onClose={() => setPlannerVisible(false)} p={p} />
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingBottom: 12 }}>
            <Card p={p} style={{ gap: 9 }}><Text style={{ color: p.text, fontSize: 16, fontWeight: '800' }}>{dayAnalysis.label}</Text><Text style={{ color: p.muted, fontSize: 12, lineHeight: 18 }}>Задачи: {formatDuration(dayAnalysis.taskMinutes)} · регулярные занятия: {formatDuration(dayAnalysis.fixedMinutes)} · буфер на паузы: {formatDuration(dayAnalysis.breakMinutes)}.</Text><ProgressBar p={p} value={Math.min(100, (dayAnalysis.taskMinutes + dayAnalysis.fixedMinutes + dayAnalysis.breakMinutes) / (14 * 60) * 100)} color={dayAnalysis.level === 'overloaded' ? p.red : dayAnalysis.level === 'heavy' ? p.yellow : p.accent} /><Text style={{ color: p.muted, fontSize: 10 }}>Доступное окно расчёта: 08:00–22:00. Это оценка времени, а не оценка твоей продуктивности.</Text></Card>
            <View style={{ gap: 7 }}>{proposal.explanation.map((line, index) => <View key={index} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}><Ionicons name="checkmark-circle" color={p.green} size={15} /><Text style={{ color: p.muted, fontSize: 11, lineHeight: 16, flex: 1 }}>{line}</Text></View>)}</View>
            <View style={{ gap: 8 }}><SectionTitle title={`Предлагаемое расписание · ${proposal.moved} изменений`} p={p} />{proposal.tasks.length ? proposal.tasks.map(task => <View key={task.id} style={{ flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: p.border }}><View style={{ flex: 1 }}><Text style={{ color: p.text, fontSize: 12, fontWeight: '700' }}>{task.title}</Text><Text style={{ color: p.muted, fontSize: 10, marginTop: 3 }}>{task.category} · {task.durationMinutes} мин</Text></View><View style={{ alignItems: 'flex-end' }}><Text style={{ color: task.startTime ? p.accent : p.yellow, fontSize: 12, fontWeight: '800' }}>{task.startTime && task.endTime ? `${task.startTime}–${task.endTime}` : 'Без свободного окна'}</Text><Text style={{ color: p.faint, fontSize: 9, marginTop: 2 }}>{task.startTime === (data?.tasks || []).find(item => item.id === task.id)?.startTime ? 'Без изменений' : 'Новое время'}</Text></View></View>) : <Text style={{ color: p.muted, fontSize: 12 }}>На этот день нет незавершённых задач для распределения.</Text>}</View>
            {proposal.unresolved.length ? <Card p={p} style={{ backgroundColor: `${p.yellow}0D`, borderColor: `${p.yellow}40`, gap: 5 }}><Text style={{ color: p.yellow, fontWeight: '800', fontSize: 12 }}>Не всё поместилось</Text><Text style={{ color: p.muted, fontSize: 11, lineHeight: 16 }}>Не помещаются: {proposal.unresolved.map(task => task.title).join(', ')}. Они останутся как есть — можно вручную перенести часть на другой день.</Text></Card> : null}
          </ScrollView>
          <View style={{ flexDirection: 'row', gap: 9, paddingTop: 13 }}><View style={{ flex: 1 }}><PrimaryButton title="Не менять" variant="secondary" p={p} onPress={() => setPlannerVisible(false)} /></View><View style={{ flex: 1 }}><PrimaryButton title="Применить план" icon="checkmark" p={p} onPress={applySchedule} /></View></View>
        </View>
      </View>
    </Modal>;
  };

  const renderSummaryModal = () => {
    const done = dayTasks.filter(task => task.completed);
    const pending = dayTasks.filter(task => !task.completed);
    const actualByTasks = dayTasks.reduce((sum, task) => sum + task.actualMinutes, 0);
    const focusMinutes = (data?.sessions || []).filter(session => session.date === selectedDate).reduce((sum, session) => sum + session.durationMinutes, 0);
    const actual = actualByTasks + focusMinutes;
    const summaryAnalysis = analyzeDay(data?.tasks || [], data?.blocks || [], selectedDate, data?.sessions || []);
    const realism = summaryAnalysis.level === 'overloaded' ? 'План был слишком плотным' : summaryAnalysis.level === 'heavy' ? 'День получился насыщенным' : done.length ? 'План выглядел реалистично' : 'День ещё не завершён';
    return <Modal visible={summaryVisible} transparent animationType="slide" onRequestClose={() => setSummaryVisible(false)}>
      <View style={{ flex: 1, backgroundColor: p.overlay, justifyContent: 'flex-end' }}>
        <View style={{ maxHeight: '92%', backgroundColor: p.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, borderWidth: 1, borderColor: p.border }}>
          <ModalHeader title="Итоги дня" subtitle={formatDateTitle(selectedDate)} onClose={() => setSummaryVisible(false)} p={p} />
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingBottom: 12 }}>
            <View style={{ flexDirection: 'row', gap: 9 }}><StatTile p={p} label="Выполнено" value={`${done.length}/${dayTasks.length}`} icon="checkmark-done" tint={p.green} /><StatTile p={p} label="Фокус и факт" value={formatDuration(actual)} icon="time-outline" tint={p.accent} /></View>
            <Card p={p} style={{ gap: 9 }}><Text style={{ color: p.text, fontSize: 14, fontWeight: '800' }}>Что получилось</Text>{done.length ? done.map(task => <View key={task.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Ionicons name="checkmark-circle" color={p.green} size={16} /><Text style={{ color: p.muted, fontSize: 12, flex: 1 }}>{task.title}</Text></View>) : <Text style={{ color: p.muted, fontSize: 11 }}>Пока нет отмеченных выполненных задач. Начать можно с одного небольшого дела.</Text>}</Card>
            <Card p={p} style={{ gap: 9 }}><Text style={{ color: p.text, fontSize: 14, fontWeight: '800' }}>Что осталось</Text>{pending.length ? pending.slice(0, 8).map(task => <View key={task.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Ionicons name="ellipse-outline" color={p.faint} size={15} /><Text style={{ color: p.muted, fontSize: 12, flex: 1 }}>{task.title}</Text><Text style={{ color: p.faint, fontSize: 10 }}>{task.durationMinutes}м</Text></View>) : <Text style={{ color: p.green, fontSize: 12 }}>Все задачи из плана отмечены выполненными.</Text>}</Card>
            <Card p={p} style={{ gap: 6 }}><Text style={{ color: p.text, fontSize: 14, fontWeight: '800' }}>Насколько реалистичным был план?</Text><Text style={{ color: summaryAnalysis.level === 'overloaded' ? p.yellow : p.green, fontSize: 12, fontWeight: '800' }}>{realism}</Text><Text style={{ color: p.muted, fontSize: 11, lineHeight: 16 }}>Запланировано: {formatDuration(metrics.planned)}. Зафиксировано фокуса и фактического времени: {formatDuration(actual)}. {summaryAnalysis.warnings[0] || 'На следующий день можно оставить похожий объём или сделать его чуть свободнее.'}</Text></Card>
            {pending.length ? <PrimaryButton title={`Перенести ${pending.length} незавершённых на завтра`} icon="arrow-forward" p={p} onPress={moveOpenTasksToTomorrow} /> : null}
            <Text style={{ color: p.faint, fontSize: 10, lineHeight: 15, textAlign: 'center' }}>Пропущенные задачи — это информация для следующего плана, а не повод себя ругать.</Text>
          </ScrollView>
        </View>
      </View>
    </Modal>;
  };

  if (loading) return <LoadingScreen p={p} />;
  if (loadError || !data) return <SafeAreaView style={{ flex: 1, backgroundColor: p.background, justifyContent: 'center', padding: 28 }}><Text style={{ color: p.text, fontSize: 18, fontWeight: '800', textAlign: 'center' }}>tempo. не удалось запуститься</Text><Text style={{ color: p.muted, textAlign: 'center', marginTop: 10 }}>{loadError}</Text><PrimaryButton title="Повторить" p={p} onPress={async () => { setLoading(true); setLoadError(null); try { const loaded = await loadAll(); setData(loaded); timerRef.current = loaded.timer; } catch { setLoadError('Не удалось открыть базу данных.'); } finally { setLoading(false); } }} /></SafeAreaView>;

  return <SafeAreaView style={{ flex: 1, backgroundColor: p.background }}>
    <RNStatusBar barStyle={data.settings.theme === 'dark' ? 'light-content' : 'dark-content'} />
    <View style={{ flex: 1 }}>{tab === 'home' ? renderHome() : tab === 'day' ? renderDay() : tab === 'focus' ? renderFocus() : tab === 'progress' ? renderProgress() : renderProfile()}</View>
    <View style={{ height: 72, paddingHorizontal: 7, paddingTop: 8, paddingBottom: Platform.OS === 'ios' ? 2 : 5, backgroundColor: p.tab, borderTopWidth: 1, borderTopColor: p.border, flexDirection: 'row', justifyContent: 'space-around' }}>
      {NAV.map(item => {
        const active = tab === item.key;
        return <Pressable key={item.key} onPress={() => { setTab(item.key); Haptics.selectionAsync().catch(() => undefined); }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 }}>
          <View style={{ minWidth: 42, height: 28, paddingHorizontal: 12, borderRadius: 12, backgroundColor: active ? `${p.accent}20` : 'transparent', alignItems: 'center', justifyContent: 'center' }}><Ionicons name={active ? item.activeIcon : item.icon} color={active ? p.accent : p.faint} size={19} /></View>
          <Text style={{ color: active ? p.accent : p.faint, fontSize: 9, fontWeight: active ? '800' : '600' }}>{item.title}</Text>
        </Pressable>;
      })}
    </View>
    <TaskEditor visible={taskEditor} initial={editingTask} initialDate={selectedDate} p={p} onClose={() => { setTaskEditor(false); setEditingTask(null); }} onSave={handleSaveTask} />
    <BlockEditor visible={blockEditor} initial={editingBlock} p={p} onClose={() => { setBlockEditor(false); setEditingBlock(null); }} onSave={handleSaveBlock} />
    {renderPlannerModal()}
    {renderSummaryModal()}
    <Modal visible={profileNameEdit} transparent animationType="fade" onRequestClose={() => setProfileNameEdit(false)}>
      <View style={{ flex: 1, backgroundColor: p.overlay, justifyContent: 'center', padding: 22 }}><View style={{ backgroundColor: p.background, borderRadius: 24, padding: 20, borderWidth: 1, borderColor: p.border }}>
        <ModalHeader title="Как тебя называть?" subtitle="Имя будет видно только в приложении" onClose={() => setProfileNameEdit(false)} p={p} />
        <Field p={p} label="ИМЯ" value={nameDraft} onChangeText={setNameDraft} placeholder="Например, Саша" maxLength={24} />
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}><View style={{ flex: 1 }}><PrimaryButton title="Отмена" variant="secondary" p={p} onPress={() => setProfileNameEdit(false)} /></View><View style={{ flex: 1 }}><PrimaryButton title="Сохранить" p={p} onPress={saveName} /></View></View>
      </View></View>
    </Modal>
  </SafeAreaView>;
}

export default function App() {
  return <SafeAreaProvider><AppContent /></SafeAreaProvider>;
}
