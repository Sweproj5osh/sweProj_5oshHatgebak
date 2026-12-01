import type { DriverClient, DriverNotification } from '@5osh-hatgebak/shared-client/driver/driver-client';
import { driverError } from '@5osh-hatgebak/shared-client/driver/driver-client';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { Button, styles } from '../../controls';
import type { Language } from '../../registry';

/** The driver's notifications (task D10): what the server sent when a ticket closed or was paid, newest first, read on open and on demand. */
export function Notifications({ client, language }: { client: Pick<DriverClient, 'notifications'>; language: Language }) {
  const label = (english: string, arabic: string) => (language === 'ar' ? arabic : english);
  const [messages, setMessages] = useState<readonly DriverNotification[]>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setBusy(true);
    setNotice('');
    try {
      setMessages(await client.notifications());
    } catch (error) {
      setNotice(driverError(error));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [client]);

  return (
    <>
      <Text accessibilityRole="header" style={styles.heading}>{label('Alerts', 'التنبيهات')}</Text>
      <Button label={label('Refresh', 'تحديث')} disabled={busy} onPress={() => void refresh()} />
      {notice !== '' && <Text accessibilityLiveRegion="polite">{notice}</Text>}
      {messages?.length === 0 && <Text>{label('No alerts yet.', 'لا توجد تنبيهات بعد.')}</Text>}
      {messages?.map((message) => (
        <Text key={message.messageId}>{new Date(message.createdAt).toLocaleString(language)} · {message.text}</Text>
      ))}
    </>
  );
}
