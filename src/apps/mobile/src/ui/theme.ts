import { useColorScheme, type TextStyle } from 'react-native';

/**
 * The "street plate" look (ADR-33): green-tinted greys, one accent in the app's deep green, and the Egyptian number
 * plate as the one memorable element (its light-blue band is the real plate's, not the app's accent). Status colours
 * carry meaning only (free, few, full; paid, refused) and are never decoration. Every screen takes its colours from
 * here, so light and dark stay in step.
 */
const light = {
  page: '#EDF2EF',
  surface: '#FBFCFB',
  sunken: '#E2E9E5',
  line: '#D3DCD7',
  lineStrong: '#96A59D',
  ink: '#16231D',
  inkMuted: '#4A5A52',
  inkFaint: '#5A6A62',
  accent: '#18523F',
  accentPressed: '#123F30',
  onAccent: '#F5FAF7',
  accentSoft: '#DCEBE3',
  accentInk: '#123F30',
  success: '#2E7A3C',
  successSoft: '#DFF0E1',
  warning: '#8A5A00',
  warningSoft: '#F6EAD2',
  danger: '#B3261E',
  dangerSoft: '#F8DEDB',
  backdrop: 'rgba(22, 35, 29, 0.45)',
  plateFace: '#FCFCFA',
  plateBand: '#8CC3E8',
  plateInk: '#1C2226',
} as const;

const dark: Palette = {
  page: '#111714',
  surface: '#18201C',
  sunken: '#212A25',
  line: '#2A3530',
  lineStrong: '#52625A',
  ink: '#E6EDE9',
  inkMuted: '#A7B5AE',
  inkFaint: '#88968F',
  accent: '#6FC69B',
  accentPressed: '#8AD3AE',
  onAccent: '#0C2118',
  accentSoft: '#183A2B',
  accentInk: '#A8E0C3',
  success: '#9BD67A',
  successSoft: '#22331A',
  warning: '#E3AA48',
  warningSoft: '#33280F',
  danger: '#F2877E',
  dangerSoft: '#3A1A18',
  backdrop: 'rgba(0, 0, 0, 0.6)',
  plateFace: '#F2F3F1',
  plateBand: '#7FB6DB',
  plateInk: '#1C2226',
};

export type Palette = { readonly [Key in keyof typeof light]: string };

export function useTheme(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

/** One typeface for both scripts: IBM Plex Sans Arabic carries Arabic and Latin with matching weight and height. */
export const fonts = {
  regular: 'IBMPlexSansArabic_400Regular',
  medium: 'IBMPlexSansArabic_500Medium',
  semibold: 'IBMPlexSansArabic_600SemiBold',
  bold: 'IBMPlexSansArabic_700Bold',
} as const;

export const type = {
  display: { fontFamily: fonts.bold, fontSize: 34, lineHeight: 44 },
  title: { fontFamily: fonts.semibold, fontSize: 24, lineHeight: 32 },
  heading: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 26 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 24 },
  bodyStrong: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 24 },
  label: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
  caption: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
} satisfies Record<string, TextStyle>;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** Controls are 12, panels and sheets 16, chips are pills; the plate keeps the 6 of the metal plate it draws. */
export const radius = { control: 12, panel: 16, plate: 6, pill: 999 } as const;

/** The width from which the committee's browser layout shows a sidebar instead of the bottom tabs. */
export const WIDE = 900;
