import { useColorScheme, type TextStyle } from 'react-native';

/**
 * The "street plate" look (ADR-32): cool asphalt greys, one accent in traffic-sign blue, and the Egyptian number plate
 * as the one memorable element. Status colours carry meaning only (free, few, full; paid, refused) and are never
 * decoration. Every screen takes its colours from here, so light and dark stay in step.
 */
const light = {
  page: '#EEF1F3',
  surface: '#FBFCFD',
  sunken: '#E3E8EB',
  line: '#D5DCE1',
  lineStrong: '#9AA6AE',
  ink: '#1C2226',
  inkMuted: '#4F5B63',
  inkFaint: '#5E6A72',
  accent: '#1D4E96',
  accentPressed: '#163D77',
  onAccent: '#F7FAFF',
  accentSoft: '#DCE7F5',
  accentInk: '#163D77',
  success: '#1D7347',
  successSoft: '#DDEFE4',
  warning: '#8A5A00',
  warningSoft: '#F6EAD2',
  danger: '#B3261E',
  dangerSoft: '#F8DEDB',
  backdrop: 'rgba(28, 34, 38, 0.45)',
  plateFace: '#FCFCFA',
  plateBand: '#8CC3E8',
  plateInk: '#1C2226',
} as const;

const dark: Palette = {
  page: '#12171A',
  surface: '#1A2024',
  sunken: '#232A2F',
  line: '#2C353B',
  lineStrong: '#56636B',
  ink: '#E8EDF0',
  inkMuted: '#AAB5BC',
  inkFaint: '#8C989F',
  accent: '#7AAAE9',
  accentPressed: '#97BDEF',
  onAccent: '#0E1A2B',
  accentSoft: '#1D2F48',
  accentInk: '#B3CEF3',
  success: '#6CC795',
  successSoft: '#183225',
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
