import { ThemeMode } from './types';

export const palettes = {
  dark: {
    background: '#111827', surface: '#1C2435', surface2: '#242E43', surface3: '#2D3850',
    text: '#F9FAFB', muted: '#9CA3B8', faint: '#6B7280', border: 'rgba(255,255,255,0.08)',
    accent: '#8B7CFF', blue: '#60A5FA', green: '#4ADE80', yellow: '#FBBF24', red: '#FB7185',
    input: '#171F30', tab: '#151E2E', overlay: 'rgba(2,6,23,0.72)',
  },
  light: {
    background: '#F5F6FC', surface: '#FFFFFF', surface2: '#EEF0FA', surface3: '#E4E7F4',
    text: '#171B2A', muted: '#6B7186', faint: '#9298AA', border: 'rgba(28,36,53,0.10)',
    accent: '#6D5CE7', blue: '#3478D4', green: '#179B5A', yellow: '#BD8500', red: '#D94C68',
    input: '#F0F1F8', tab: '#FFFFFF', overlay: 'rgba(15,23,42,0.48)',
  },
};
export type Palette = typeof palettes.dark;
export const getPalette = (mode: ThemeMode): Palette => palettes[mode];
