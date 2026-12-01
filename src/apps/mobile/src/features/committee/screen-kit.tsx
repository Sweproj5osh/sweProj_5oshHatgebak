import { committeeError } from '@5osh-hatgebak/shared-client/committee/committee-client';
import { useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { styles } from '../../controls';
import type { Language } from '../../registry';

/**
 * What the three committee screens share: one action at a time with a busy state, the server's word on a failure, and
 * a labelled text field. No rule lives here (Rule A): a refusal is shown as the server said it.
 */
export function useActions() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const working = useRef(false);

  async function run(action: () => Promise<string | void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNotice('');
    try {
      const done = await action();
      if (typeof done === 'string') setNotice(done);
    } catch (error) {
      setNotice(committeeError(error));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  return { busy, notice, setNotice, run };
}

export function Field({ name, value, onChange, editable }: { name: string; value: string; onChange: (text: string) => void; editable: boolean }) {
  return (
    <View>
      <Text>{name}</Text>
      <TextInput accessibilityLabel={name} style={styles.input} autoCorrect={false} value={value} onChangeText={onChange} editable={editable} />
    </View>
  );
}

export function Notice({ text }: { text: string }) {
  return text === '' ? null : <Text accessibilityLiveRegion="polite">{text}</Text>;
}

export function Section({ title }: { title: string }) {
  return <Text style={{ fontSize: 20, fontWeight: '600', color: '#172f27', marginTop: 8 }}>{title}</Text>;
}

/** The label in the screen's language. */
export function labeller(language: Language) {
  return (english: string, arabic: string) => (language === 'ar' ? arabic : english);
}

/** A whole number typed on the screen, or undefined; the server decides whether it is acceptable. */
export function wholeNumber(text: string): number | undefined {
  const trimmed = text.trim();
  return /^-?\d+$/.test(trimmed) ? Number(trimmed) : undefined;
}
