import { Text as NativeText, View } from 'react-native';
import { fonts, radius, useTheme } from './theme';

const EASTERN_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const ARABIC_LETTER = /[\u0600-\u06FF]/;

/**
 * A plate drawn the way it hangs on the car: the light-blue band with مصر and EGYPT, the letters on the right (spaced,
 * so Arabic letters do not join into a word), the digits on the left. It only draws what the server holds ("بجد123");
 * an Arabic plate shows its digits in the Eastern form printed on the metal. A value that is not a plate
 * ("unavailable") is shown as plain text.
 */
export function Plate({ plate, size = 'small' }: { plate: string; size?: 'small' | 'large' }) {
  const theme = useTheme();
  const compact = plate.replace(/\s+/g, '');
  const letters = compact.replace(/[0-9٠-٩]/g, '');
  const digits = compact.replace(/[^0-9٠-٩]/g, '');
  const arabic = ARABIC_LETTER.test(letters);
  const large = size === 'large';
  const scale = large ? 1.9 : 1;
  if (letters === '' || digits === '' || compact.length > 10) {
    return <NativeText style={{ fontFamily: fonts.semibold, fontSize: 16 * (large ? 1.4 : 1), color: theme.ink }}>{plate}</NativeText>;
  }
  const shownDigits = arabic ? digits.replace(/[0-9]/g, digit => EASTERN_DIGITS[Number(digit)] ?? digit) : digits;
  const body = { fontFamily: fonts.bold, fontSize: 19 * scale, lineHeight: 26 * scale, color: theme.plateInk, textAlign: 'center' as const };
  return (
    <View
      accessible
      accessibilityLabel={plate}
      style={{ direction: 'ltr', width: 132 * scale, borderRadius: radius.plate * (large ? 1.4 : 1), borderWidth: large ? 3 : 2, borderColor: theme.plateInk, backgroundColor: theme.plateFace, overflow: 'hidden' }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: theme.plateBand, paddingHorizontal: 6 * scale, height: 15 * scale, borderBottomWidth: large ? 2 : 1, borderColor: theme.plateInk }}>
        <NativeText style={{ fontFamily: fonts.bold, fontSize: 8.5 * scale, letterSpacing: 1, color: theme.plateInk }}>EGYPT</NativeText>
        <NativeText style={{ fontFamily: fonts.bold, fontSize: 9.5 * scale, lineHeight: 13 * scale, color: theme.plateInk }}>مصر</NativeText>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 2 * scale }}>
        <NativeText numberOfLines={1} adjustsFontSizeToFit style={[body, { flex: 1, letterSpacing: 2 * scale }]}>{shownDigits}</NativeText>
        <View style={{ width: large ? 2 : 1, alignSelf: 'stretch', backgroundColor: theme.plateInk, marginVertical: 3 * scale }} />
        <NativeText numberOfLines={1} adjustsFontSizeToFit style={[body, { flex: 1 }]}>{letters.split('').join(' ')}</NativeText>
      </View>
    </View>
  );
}
