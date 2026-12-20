import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CATEGORIES, CATEGORY_COLORS, Category, FixedBlock, Priority, Task } from './types';
import { addDays, dateKey, formatShortDate, timeToMinutes, minutesToTime } from './utils';
import { Palette } from './theme';
import { Chip, Field, ModalHeader, PrimaryButton } from './ui';

const WEEKDAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

export function TaskEditor({ visible, initial, initialDate, p, onClose, onSave }: {
  visible: boolean; initial: Task | null; initialDate: string; p: Palette; onClose: () => void; onSave: (task: Task) => void;
}) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<Category>('Учёба');
  const [date, setDate] = useState(initialDate);
  const [duration, setDuration] = useState('30');
  const [priority, setPriority] = useState<Priority>('medium');
  const [startTime, setStartTime] = useState('');
  const [main, setMain] = useState(false);
  const [difficulty, setDifficulty] = useState(2);

  useEffect(() => {
    if (!visible) return;
    setTitle(initial?.title || '');
    setCategory(initial?.category || 'Учёба');
    setDate(initial?.date || initialDate);
    setDuration(String(initial?.durationMinutes || 30));
    setPriority(initial?.priority || 'medium');
    setStartTime(initial?.startTime || '');
    setMain(initial?.main || false);
    setDifficulty(initial?.difficulty || 2);
  }, [visible, initial, initialDate]);

  const handleSave = () => {
    const clean = title.trim();
    const minutes = Number(duration);
    if (!clean) { Alert.alert('Добавь название', 'Напиши, что нужно сделать.'); return; }
    if (!Number.isFinite(minutes) || minutes < 5 || minutes > 600) { Alert.alert('Проверь длительность', 'Укажи от 5 до 600 минут.'); return; }
    let normalizedStart: string | null = null;
    let endTime: string | null = null;
    if (startTime.trim()) {
      const match = /^(\d{1,2}):(\d{2})$/.exec(startTime.trim());
      if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) { Alert.alert('Неверное время', 'Используй формат ЧЧ:ММ, например 16:30.'); return; }
      normalizedStart = `${String(Number(match[1])).padStart(2, '0')}:${match[2]}`;
      if (timeToMinutes(normalizedStart) + minutes > 24 * 60) { Alert.alert('Слишком позднее время', 'Задача должна завершиться до полуночи.'); return; }
      endTime = minutesToTime(timeToMinutes(normalizedStart) + minutes);
    }
    const task: Task = {
      id: initial?.id || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      title: clean, category, date, durationMinutes: minutes, actualMinutes: initial?.actualMinutes || 0,
      priority, startTime: normalizedStart, endTime, completed: initial?.completed || false, main,
      difficulty, createdAt: initial?.createdAt || new Date().toISOString(), completedAt: initial?.completedAt || null,
    };
    onSave(task);
  };

  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <View style={{ flex: 1, backgroundColor: p.overlay, justifyContent: 'flex-end' }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ maxHeight: '94%' }}>
        <View style={{ backgroundColor: p.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 22, paddingHorizontal: 20, paddingBottom: 26, borderColor: p.border, borderWidth: 1 }}>
          <ModalHeader title={initial ? 'Изменить задачу' : 'Новая задача'} subtitle="Маленький шаг — тоже движение" onClose={onClose} p={p} />
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 16, paddingBottom: 12 }}>
            <Field p={p} label="НАЗВАНИЕ" value={title} onChangeText={setTitle} placeholder="Например, подготовиться к алгебре" maxLength={70} />
            <View style={{ gap: 9 }}><Text style={{ color: p.muted, fontSize: 12, fontWeight: '700' }}>КАТЕГОРИЯ</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{CATEGORIES.map(item => <Chip key={item} title={item} p={p} active={category === item} color={CATEGORY_COLORS[item]} onPress={() => setCategory(item)} />)}</View></View>
            <View style={{ gap: 9 }}><Text style={{ color: p.muted, fontSize: 12, fontWeight: '700' }}>ДЕНЬ</Text><View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Chip p={p} title="‹" onPress={() => setDate(addDays(date, -1))} /><Chip p={p} title="Сегодня" active={date === dateKey()} onPress={() => setDate(dateKey())} /><Chip p={p} title={formatShortDate(date)} active /><Chip p={p} title="›" onPress={() => setDate(addDays(date, 1))} /></View></View>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1 }}><Field p={p} label="ДЛИТЕЛЬНОСТЬ, МИН" value={duration} onChangeText={setDuration} keyboardType="number-pad" placeholder="30" /></View>
              <View style={{ flex: 1 }}><Field p={p} label="НАЧАЛО (НЕОБЯЗ.)" value={startTime} onChangeText={setStartTime} placeholder="16:30" /></View>
            </View>
            <View style={{ gap: 9 }}><Text style={{ color: p.muted, fontSize: 12, fontWeight: '700' }}>ПРИОРИТЕТ</Text><View style={{ flexDirection: 'row', gap: 8 }}>{([{ id: 'high', title: 'Важная' }, { id: 'medium', title: 'Обычная' }, { id: 'low', title: 'Можно позже' }] as const).map(item => <Chip key={item.id} p={p} title={item.title} active={priority === item.id} color={item.id === 'high' ? p.red : item.id === 'low' ? p.blue : p.accent} onPress={() => setPriority(item.id)} />)}</View></View>
            <View style={{ gap: 9 }}><Text style={{ color: p.muted, fontSize: 12, fontWeight: '700' }}>СЛОЖНОСТЬ</Text><View style={{ flexDirection: 'row', gap: 8 }}>{['Легко', 'Средне', 'Сложно'].map((item, index) => <Chip key={item} p={p} title={item} active={difficulty === index + 1} onPress={() => setDifficulty(index + 1)} />)}</View></View>
            <Pressable onPress={() => setMain(!main)} style={{ flexDirection: 'row', alignItems: 'center', gap: 11, padding: 13, backgroundColor: p.surface, borderRadius: 14, borderWidth: 1, borderColor: p.border }}>
              <View style={{ width: 22, height: 22, borderRadius: 7, backgroundColor: main ? p.accent : p.surface3, alignItems: 'center', justifyContent: 'center' }}>{main ? <Ionicons name="checkmark" size={15} color="#fff" /> : null}</View>
              <View style={{ flex: 1 }}><Text style={{ color: p.text, fontWeight: '700', fontSize: 13 }}>Главная задача дня</Text><Text style={{ color: p.muted, fontSize: 11, marginTop: 2 }}>Выделить среди трёх главных приоритетов</Text></View>
              <Ionicons name="star" size={17} color={main ? p.yellow : p.faint} />
            </Pressable>
          </ScrollView>
          <PrimaryButton title={initial ? 'Сохранить изменения' : 'Добавить задачу'} icon="checkmark" p={p} onPress={handleSave} />
        </View>
      </KeyboardAvoidingView>
    </View>
  </Modal>;
}

