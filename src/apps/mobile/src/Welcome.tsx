import { Pressable, Text as NativeText, View } from 'react-native';
import type { Mode } from './registry';
import { Badge, fonts, labeller, List, radius, Row, space, Text, useLanguage, useTheme, type IconName } from './ui';

/** The blue parking sign every Cairo driver knows, as the app's mark. */
export function ParkingMark({ size = 44 }: { size?: number }) {
  const theme = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.26, backgroundColor: theme.accent, alignItems: 'center', justifyContent: 'center' }}>
      <NativeText style={{ fontFamily: fonts.bold, fontSize: size * 0.62, lineHeight: size * 0.8, color: theme.onAccent }}>P</NativeText>
    </View>
  );
}

/** The other language's name, to switch to it. */
export function LanguageSwitch({ onToggle }: { onToggle: () => void }) {
  const theme = useTheme();
  const arabic = useLanguage() === 'ar';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={arabic ? 'التبديل إلى الإنجليزية' : 'Switch to Arabic'}
      hitSlop={6}
      onPress={onToggle}
      style={({ pressed }) => ({ minHeight: 36, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: theme.line, justifyContent: 'center', backgroundColor: pressed ? theme.sunken : theme.surface })}
    >
      <NativeText style={{ fontFamily: fonts.medium, fontSize: 14, color: theme.ink }}>{arabic ? 'English' : 'العربية'}</NativeText>
    </Pressable>
  );
}

export const ROLES: readonly { mode: Mode; icon: IconName; title: [string, string]; detail: [string, string] }[] = [
  { mode: 'driver', icon: 'car-outline', title: ['Driver', 'سائق'], detail: ['Find a space, park and pay', 'ابحث عن مكان واركن وادفع'] },
  { mode: 'attendant', icon: 'account-hard-hat-outline', title: ['Attendant', 'سايس'], detail: ['Run your shift and record cash', 'أدر ورديتك وسجّل النقد'] },
  { mode: 'inspector', icon: 'shield-account-outline', title: ['Inspector', 'مفتش'], detail: ['Check deposits, flags and plates', 'راجع الإيداعات والإشارات واللوحات'] },
  { mode: 'committee', icon: 'city-variant-outline', title: ['Committee', 'اللجنة'], detail: ['Sites, prices and approvals', 'المواقف والأسعار والموافقات'] },
];

/** The first screen asks who is signing in (ADR-18); the choice only picks the sign-in flow, the server decides the rest. */
export function Welcome({ onChoose, onToggleLanguage }: { onChoose: (mode: Mode) => void; onToggleLanguage: () => void }) {
  const label = labeller(useLanguage());
  return (
    <View style={{ gap: space.xl }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <ParkingMark />
        <Text variant="heading" style={{ flex: 1 }}>5osh Hatgebak</Text>
        <LanguageSwitch onToggle={onToggleLanguage} />
      </View>
      <View style={{ gap: space.sm, paddingVertical: space.lg }}>
        <Text variant="display">{label('Park at the official price.', 'اركن بالسعر الرسمي.')}</Text>
        <Text variant="body" tone="muted">{label('Every ticket and payment is recorded, and nobody can quietly change the record.', 'كل تذكرة ودفعة مسجلة، ولا يستطيع أحد تغيير السجل في الخفاء.')}</Text>
      </View>
      <View style={{ gap: space.md }}>
        <Text variant="heading" accessibilityRole="header">{label('Who is signing in?', 'من يسجل الدخول؟')}</Text>
        <List>
          {ROLES.map(role => (
            <Row key={role.mode} leading={<Badge icon={role.icon} tone="accent" size={44} />} title={label(...role.title)} subtitle={label(...role.detail)} onPress={() => onChoose(role.mode)} />
          ))}
        </List>
      </View>
    </View>
  );
}
