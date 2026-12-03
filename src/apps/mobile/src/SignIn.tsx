import { randomUUID } from 'expo-crypto';
import { useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import { DriverSignInClient, HttpDriverAuthApi } from '@5osh-hatgebak/shared-client/sign-in/index';
import type { Mode } from './registry';
import { Badge, Button, Field, labeller, Notice, Panel, space, Text, useLanguage } from './ui';
import { ROLES } from './Welcome';

/**
 * The browser build is the committee's (ADR-25). For a presentation or a recording on one computer, every role may sign
 * in from the browser too, with EXPO_PUBLIC_WEB_ALL_ROLES=true at build time; the server checks every role as before.
 */
export const ALL_ROLES_ON_WEB = process.env.EXPO_PUBLIC_WEB_ALL_ROLES === 'true';

export type Session = { mode: Mode; token: string; preview?: boolean };

export function SignIn({ address, mode, onSession, onDriverPreview }: {
  address: string | undefined; mode: Mode; onSession: (session: Session) => void; onDriverPreview: (() => void) | undefined;
}) {
  const language = useLanguage();
  const label = labeller(language);
  const arabic = language === 'ar';
  const client = useMemo(() => address ? new DriverSignInClient({
    api: new HttpDriverAuthApi({ handle: fetchHandle(address) }), createRequestId: randomUUID,
  }) : undefined, [address]);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState(false);
  /** The phone step reached the server; the offline driver preview is only for a server that could not be reached. */
  const [reached, setReached] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'connection' | 'refused' | 'role' | 'unexpected' | undefined>();
  const submit = async () => {
    if (onDriverPreview && sent && !reached && code.trim() === '') {
      onDriverPreview();
      return;
    }
    if (onDriverPreview && !sent && !client) {
      setSent(true);
      return;
    }
    if (!client) {
      setError('connection');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      if (!sent) {
        const result = await client.submitPhone(phone);
        if (result.ok) setReached(true);
        if (result.ok || (onDriverPreview && result.error === 'connection lost')) setSent(true);
        else setError(result.error === 'connection lost' ? 'connection' : 'refused');
        return;
      }
      const result = await client.submitCode(code, mode === 'committee' ? password : undefined);
      if (!result.ok) {
        setError(result.error === 'connection lost' ? 'connection' : 'refused');
        return;
      }
      const { role, token } = result.value;
      const verified = role === 'member' || role === 'chair' ? 'committee' : role;
      if (!verified || (Platform.OS === 'web' && !ALL_ROLES_ON_WEB && verified !== 'committee')) setError('role');
      else onSession({ mode: verified, token });
    } catch {
      setError('unexpected');
    } finally {
      setBusy(false);
    }
  };
  const role = ROLES.find(each => each.mode === mode);
  return (
    <View style={{ gap: space.xl }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        {role && <Badge icon={role.icon} tone="accent" size={48} />}
        <View style={{ flex: 1 }}>
          <Text variant="caption" tone="muted">{role && label(...role.title)}</Text>
          <Text variant="title" accessibilityRole="header">{sent ? label('Enter the code', 'أدخل الرمز') : label('Sign in', 'تسجيل الدخول')}</Text>
        </View>
      </View>
      <Panel>
        {sent ? (
          <>
            <Text tone="muted">
              {phone.trim() === '' ? label('Type the code from the text message.', 'اكتب الرمز من الرسالة النصية.') : label(`We sent a code by text message to ${phone.trim()}.`, `أرسلنا رمزًا برسالة نصية إلى ${phone.trim()}.`)}
            </Text>
            <Field large label={label('One-time code', 'رمز التحقق')} keyboardType="number-pad" editable={!busy} value={code} onChangeText={setCode} />
            {mode === 'committee' && <Field secure label={label('Password', 'كلمة المرور')} editable={!busy} value={password} onChangeText={setPassword} />}
          </>
        ) : (
          <Field label={label('Phone number', 'رقم الهاتف')} keyboardType="phone-pad" editable={!busy} value={phone} onChangeText={setPhone}
            hint={label('We send a one-time code to this number.', 'سنرسل رمز تحقق لمرة واحدة إلى هذا الرقم.')} />
        )}
        <Notice notice={error && { tone: 'error', text: messages[error][arabic ? 'ar' : 'en'] }} />
        <Button busy={busy} icon={sent ? 'log-in-outline' : 'chatbubble-ellipses-outline'} label={sent ? label('Sign in', 'تسجيل الدخول') : label('Send code', 'إرسال الرمز')} onPress={() => void submit()} />
        {sent && <Button kind="quiet" label={label('Use another number', 'استخدم رقمًا آخر')} disabled={busy} onPress={() => { setSent(false); setReached(false); setCode(''); setError(undefined); }} />}
      </Panel>
      {onDriverPreview && sent && !reached && <Text variant="caption" tone="faint">{label('Development build: leave the code empty to preview the driver screens.', 'نسخة التطوير: اترك الرمز فارغًا لمعاينة شاشات السائق.')}</Text>}
    </View>
  );
}

const messages = {
  unexpected: { en: 'Unable to complete sign-in. Try again.', ar: 'تعذر إكمال تسجيل الدخول. حاول مرة أخرى.' },
  connection: { en: 'Connection lost. Try again.', ar: 'انقطع الاتصال. حاول مرة أخرى.' },
  refused: { en: 'Sign-in was refused. Check your details and try again.', ar: 'تعذر تسجيل الدخول. تحقق من بياناتك وحاول مرة أخرى.' },
  role: { en: 'This account cannot open this workspace.', ar: 'لا يمكن فتح هذه الشاشة بهذا الحساب.' },
};
