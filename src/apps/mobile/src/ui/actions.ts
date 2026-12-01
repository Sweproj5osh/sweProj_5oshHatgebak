import { useRef, useState } from 'react';
import type { NoticeMessage } from './layout';

/**
 * One action at a time with a busy state, and the outcome as a notice: the text an action returns on success, or the
 * client's words for a failure (the server's refusal as it is, or the lost connection). No rule lives here (Rule A).
 */
export function useRun(describeFailure: (error: unknown) => string) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<NoticeMessage>();
  const working = useRef(false);

  async function run(action: () => Promise<string | void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNotice(undefined);
    try {
      const done = await action();
      if (typeof done === 'string') setNotice({ tone: 'success', text: done });
    } catch (error) {
      setNotice({ tone: 'error', text: describeFailure(error) });
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  return { busy, notice, setNotice, run };
}
