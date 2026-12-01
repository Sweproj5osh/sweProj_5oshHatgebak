import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Language } from '../../registry';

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
export function PlateKeypad({ language, disabled, onKey, onBackspace }: { language: Language; disabled: boolean; onKey: (text: string) => void; onBackspace: () => void }) {
  const key = (text: string) => (
    <Pressable key={text} accessibilityRole="button" disabled={disabled} style={({ pressed }) => [styles.key, (pressed || disabled) && styles.dim]} onPress={() => onKey(KEY_TEXT[text] ?? text)}>
      <Text style={styles.keyText}>{text}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 6 }}>
      <Text>{language === 'ar' ? 'لوحة مصرية: الحروف ثم الأرقام' : 'Egyptian plate: letters, then digits'}</Text>
      <View style={styles.row}>{PLATE_LETTERS.map(key)}</View>
      <View style={styles.row}>
        {PLATE_DIGITS.map(key)}
        <Pressable accessibilityRole="button" accessibilityLabel={language === 'ar' ? 'حذف' : 'Backspace'} disabled={disabled} style={({ pressed }) => [styles.key, styles.wide, (pressed || disabled) && styles.dim]} onPress={onBackspace}>
          <Text style={styles.keyText}>⌫</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  key: { minWidth: 40, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: '#788c82', alignItems: 'center' },
  wide: { minWidth: 64 },
  keyText: { fontSize: 20 },
  dim: { opacity: 0.5 },
});
