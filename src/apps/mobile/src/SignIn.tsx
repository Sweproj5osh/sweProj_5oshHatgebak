import { randomUUID } from 'expo-crypto';
import { useMemo, useState } from 'react';
import { Platform, Text, TextInput } from 'react-native';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import { DriverSignInClient, HttpDriverAuthApi } from '@5osh-hatgebak/shared-client/sign-in/index';
import type { Mode } from './registry';
import { Button, styles } from './controls';

export type Session = { mode: Mode; token: string };

export function SignIn({ address, mode, arabic, onSession, onDriverPreview }: {
  address: string | undefined; mode: Mode; arabic: boolean; onSession: (session: Session) => void; onDriverPreview: (() => void) | undefined;
}) {
  const client = useMemo(() => address ? new DriverSignInClient({
    api: new HttpDriverAuthApi({ handle: fetchHandle(address) }), createRequestId: randomUUID,
  }) : undefined, [address]);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'connection' | 'refused' | 'role' | 'unexpected' | undefined>();
  const submit = async () => {
    if (onDriverPreview && sent && code.trim() === '') {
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
      if (!verified || (Platform.OS === 'web' && verified !== 'committee')) setError('role');
      else onSession({ mode: verified, token });
    } catch {
      setError('unexpected');
    } finally {
      setBusy(false);
    }
  };
  const label = sent ? (arabic ? 'رمز التحقق' : 'One-time code') : (arabic ? 'رقم الهاتف' : 'Phone number');
  return <>
    <Text>{label}</Text>
    <TextInput accessibilityLabel={label} style={styles.input} keyboardType={sent ? 'number-pad' : 'phone-pad'}
      editable={!busy} value={sent ? code : phone} onChangeText={sent ? setCode : setPhone} />
    {sent && mode === 'committee' && <>
      <Text>{arabic ? 'كلمة المرور' : 'Password'}</Text>
      <TextInput accessibilityLabel={arabic ? 'كلمة المرور' : 'Password'} secureTextEntry style={styles.input}
        editable={!busy} value={password} onChangeText={setPassword} />
    </>}
    <Button disabled={busy} label={sent ? (arabic ? 'تسجيل الدخول' : 'Sign in') : (arabic ? 'إرسال الرمز' : 'Send code')} onPress={submit} />
    {onDriverPreview && sent && <Text>{arabic ? 'اترك الرمز فارغًا لمعاينة واجهة السائق.' : 'Leave the code empty to preview the driver screens.'}</Text>}
    {error && <Text accessibilityLiveRegion="polite">{messages[error][arabic ? 'ar' : 'en']}</Text>}
  </>;
}

const messages = {
  unexpected: { en: 'Unable to complete sign-in. Try again.', ar: 'تعذر إكمال تسجيل الدخول. حاول مرة أخرى.' },
  connection: { en: 'Connection lost. Try again.', ar: 'انقطع الاتصال. حاول مرة أخرى.' },
  refused: { en: 'Sign-in was refused. Check your details and try again.', ar: 'تعذر تسجيل الدخول. تحقق من بياناتك وحاول مرة أخرى.' },
  role: { en: 'This session cannot open this workspace.', ar: 'لا يمكن فتح هذه الشاشة بهذه الجلسة.' },
};
