import { describe, expect, it, vi } from 'vitest';

import { Colors } from '@/constants/theme';

import { useTheme } from './use-theme';

const scheme = vi.hoisted(() => ({ value: null as string | null }));

vi.mock('react-native', () => ({ Platform: { select: (o: Record<string, unknown>) => o.default } }));
vi.mock('@/global.css', () => ({}));
vi.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => scheme.value }));

describe('useTheme', () => {
  it.each([
    ['dark', Colors.dark],
    ['light', Colors.light],
    ['unspecified', Colors.light],
    [null, Colors.light],
  ])('picks a theme for %s', (value, expected) => {
    scheme.value = value;
    expect(useTheme()).toBe(expected);
  });
});
