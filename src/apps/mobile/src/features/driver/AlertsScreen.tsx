import { useEffect, useState } from 'react';
import { driverError, type DriverNotification } from '@5osh-hatgebak/shared-client/driver/driver-client';
import type { ScreenProps } from '../../registry';
import { Badge, Empty, labeller, List, Loading, moment, Notice, Page, Row, Text, useRun } from '../../ui';
import { driverClient } from './driver-session';

/** The driver's notifications (task D10): what the server sent when a ticket closed or was paid, newest first, read on open and on demand. */
export function AlertsScreen({ token, language, focused }: ScreenProps) {
  const client = driverClient(token);
  const label = labeller(language);
  const { busy, notice, run } = useRun(driverError);
  const [messages, setMessages] = useState<readonly DriverNotification[]>();
  const refresh = () => run(async () => { if (client) setMessages(await client.notifications()); });

  useEffect(() => {
    if (focused) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again each time the screen comes into view
  }, [focused]);

  if (!client) return <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
  return (
    <Page onRefresh={() => void refresh()} refreshing={busy && messages !== undefined}>
      <Notice notice={notice} />
      {messages === undefined && busy && <Loading />}
      {messages?.length === 0 && <Empty icon="notifications-outline" title={label('No alerts yet', 'لا توجد تنبيهات بعد')} body={label('You get an alert when a ticket closes and when it is paid. Pull down to check again.', 'يصلك تنبيه عند إغلاق التذكرة وعند دفعها. اسحب لأسفل للتحقق مرة أخرى.')} />}
      {messages && messages.length > 0 && (
        <List>
          {messages.map(message => (
            <Row key={message.messageId} leading={<Badge icon="notifications-outline" tone="accent" />} title={<Text>{message.text}</Text>} subtitle={moment(message.createdAt, language)} />
          ))}
        </List>
      )}
    </Page>
  );
}
