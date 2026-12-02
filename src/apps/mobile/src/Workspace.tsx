import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { BackHandler, Platform, Pressable, Text as NativeText, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { screens } from './registry';
import type { Session } from './SignIn';
import { Button, Icon, IconButton, labeller, List, Notice, Page, Row, Sheet, space, Text, type, useLanguage, useTheme, WIDE, type IconName } from './ui';
import { LanguageSwitch, ParkingMark, ROLES } from './Welcome';

const MORE = 'more';
const TABS_THAT_FIT = 5;

/** The filled form of an outline icon, for the tab that is on. */
function filled(icon: IconName): IconName {
  if (icon === 'parking') return 'parking-filled';
  const solid = icon.replace(/-outline$/, '');
  return solid in Ionicons.glyphMap ? (solid as IconName) : icon;
}

/**
 * A signed-in person's workspace: their role's screens from the registry as tabs at the bottom of a phone, or as a
 * sidebar in a wide browser. A screen stays mounted once opened, so a half-typed form and a write waiting for its
 * answer (the same request id on retry, Rule H) survive a switch to another tab.
 */
export function Workspace({ session, onSignOut, onToggleLanguage }: { session: Session; onSignOut: () => void; onToggleLanguage: () => void }) {
  const language = useLanguage();
  const label = labeller(language);
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= WIDE;
  const available = screens.filter(screen => screen.role === session.mode);
  const first = available[0]?.key ?? MORE;
  const [current, setCurrent] = useState(first);
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set([first]));
  const [leaving, setLeaving] = useState(false);
  const overflow = !wide && available.length > TABS_THAT_FIT;
  const tabs = overflow ? available.slice(0, TABS_THAT_FIT - 1) : available;
  const extra = overflow ? available.slice(TABS_THAT_FIT - 1) : [];
  const role = ROLES.find(each => each.mode === session.mode);

  function open(key: string) {
    setCurrent(key);
    setVisited(previous => (previous.has(key) ? previous : new Set([...previous, key])));
  }

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (current === first) return false;
      setCurrent(first);
      return true;
    });
    return () => subscription.remove();
  }, [current, first]);

  const shown = available.find(screen => screen.key === current);
  const title = shown ? shown.title[language] : label('More', 'المزيد');
  const onMore = current === MORE || extra.some(screen => screen.key === current);

  const pages = (
    <View style={{ flex: 1 }}>
      {session.preview && (
        <View style={{ padding: space.md, paddingBottom: 0, backgroundColor: theme.page }}>
          <Notice notice={{ tone: 'info', text: label('Preview without a server: lists are empty and actions are unavailable.', 'معاينة بدون خادم: القوائم فارغة والإجراءات غير متاحة.') }} />
        </View>
      )}
      {available.filter(screen => visited.has(screen.key)).map(screen => (
        <View key={screen.key} style={{ flex: 1, display: screen.key === current ? 'flex' : 'none' }}>
          <screen.component language={language} token={session.token} focused={screen.key === current} />
        </View>
      ))}
      {current === MORE && (
        <Page>
          <List>
            {extra.map(screen => <Row key={screen.key} leading={<Icon name={screen.icon} color={theme.inkMuted} />} title={screen.title[language]} onPress={() => open(screen.key)} />)}
          </List>
        </Page>
      )}
    </View>
  );

  const signOut = (
    <Sheet visible={leaving} title={label('Sign out?', 'تسجيل الخروج؟')} onClose={() => setLeaving(false)}>
      <Text tone="muted">{label('You will need a new code by text message to sign in again.', 'ستحتاج إلى رمز جديد برسالة نصية لتسجيل الدخول مرة أخرى.')}</Text>
      <Button kind="danger" icon="log-out-outline" label={label('Sign out', 'تسجيل الخروج')} onPress={onSignOut} />
      <Button kind="secondary" label={label('Stay signed in', 'ابقَ مسجلًا')} onPress={() => setLeaving(false)} />
    </Sheet>
  );

  if (wide) {
    return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: theme.page }}>
        <View style={{ width: 264, backgroundColor: theme.surface, borderEndWidth: 1, borderColor: theme.line, paddingTop: insets.top + space.lg, paddingBottom: space.lg, paddingHorizontal: space.md, gap: space.lg }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm }}>
            <ParkingMark size={36} />
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">5osh Hatgebak</Text>
              {role && <Text variant="caption" tone="muted">{label(...role.title)}</Text>}
            </View>
          </View>
          <View style={{ gap: 2, flex: 1 }}>
            {available.map(screen => {
              const on = screen.key === current;
              return (
                <Pressable key={screen.key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => open(screen.key)}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, paddingHorizontal: space.md, borderRadius: 10, backgroundColor: on ? theme.accentSoft : pressed ? theme.sunken : 'transparent' })}>
                  <Icon name={on ? filled(screen.icon) : screen.icon} size={20} color={on ? theme.accentInk : theme.inkMuted} />
                  <Text variant="label" style={{ color: on ? theme.accentInk : theme.ink, flex: 1 }}>{screen.title[language]}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={{ gap: space.sm, paddingHorizontal: space.sm, alignItems: 'flex-start' }}>
            <LanguageSwitch onToggle={onToggleLanguage} />
            <Button kind="quiet" compact icon="log-out-outline" label={label('Sign out', 'تسجيل الخروج')} onPress={() => setLeaving(true)} />
          </View>
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ paddingHorizontal: space.lg, paddingTop: insets.top + space.xl, paddingBottom: space.sm, maxWidth: 760, width: '100%', alignSelf: 'center' }}>
            <Text variant="title" accessibilityRole="header">{title}</Text>
          </View>
          {pages}
        </View>
        {signOut}
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.page }}>
      <View style={{ paddingTop: insets.top + space.sm, paddingBottom: space.sm, paddingHorizontal: space.lg, flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: theme.surface, borderBottomWidth: 1, borderColor: theme.line }}>
        <Text variant="title" accessibilityRole="header" numberOfLines={1} style={{ flex: 1 }}>{title}</Text>
        <LanguageSwitch onToggle={onToggleLanguage} />
        <IconButton icon="log-out-outline" label={label('Sign out', 'تسجيل الخروج')} onPress={() => setLeaving(true)} />
      </View>
      {pages}
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: theme.surface, borderTopWidth: 1, borderColor: theme.line, paddingBottom: Math.max(insets.bottom, space.sm), paddingTop: space.xs }}>
        {[...tabs.map(screen => ({ key: screen.key, icon: screen.icon, name: (screen.tab ?? screen.title)[language], on: screen.key === current })),
          ...(overflow ? [{ key: MORE, icon: 'ellipsis-horizontal' as IconName, name: label('More', 'المزيد'), on: onMore }] : [])].map(tab => (
          <Pressable key={tab.key} accessibilityRole="tab" accessibilityLabel={tab.name} accessibilityState={{ selected: tab.on }} onPress={() => open(tab.key)}
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 52, gap: 2 }}>
            <View style={{ paddingHorizontal: space.lg, paddingVertical: 3, borderRadius: 999, backgroundColor: tab.on ? theme.accentSoft : 'transparent' }}>
              <Icon name={tab.on ? filled(tab.icon) : tab.icon} size={22} color={tab.on ? theme.accentInk : theme.inkMuted} />
            </View>
            <NativeText numberOfLines={1} style={[type.caption, { fontSize: 12, lineHeight: 16, color: tab.on ? theme.accentInk : theme.inkMuted }]}>{tab.name}</NativeText>
          </Pressable>
        ))}
      </View>
      {signOut}
    </View>
  );
}
