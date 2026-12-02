import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { driverError, type DriverClient } from '@5osh-hatgebak/shared-client/driver/driver-client';
import type { ScreenProps } from '../../registry';
import { Badge, Button, Empty, labeller, List, Loading, money, moment, Notice, Page, Pill, Row, space, Text, useRun } from '../../ui';
import { driverClient, siteName } from './driver-session';
import { EndParking } from './EndParking';
import { TicketDetail } from './TicketDetail';
import { paymentWord } from './words';

type Tickets = Awaited<ReturnType<DriverClient['tickets']>>;

/** The driver's tickets, open ones first; one opens to its way out, or to its fee, payment, receipt and feedback. */
export function TicketsScreen({ token, language, focused }: ScreenProps) {
  const client = driverClient(token);
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useRun(driverError);
  const [tickets, setTickets] = useState<Tickets>();
  const [selectedId, setSelectedId] = useState<string>();
  const reload = async () => { if (client) setTickets(await client.tickets()); };

  useEffect(() => {
    if (focused) void run(reload);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again each time the screen comes into view
  }, [focused]);

  if (!client) return <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
  const selected = tickets?.find(ticket => ticket.ticketId === selectedId);
  const ordered = [...(tickets ?? [])].sort((a, b) => (a.state === b.state ? b.openedAt.localeCompare(a.openedAt) : a.state === 'open' ? -1 : 1));

  if (selected) {
    return (
      <Page onRefresh={() => void run(reload)}>
        <Button kind="quiet" compact icon={language === 'ar' ? 'arrow-forward' : 'arrow-back'} label={label('All tickets', 'كل التذاكر')} onPress={() => setSelectedId(undefined)} style={{ alignSelf: 'flex-start' }} />
        <View style={{ gap: space.xs }}>
          <Text variant="title">{siteName(selected.siteId, language)}</Text>
          <Text tone="muted">{label('Opened', 'فُتحت')} {moment(selected.openedAt, language)}</Text>
        </View>
        <Notice notice={notice} onDismiss={() => setNotice(undefined)} />
        {selected.state === 'open' ? (
          <EndParking client={client} ticketId={selected.ticketId} place={siteName(selected.siteId, language)} onClosed={reload} />
        ) : (
          <TicketDetail key={selected.ticketId} client={client} ticket={selected} onChanged={reload} />
        )}
      </Page>
    );
  }

  return (
    <Page onRefresh={() => void run(reload)}>
      <Notice notice={notice} onDismiss={() => setNotice(undefined)} />
      {tickets === undefined && busy && <Loading />}
      {tickets?.length === 0 && <Empty icon="ticket-outline" title={label('No tickets yet', 'لا توجد تذاكر بعد')} body={label('Your tickets appear here once you park.', 'تظهر تذاكرك هنا بعد أن تركن.')} />}
      {ordered.length > 0 && (
        <List>
          {ordered.map(ticket => {
            const payment = paymentWord(ticket.paymentStatus, language);
            return (
              <Row
                key={ticket.ticketId}
                leading={<Badge icon={ticket.state === 'open' ? 'parking' : ticket.paymentStatus === 'paid' ? 'checkmark' : 'ticket-outline'} tone={ticket.state === 'open' ? 'accent' : payment.tone === 'success' ? 'success' : 'neutral'} />}
                title={siteName(ticket.siteId, language)}
                subtitle={moment(ticket.openedAt, language)}
                trailing={
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    {ticket.state === 'open' ? <Pill tone="accent" label={label('Parked now', 'متوقفة الآن')} /> : <Pill tone={payment.tone} label={payment.text} />}
                    {ticket.state === 'closed' && <Text variant="label">{money(ticket.fee, language)}</Text>}
                  </View>
                }
                onPress={() => { setNotice(undefined); setSelectedId(ticket.ticketId); }}
              />
            );
          })}
        </List>
      )}
    </Page>
  );
}
