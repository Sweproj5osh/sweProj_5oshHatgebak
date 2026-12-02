import { Children, Fragment, isValidElement, useRef, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';
import { Button, Forward, Icon, Text, type IconName } from './controls';
import { failureText, useLanguage } from './language';
import { radius, space, useTheme } from './theme';

/**
 * One page of a workspace: scrolls, keeps taps while the keyboard is up, and pulls to re-read when it can.
 * The pull-to-refresh control is always mounted, whether or not the screen has something to refresh
 * yet: a control that appears when a field is first filled would re-mount the scroll view and drop the keyboard after
 * the first character typed.
 */
export function Page({ children, onRefresh, refreshing = false }: { children: ReactNode; onRefresh?: (() => void) | undefined; refreshing?: boolean }) {
  const theme = useTheme();
  const latestRefresh = useRef(onRefresh);
  latestRefresh.current = onRefresh;
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={{ flex: 1, backgroundColor: theme.page }}
        contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl * 2, gap: space.xl, width: '100%', maxWidth: 760, alignSelf: 'center' }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} enabled={onRefresh !== undefined} onRefresh={() => latestRefresh.current?.()} tintColor={theme.accent} colors={[theme.accent]} />}
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** A titled group on a page. The title says what the group is; nothing decorates it. */
export function Section({ title, hint, action, children }: { title?: string | undefined; hint?: string | undefined; action?: ReactNode; children?: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      {(title || action) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
          {title && <Text variant="heading" accessibilityRole="header" style={{ flexShrink: 1 }}>{title}</Text>}
          {action}
        </View>
      )}
      {hint && <Text variant="caption" tone="faint" style={{ marginTop: title ? -space.sm : 0 }}>{hint}</Text>}
      {children}
    </View>
  );
}

export function Panel({ children, style, tone = 'plain' }: { children: ReactNode; style?: StyleProp<ViewStyle>; tone?: 'plain' | 'accent' | 'danger' | 'success' }) {
  const theme = useTheme();
  const look = {
    plain: [theme.surface, theme.line],
    accent: [theme.accentSoft, theme.accentSoft],
    danger: [theme.dangerSoft, theme.dangerSoft],
    success: [theme.successSoft, theme.successSoft],
  }[tone];
  return <View style={[{ backgroundColor: look[0], borderColor: look[1], borderWidth: 1, borderRadius: radius.panel, padding: space.lg, gap: space.md }, style]}>{children}</View>;
}

/** Rows on one surface with a hairline between them, never around each. */
export function List({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={{ backgroundColor: theme.surface, borderColor: theme.line, borderWidth: 1, borderRadius: radius.panel, overflow: 'hidden' }}>
      {rows.map((row, index) => (
        <Fragment key={row.key ?? index}>
          {index > 0 && <View style={{ height: 1, backgroundColor: theme.line, marginHorizontal: space.lg }} />}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

export function Row({ title, subtitle, leading, trailing, onPress, selected = false, disabled = false, children }: {
  title: ReactNode; subtitle?: ReactNode; leading?: ReactNode; trailing?: ReactNode; onPress?: () => void; selected?: boolean; disabled?: boolean; children?: ReactNode;
}) {
  const theme = useTheme();
  const body = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        {leading}
        <View style={{ flex: 1, gap: 2 }}>
          {typeof title === 'string' ? <Text variant="bodyStrong">{title}</Text> : title}
          {typeof subtitle === 'string' ? <Text variant="caption" tone="muted">{subtitle}</Text> : subtitle}
        </View>
        {trailing}
        {onPress && !trailing && <Forward />}
      </View>
      {children}
    </>
  );
  const frame = { paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 60, gap: space.md, justifyContent: 'center' } as const;
  if (!onPress) return <View style={frame}>{body}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [frame, { backgroundColor: selected ? theme.accentSoft : pressed ? theme.sunken : 'transparent' }]}
    >
      {body}
    </Pressable>
  );
}

/** A round icon on a soft ground, the leading mark of a row or an empty state. */
export function Badge({ icon, tone = 'neutral', size = 40 }: { icon: IconName; tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger'; size?: number }) {
  const theme = useTheme();
  const look = {
    neutral: [theme.sunken, theme.inkMuted],
    accent: [theme.accentSoft, theme.accentInk],
    success: [theme.successSoft, theme.success],
    warning: [theme.warningSoft, theme.warning],
    danger: [theme.dangerSoft, theme.danger],
  }[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: radius.pill, backgroundColor: look[0], alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={size * 0.55} color={look[1]} />
    </View>
  );
}

export interface NoticeMessage {
  readonly tone: 'success' | 'error' | 'info';
  readonly text: string;
}

/** What just happened, said once and read out by screen readers: the server's answer or a lost connection. */
export function Notice({ notice, onDismiss }: { notice: NoticeMessage | undefined; onDismiss?: () => void }) {
  const theme = useTheme();
  const language = useLanguage();
  if (!notice) return null;
  const look = {
    success: { background: theme.successSoft, color: theme.success, icon: 'checkmark-circle-outline' as const },
    error: { background: theme.dangerSoft, color: theme.danger, icon: 'alert-circle-outline' as const },
    info: { background: theme.accentSoft, color: theme.accentInk, icon: 'information-circle-outline' as const },
  }[notice.tone];
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, padding: space.md, borderRadius: radius.control, backgroundColor: look.background }}>
      <Icon name={look.icon} size={20} color={look.color} />
      <Text variant="bodyStrong" style={{ flex: 1, color: look.color }}>{failureText(notice.text, language)}</Text>
      {onDismiss && (
        <Pressable accessibilityRole="button" accessibilityLabel={language === 'ar' ? 'إخفاء' : 'Dismiss'} hitSlop={10} onPress={onDismiss}>
          <Icon name="close" size={20} color={look.color} />
        </Pressable>
      )}
    </View>
  );
}

