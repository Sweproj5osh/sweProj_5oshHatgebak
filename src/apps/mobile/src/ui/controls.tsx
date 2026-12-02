import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text as NativeText, TextInput, View, type KeyboardTypeOptions, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { useLanguage } from './language';
import { fonts, radius, space, type, useTheme, type Palette } from './theme';

/** Ionicons, plus the parking sign the icon set lacks, drawn here as the app's own mark. */
export type IconName = ComponentProps<typeof Ionicons>['name'] | 'parking' | 'parking-filled';
type Tone = 'default' | 'muted' | 'faint' | 'accent' | 'success' | 'warning' | 'danger' | 'onAccent';

const toneColor = (theme: Palette, tone: Tone) =>
  ({ default: theme.ink, muted: theme.inkMuted, faint: theme.inkFaint, accent: theme.accent, success: theme.success, warning: theme.warning, danger: theme.danger, onAccent: theme.onAccent })[tone];

/**
 * All text in the app. The layout direction flips with the language, but iOS aligns "natural" text by the system
 * language, so the side is set here explicitly. The reading order inside a string is left to the text itself, so an
 * English street name keeps its full stop at its end on an Arabic screen.
 */
export function Text({ variant = 'body', tone = 'default', style, children, ...rest }: ComponentProps<typeof NativeText> & { variant?: keyof typeof type; tone?: Tone }) {
  const theme = useTheme();
  const arabic = useLanguage() === 'ar';
  return (
    <NativeText {...rest} style={[type[variant], { color: toneColor(theme, tone), textAlign: arabic ? 'right' : 'left' }, style]}>
      {children}
    </NativeText>
  );
}

export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color?: string | undefined }) {
  const theme = useTheme();
  const tint = color ?? theme.ink;
  if (name !== 'parking' && name !== 'parking-filled') return <Ionicons name={name} size={size} color={tint} />;
  const solid = name === 'parking-filled';
  return (
    <View aria-hidden style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size * 0.84, height: size * 0.84, borderRadius: size * 0.22, borderWidth: solid ? 0 : Math.max(1.5, size * 0.08), borderColor: tint, backgroundColor: solid ? tint : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        <NativeText style={{ fontFamily: fonts.bold, fontSize: size * 0.54, lineHeight: size * 0.7, color: solid ? theme.surface : tint }}>P</NativeText>
      </View>
    </View>
  );
}

/** A chevron that points the way the reading goes. */
export function Forward({ color }: { color?: string }) {
  const arabic = useLanguage() === 'ar';
  const theme = useTheme();
  return <Icon name={arabic ? 'chevron-back' : 'chevron-forward'} color={color ?? theme.inkFaint} />;
}

type ButtonKind = 'primary' | 'secondary' | 'quiet' | 'danger';

export function Button({ label, onPress, kind = 'primary', icon, disabled = false, busy = false, compact = false, style }: {
  label: string; onPress: () => void; kind?: ButtonKind; icon?: IconName | undefined; disabled?: boolean; busy?: boolean; compact?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const look = {
    primary: { background: theme.accent, pressed: theme.accentPressed, border: theme.accent, text: theme.onAccent },
    secondary: { background: theme.surface, pressed: theme.sunken, border: theme.lineStrong, text: theme.ink },
    quiet: { background: 'transparent', pressed: theme.accentSoft, border: 'transparent', text: theme.accent },
    danger: { background: theme.danger, pressed: theme.danger, border: theme.danger, text: theme.surface },
  }[kind];
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: compact ? 40 : 52,
          paddingHorizontal: compact ? space.md : space.lg,
          borderRadius: radius.control,
          borderWidth: 1,
          borderColor: look.border,
          backgroundColor: pressed ? look.pressed : look.background,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space.sm,
          opacity: disabled ? 0.45 : 1,
          transform: [{ scale: pressed ? 0.98 : 1 }],
        },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={look.text} /> : icon && <Icon name={icon} size={compact ? 18 : 20} color={look.text} />}
      <NativeText numberOfLines={1} style={[compact ? type.label : type.bodyStrong, { color: look.text }]}>{label}</NativeText>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, tone = 'default' }: { icon: IconName; label: string; onPress: () => void; tone?: 'default' | 'accent' }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? theme.sunken : 'transparent' })}
    >
      <Icon name={icon} color={tone === 'accent' ? theme.accent : theme.ink} />
    </Pressable>
  );
}

