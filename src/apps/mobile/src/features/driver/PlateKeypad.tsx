import { Pressable, Text as NativeText, View } from 'react-native';
import { fonts, Icon, labeller, radius, space, Text, useLanguage, useTheme } from '../../ui';

/** The seventeen letters Egyptian plates use, and the Eastern Arabic digits, as printed on the plate. */
const PLATE_LETTERS = ['أ', 'ب', 'ج', 'د', 'ر', 'س', 'ص', 'ط', 'ع', 'ف', 'ق', 'ل', 'م', 'ن', 'هـ', 'و', 'ي'] as const;
const PLATE_DIGITS = ['١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩', '٠'] as const;
/** The keypad's "هـ" is the letter ه; the tail is only how the plate prints it. */
const KEY_TEXT: Readonly<Record<string, string>> = { 'هـ': 'ه' };

/**
 * A keypad for an Egyptian plate: the letters a plate can carry and the Eastern Arabic digits, so a driver types the
 * plate as it is printed, without hunting for the letters on a phone keyboard. The server canonicalises the text
 * (digits to Western, every alef bare), so the plate entered as "ب ج د ١٢٣" is kept as "بجد123".
 */
export function PlateKeypad({ disabled, onKey, onBackspace }: { disabled: boolean; onKey: (text: string) => void; onBackspace: () => void }) {
  const theme = useTheme();
  const label = labeller(useLanguage());
  const key = (text: string) => (
    <Pressable key={text} accessibilityRole="button" accessibilityLabel={text} disabled={disabled} onPress={() => onKey(KEY_TEXT[text] ?? text)}
      style={({ pressed }) => ({ width: 46, height: 46, borderRadius: radius.control, borderWidth: 1, borderColor: theme.line, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? theme.accentSoft : theme.surface, opacity: disabled ? 0.5 : 1 })}>
      <NativeText style={{ fontFamily: fonts.semibold, fontSize: 20, color: theme.ink }}>{text}</NativeText>
    </Pressable>
  );
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="caption" tone="muted">{label('Egyptian plate: letters, then digits', 'لوحة مصرية: الحروف ثم الأرقام')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, direction: 'rtl' }}>{PLATE_LETTERS.map(key)}</View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, direction: 'rtl' }}>
        {PLATE_DIGITS.map(key)}
        <Pressable accessibilityRole="button" accessibilityLabel={label('Backspace', 'حذف')} disabled={disabled} onPress={onBackspace}
          style={({ pressed }) => ({ minWidth: 98, height: 46, borderRadius: radius.control, borderWidth: 1, borderColor: theme.line, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? theme.sunken : theme.surface, opacity: disabled ? 0.5 : 1 })}>
          <Icon name="backspace-outline" />
        </Pressable>
      </View>
    </View>
  );
}
