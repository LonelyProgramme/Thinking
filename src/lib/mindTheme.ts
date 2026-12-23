import type { MindTheme } from '../types'

export interface MindPalette {
  label: string
  root: [string, string]
  first: [string, string]
  other: [string, string]
  edge: string
}

export const MIND_THEMES: Record<MindTheme, MindPalette> = {
  classic: {
    label: '经典蓝',
    root: ['#4f46e5', '#ffffff'],
    first: ['#e0e7ff', '#3730a3'],
    other: ['#f8fafc', '#334155'],
    edge: '#94a3b8',
  },
  fresh: {
    label: '清新绿',
    root: ['#059669', '#ffffff'],
    first: ['#d1fae5', '#065f46'],
    other: ['#f0fdf4', '#166534'],
    edge: '#6ee7b7',
  },
  warm: {
    label: '暖阳橙',
    root: ['#ea580c', '#ffffff'],
    first: ['#ffedd5', '#9a3412'],
    other: ['#fff7ed', '#7c2d12'],
    edge: '#fdba74',
  },
  mono: {
    label: '极简灰',
    root: ['#334155', '#ffffff'],
    first: ['#e2e8f0', '#1e293b'],
    other: ['#f8fafc', '#475569'],
    edge: '#94a3b8',
  },
  berry: {
    label: '莓果紫',
    root: ['#a21caf', '#ffffff'],
    first: ['#fae8ff', '#86198f'],
    other: ['#fdf4ff', '#701a75'],
    edge: '#d8b4fe',
  },
}

export const MIND_THEME_KEYS = Object.keys(MIND_THEMES) as MindTheme[]

export function paletteForLevel(theme: MindTheme, level: number): [string, string] {
  if (level <= 0) return MIND_THEMES[theme].root
  if (level === 1) return MIND_THEMES[theme].first
  return MIND_THEMES[theme].other
}
