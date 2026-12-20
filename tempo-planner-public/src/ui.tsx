import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleProp, StyleSheet, Text, TextInput, TextInputProps, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Palette } from './theme';

export function Card({ children, p, style, onPress }: { children: React.ReactNode; p: Palette; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const content = <View style={[styles.card, { backgroundColor: p.surface, borderColor: p.border }, style]}>{children}</View>;
  return onPress ? <Pressable onPress={onPress} style={({ pressed }) => [pressed && { opacity: 0.88 }]}>{content}</Pressable> : content;
}

export function PrimaryButton({ title, onPress, p, icon, variant = 'primary', small = false, disabled = false, style }: {
  title: string; onPress: () => void; p: Palette; icon?: keyof typeof Ionicons.glyphMap;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; small?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const bg = variant === 'primary' ? p.accent : variant === 'danger' ? `${p.red}18` : variant === 'secondary' ? p.surface3 : 'transparent';
  const fg = variant === 'primary' ? '#FFFFFF' : variant === 'danger' ? p.red : p.text;
  return <Pressable disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.button, { backgroundColor: bg, borderColor: variant === 'ghost' ? p.border : 'transparent', borderWidth: variant === 'ghost' ? 1 : 0, opacity: disabled ? 0.45 : pressed ? 0.82 : 1, paddingVertical: small ? 9 : 13 }, style]}>
    {icon ? <Ionicons name={icon} color={fg} size={small ? 15 : 17} /> : null}
    <Text style={{ color: fg, fontSize: small ? 12 : 14, fontWeight: '700' }}>{title}</Text>
  </Pressable>;
}

export function Chip({ title, p, active = false, onPress, color, compact = false }: { title: string; p: Palette; active?: boolean; onPress?: () => void; color?: string; compact?: boolean }) {
  return <Pressable onPress={onPress} style={({ pressed }) => [styles.chip, { backgroundColor: active ? `${color || p.accent}22` : p.surface2, borderColor: active ? (color || p.accent) : p.border, opacity: pressed ? 0.8 : 1, paddingVertical: compact ? 6 : 8, paddingHorizontal: compact ? 10 : 12 }]}>
    <Text style={{ color: active ? (color || p.accent) : p.muted, fontWeight: active ? '700' : '600', fontSize: compact ? 11 : 12 }}>{title}</Text>
  </Pressable>;
}

export function SectionTitle({ title, action, onAction, p, subtitle }: { title: string; action?: string; onAction?: () => void; p: Palette; subtitle?: string }) {
  return <View style={styles.sectionTitle}>
    <View style={{ flex: 1 }}><Text style={{ color: p.text, fontSize: 16, fontWeight: '800' }}>{title}</Text>{subtitle ? <Text style={{ color: p.muted, fontSize: 12, marginTop: 3 }}>{subtitle}</Text> : null}</View>
    {action && onAction ? <Pressable onPress={onAction}><Text style={{ color: p.accent, fontSize: 12, fontWeight: '700' }}>{action}</Text></Pressable> : null}
  </View>;
}

export function Field({ p, label, value, onChangeText, placeholder, keyboardType, multiline, maxLength, ...props }: TextInputProps & {
  p: Palette; label: string; value: string; onChangeText: (value: string) => void; placeholder?: string;
}) {
  return <View style={{ gap: 7 }}>
    <Text style={{ color: p.muted, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={p.faint}
      keyboardType={keyboardType} multiline={multiline} maxLength={maxLength}
      style={[styles.input, { backgroundColor: p.input, color: p.text, borderColor: p.border, minHeight: multiline ? 82 : 46, textAlignVertical: multiline ? 'top' : 'center' }]}
      {...props} />
  </View>;
}

export function ProgressBar({ value, p, color }: { value: number; p: Palette; color?: string }) {
  return <View style={{ height: 7, borderRadius: 9, overflow: 'hidden', backgroundColor: p.surface3 }}>
    <View style={{ width: `${Math.min(100, Math.max(0, value))}%`, height: '100%', backgroundColor: color || p.accent, borderRadius: 9 }} />
  </View>;
}

export function StatTile({ label, value, detail, icon, p, tint }: { label: string; value: string; detail?: string; icon: keyof typeof Ionicons.glyphMap; p: Palette; tint?: string }) {
  return <View style={[styles.statTile, { backgroundColor: p.surface, borderColor: p.border }]}>
    <View style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: `${tint || p.accent}20`, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} color={tint || p.accent} size={16} /></View>
    <Text style={{ color: p.text, fontSize: 20, fontWeight: '800', marginTop: 12 }}>{value}</Text>
    <Text style={{ color: p.muted, fontSize: 11, marginTop: 3 }}>{label}</Text>
    {detail ? <Text style={{ color: p.faint, fontSize: 10, marginTop: 2 }}>{detail}</Text> : null}
  </View>;
}

export function EmptyState({ p, title, caption, icon = 'sparkles-outline', action, onAction }: { p: Palette; title: string; caption: string; icon?: keyof typeof Ionicons.glyphMap; action?: string; onAction?: () => void }) {
  return <View style={{ alignItems: 'center', paddingVertical: 28, paddingHorizontal: 18 }}>
    <View style={{ width: 58, height: 58, borderRadius: 20, backgroundColor: `${p.accent}18`, alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}><Ionicons name={icon} size={25} color={p.accent} /></View>
    <Text style={{ color: p.text, fontWeight: '800', fontSize: 15, textAlign: 'center' }}>{title}</Text>
    <Text style={{ color: p.muted, fontSize: 12, textAlign: 'center', lineHeight: 18, marginTop: 6, maxWidth: 260 }}>{caption}</Text>
    {action && onAction ? <View style={{ marginTop: 16 }}><PrimaryButton title={action} onPress={onAction} p={p} small /></View> : null}
  </View>;
}

export function LoadingScreen({ p }: { p: Palette }) {
  return <View style={{ flex: 1, backgroundColor: p.background, alignItems: 'center', justifyContent: 'center', gap: 14 }}><ActivityIndicator color={p.accent} size="large" /><Text style={{ color: p.muted, fontWeight: '600' }}>Настраиваем твой ритм…</Text></View>;
}

export function ModalHeader({ title, subtitle, onClose, p }: { title: string; subtitle?: string; onClose: () => void; p: Palette }) {
  return <View style={styles.modalHeader}>
    <View style={{ flex: 1 }}><Text style={{ color: p.text, fontSize: 19, fontWeight: '800' }}>{title}</Text>{subtitle ? <Text style={{ color: p.muted, fontSize: 12, marginTop: 4 }}>{subtitle}</Text> : null}</View>
    <Pressable onPress={onClose} hitSlop={10} style={{ width: 34, height: 34, borderRadius: 12, backgroundColor: p.surface2, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="close" color={p.muted} size={19} /></Pressable>
  </View>;
}

const styles = StyleSheet.create({
  card: { borderRadius: 20, borderWidth: 1, padding: 16 },
  button: { minHeight: 42, borderRadius: 14, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 15 },
  chip: { borderWidth: 1, borderRadius: 12, alignSelf: 'flex-start' },
  sectionTitle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 12 },
  input: { borderWidth: 1, borderRadius: 13, paddingHorizontal: 13, paddingVertical: 11, fontSize: 14 },
  statTile: { flex: 1, minWidth: '30%', borderRadius: 18, borderWidth: 1, padding: 12 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 18 },
});

export const sharedStyles = styles;