export function BlockEditor({ visible, initial, p, onClose, onSave }: {
  visible: boolean; initial: FixedBlock | null; p: Palette; onClose: () => void; onSave: (block: FixedBlock) => void;
}) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<Category>('Учёба');
  const [start, setStart] = useState('08:30');
  const [end, setEnd] = useState('14:00');
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  useEffect(() => {
    if (!visible) return;
    setTitle(initial?.title || 'Школа'); setCategory(initial?.category || 'Учёба');
    setStart(initial?.startTime || '08:30'); setEnd(initial?.endTime || '14:00');
    setWeekdays(initial?.weekdays || [1, 2, 3, 4, 5]);
  }, [visible, initial]);
  const toggleDay = (day: number) => setWeekdays(current => current.includes(day) ? current.filter(v => v !== day) : [...current, day].sort());
  const save = () => {
    const normalize = (value: string) => {
      const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
      if (!match) return null;
      const hour = Number(match[1]);
      const minute = Number(match[2]);
      if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
      return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    };
    const normalizedStart = normalize(start);
    const normalizedEnd = normalize(end);
    if (!title.trim()) { Alert.alert('Добавь название', 'Например, школа или тренировка.'); return; }
    if (!normalizedStart || !normalizedEnd || timeToMinutes(normalizedEnd) <= timeToMinutes(normalizedStart)) { Alert.alert('Проверь время', 'Укажи время в формате ЧЧ:ММ. Окончание должно быть позже начала.'); return; }
    if (!weekdays.length) { Alert.alert('Выбери дни', 'Отметь хотя бы один день недели.'); return; }
    onSave({ id: initial?.id || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, title: title.trim(), category, startTime: normalizedStart, endTime: normalizedEnd, weekdays });
  };
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <View style={{ flex: 1, backgroundColor: p.overlay, justifyContent: 'flex-end' }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ backgroundColor: p.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 28, borderColor: p.border, borderWidth: 1 }}>
          <ModalHeader title={initial ? 'Изменить занятие' : 'Регулярное занятие'} subtitle="Школа, кружки и другие постоянные дела" onClose={onClose} p={p} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 15, paddingBottom: 12 }}>
            <Field p={p} label="НАЗВАНИЕ" value={title} onChangeText={setTitle} placeholder="Школа" />
            <View style={{ gap: 9 }}><Text style={{ color: p.muted, fontSize: 12, fontWeight: '700' }}>КАТЕГОРИЯ</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{CATEGORIES.map(item => <Chip key={item} p={p} title={item} active={category === item} color={CATEGORY_COLORS[item]} onPress={() => setCategory(item)} />)}</View></View>
            <View style={{ flexDirection: 'row', gap: 12 }}><View style={{ flex: 1 }}><Field p={p} label="НАЧАЛО" value={start} onChangeText={setStart} placeholder="08:30" /></View><View style={{ flex: 1 }}><Field p={p} label="ОКОНЧАНИЕ" value={end} onChangeText={setEnd} placeholder="14:00" /></View></View>
            <View style={{ gap: 9 }}><Text style={{ color: p.muted, fontSize: 12, fontWeight: '700' }}>ПОВТОРЯЕТСЯ</Text><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>{WEEKDAYS.map((day, index) => <Pressable key={day} onPress={() => toggleDay(index)} style={{ width: 39, height: 39, borderRadius: 13, backgroundColor: weekdays.includes(index) ? p.accent : p.surface2, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: weekdays.includes(index) ? '#fff' : p.muted, fontWeight: '800', fontSize: 11 }}>{day}</Text></Pressable>)}</View></View>
          </ScrollView>
          <PrimaryButton title="Сохранить расписание" icon="checkmark" p={p} onPress={save} />
        </View>
      </KeyboardAvoidingView>
    </View>
  </Modal>;
}
