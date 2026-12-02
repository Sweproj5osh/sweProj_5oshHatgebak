import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { staffError, type CashList } from '@5osh-hatgebak/shared-client/staff/staff-client';
import type { ScreenProps } from '../../registry';
import { Badge, Button, Empty, labeller, List, Loading, money, moment, Notice, Page, Plate, Row, Section, shortRef, Text, useRun } from '../../ui';
import { staffClient } from '../staff/staff-session';
import { useShift } from './shift';

/**
 * The cars at the attendant's site (task D5): those waiting to pay cash, each ticked in one tap, and those parked now.
 * The list shows plates, so it is a logged read (Rule F) read when the screen comes into view, not on a timer.
 */
export function CarsAndCash({ token, language, focused }: ScreenProps) {
  const client = staffClient(token);
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useRun(staffError);
  const { siteId, refreshShift } = useShift(client);
  const [list, setList] = useState<CashList>();

  async function refreshCash(site: string | undefined) {
    if (!client || site === undefined) {
      setList(undefined);
      return;
    }
    setList(await client.cashList(site));
  }
  const reload = () => run(async () => refreshCash(await refreshShift()));

  useEffect(() => {
    if (focused) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again each time the screen comes into view
  }, [focused]);

  if (!client) return <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
  if (siteId === undefined && !busy) {
    return (
      <Page onRefresh={() => void reload()}>
        <Notice notice={notice} />
        <Empty icon="time-outline" title={label('Not clocked in', 'لم يتم تسجيل الحضور')} body={label('Clock in on the Shift tab to see the cars at your site.', 'سجل الحضور من تبويب الوردية لترى السيارات في موقفك.')}
          action={{ label: label('Check again', 'تحقق مرة أخرى'), icon: 'refresh', onPress: () => void reload() }} />
      </Page>
    );
  }
  return (
    <Page onRefresh={() => void reload()}>
      <Notice notice={notice} onDismiss={() => setNotice(undefined)} />
      {list === undefined && busy && <Loading />}
      {list && (
        <>
          <Section title={label('Waiting to pay cash', 'في انتظار الدفع نقدًا')} action={<Button kind="quiet" compact icon="refresh" disabled={busy} label={label('Refresh', 'تحديث')} onPress={() => void reload()} />}>
            {list.awaitingCash.length === 0 ? (
              <Text tone="muted">{label('Nobody is waiting to pay.', 'لا أحد ينتظر الدفع.')}</Text>
            ) : (
              <List>
                {list.awaitingCash.map(({ ticket, plate }) => (
                  <Row key={ticket.ticketId} title={<Plate plate={plate} />} trailing={<Text variant="heading">{money(ticket.fee, language)}</Text>}>
                    <Button icon="cash-outline" disabled={busy} label={label('Paid in cash', 'دُفع نقدًا')} onPress={() => void run(async () => {
                      await client.tickCash(ticket.ticketId);
                      await refreshCash(siteId);
                      await refreshShift();
                      return label(`Cash recorded: ${money(ticket.fee, language)}.`, `تم تسجيل النقد: ${money(ticket.fee, language)}.`);
                    })} />
                  </Row>
                ))}
              </List>
            )}
          </Section>
          <Section title={`${label('Parked now', 'متوقفة الآن')} (${list.openTickets.length})`}>
            {list.openTickets.length === 0 ? (
              <Text tone="muted">{label('No open tickets.', 'لا توجد تذاكر مفتوحة.')}</Text>
            ) : (
              <List>
                {list.openTickets.map(ticket => (
                  <Row key={ticket.ticketId} leading={<Badge icon="parking" tone="accent" size={36} />} title={`${label('Ticket', 'تذكرة')} ${shortRef(ticket.ticketId)}`}
                    trailing={<View style={{ alignItems: 'flex-end' }}><Text variant="caption" tone="muted">{label('Since', 'منذ')}</Text><Text variant="label">{moment(ticket.openedAt, language, 'time')}</Text></View>} />
                ))}
              </List>
            )}
          </Section>
        </>
      )}
    </Page>
  );
}