/** A labelled input: the label above, the hint or the error below, never a placeholder standing in for the label. */
export function Field({ label, value, onChangeText, hint, error, editable = true, keyboardType, multiline = false, secure = false, autoCapitalize = 'none', large = false, trailing }: {
  label: string; value: string; onChangeText: (text: string) => void; hint?: string | undefined; error?: string | undefined; editable?: boolean; keyboardType?: KeyboardTypeOptions;
  multiline?: boolean; secure?: boolean; autoCapitalize?: 'none' | 'sentences' | 'characters'; large?: boolean; trailing?: ReactNode;
}) {
  const theme = useTheme();
  const arabic = useLanguage() === 'ar';
  const [focused, setFocused] = useState(false);
  const input: TextStyle = {
    flex: 1,
    fontFamily: large ? fonts.semibold : fonts.regular,
    fontSize: large ? 24 : 17,
    letterSpacing: large ? 4 : 0,
    color: theme.ink,
    paddingVertical: multiline ? space.md : 0,
    minHeight: multiline ? 104 : large ? 60 : 50,
    textAlign: arabic ? 'right' : 'left',
    textAlignVertical: multiline ? 'top' : 'center',
    outlineWidth: 0,
  };
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="label" tone="muted">{label}</Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: multiline ? 'flex-start' : 'center',
          borderRadius: radius.control,
          borderWidth: focused || error ? 2 : 1,
          borderColor: error ? theme.danger : focused ? theme.accent : theme.lineStrong,
          backgroundColor: editable ? theme.surface : theme.sunken,
          paddingHorizontal: focused || error ? space.md - 1 : space.md,
        }}
      >
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={hint}
          style={input}
          value={value}
          onChangeText={onChangeText}
          editable={editable}
          keyboardType={keyboardType}
          multiline={multiline}
          secureTextEntry={secure}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          placeholderTextColor={theme.inkFaint}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        {trailing}
      </View>
      {error ? <Text variant="caption" tone="danger">{error}</Text> : hint ? <Text variant="caption" tone="faint">{hint}</Text> : null}
    </View>
  );
}

/** A row of choices where one is on: the states of a list, the kind of an event. */
export function Choices<Value extends string>({ options, value, onChange, disabled = false }: {
  options: readonly { value: Value; label: string; icon?: IconName | undefined }[]; value: Value | undefined; onChange: (value: Value) => void; disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {options.map(option => {
        const on = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected: on, disabled }}
            disabled={disabled}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => ({
              minHeight: 40,
              paddingHorizontal: space.lg,
              borderRadius: radius.pill,
              borderWidth: 1,
              borderColor: on ? theme.accent : theme.line,
              backgroundColor: on ? theme.accentSoft : pressed ? theme.sunken : theme.surface,
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.xs,
              opacity: disabled ? 0.5 : 1,
            })}
          >
            {option.icon && <Icon name={option.icon} size={18} color={on ? theme.accentInk : theme.inkMuted} />}
            <NativeText style={[type.label, { color: on ? theme.accentInk : theme.inkMuted }]}>{option.label}</NativeText>
          </Pressable>
        );
      })}
    </View>
  );
}

export type PillTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

/** A short state word the server answered: free, full, paid, rejected. */
export function Pill({ label, tone = 'neutral', icon }: { label: string; tone?: PillTone; icon?: IconName | undefined }) {
  const theme = useTheme();
  const look = {
    neutral: [theme.sunken, theme.inkMuted],
    accent: [theme.accentSoft, theme.accentInk],
    success: [theme.successSoft, theme.success],
    warning: [theme.warningSoft, theme.warning],
    danger: [theme.dangerSoft, theme.danger],
  }[tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, paddingHorizontal: space.sm + 2, minHeight: 26, borderRadius: radius.pill, backgroundColor: look[0] }}>
      {icon && <Icon name={icon} size={14} color={look[1]} />}
      <NativeText style={[type.label, { fontSize: 13, color: look[1] }]}>{label}</NativeText>
    </View>
  );
}