/** An empty list is a place to start: what is missing and what to do about it. */
export function Empty({ icon, title, body, action }: { icon: IconName; title: string; body?: string | undefined; action?: { label: string; onPress: () => void; icon?: IconName | undefined } | undefined }) {
  return (
    <Panel style={{ alignItems: 'center', paddingVertical: space.xl }}>
      <Badge icon={icon} size={52} />
      <Text variant="heading" style={{ textAlign: 'center' }}>{title}</Text>
      {body && <Text tone="muted" style={{ textAlign: 'center', maxWidth: 420 }}>{body}</Text>}
      {action && <Button kind="secondary" compact label={action.label} icon={action.icon} onPress={action.onPress} />}
    </Panel>
  );
}

/** Grey rows the shape of the list that is on its way. */
export function Loading({ rows = 3 }: { rows?: number }) {
  const theme = useTheme();
  const language = useLanguage();
  return (
    <View accessibilityLabel={language === 'ar' ? 'جارٍ التحميل' : 'Loading'} style={{ backgroundColor: theme.surface, borderColor: theme.line, borderWidth: 1, borderRadius: radius.panel, padding: space.lg, gap: space.lg }}>
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
          <View style={{ width: 40, height: 40, borderRadius: radius.pill, backgroundColor: theme.sunken }} />
          <View style={{ flex: 1, gap: space.sm }}>
            <View style={{ height: 14, width: '62%', borderRadius: 4, backgroundColor: theme.sunken }} />
            <View style={{ height: 12, width: '38%', borderRadius: 4, backgroundColor: theme.sunken }} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** A figure with its name above it: money due, the gap, a count. */
export function Stat({ label, value, tone = 'default', large = false }: { label: string; value: string; tone?: 'default' | 'danger' | 'success' | 'accent'; large?: boolean }) {
  return (
    <View style={{ gap: 2, minWidth: 120, flexGrow: 1, flexBasis: large ? 'auto' : 120 }}>
      <Text variant="caption" tone="muted">{label}</Text>
      <Text variant={large ? 'display' : 'heading'} tone={tone}>{value}</Text>
    </View>
  );
}

export function Divider() {
  const theme = useTheme();
  return <View style={{ height: 1, backgroundColor: theme.line }} />;
}

/** One step of a real sequence, numbered because the order matters. */
export function Step({ number, title, done = false, children }: { number: number; title: string; done?: boolean; children?: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={{ width: 28, height: 28, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? theme.success : theme.accent }}>
          {done ? <Icon name="checkmark" size={16} color={theme.surface} /> : <Text variant="label" tone="onAccent" style={{ textAlign: 'center' }}>{number}</Text>}
        </View>
        <Text variant="heading" style={{ flex: 1 }}>{title}</Text>
      </View>
      {children}
    </View>
  );
}
