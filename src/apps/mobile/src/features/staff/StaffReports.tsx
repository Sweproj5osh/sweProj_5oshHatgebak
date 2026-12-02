import { useState } from 'react';
import { staffError, type MismatchSeen, type RoadBlockLine } from '@5osh-hatgebak/shared-client/staff/staff-client';
import type { ScreenProps } from '../../registry';
import { Badge, Button, Choices, Empty, Field, labeller, List, Notice, Page, Panel, Row, Section, Text, useRun } from '../../ui';
import { staffClient } from './staff-session';

type Kind = 'complaint' | 'inspection' | 'road-block' | 'mismatch';

/**
 * Staff reports (the team work plan, ADR-32): a complaint about a person, an inspection report for a site, a road block
 * reported, listed, confirmed, rejected or cleared, and a mismatch between the street and the server's open tickets.
 * The screens collect and display only (Rule A); who may complain about whom, and what happens to a report, is the
 * server's decision, shown as the server said it.
 */
export function StaffReports({ token, language }: ScreenProps) {
  const client = staffClient(token);
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useRun(staffError);
  const [kind, setKind] = useState<Kind>('complaint');
  const [aboutPersonId, setAboutPersonId] = useState('');
  const [complaint, setComplaint] = useState('');
  const [siteId, setSiteId] = useState('');
  const [findings, setFindings] = useState('');
  const [reportId, setReportId] = useState('');
  const [reason, setReason] = useState('');
  const [blockText, setBlockText] = useState('');
  const [zoneId, setZoneId] = useState('');
  const [blocks, setBlocks] = useState<readonly RoadBlockLine[]>();
  const [mismatchKind, setMismatchKind] = useState<MismatchSeen['kind']>('car without ticket');
  const [seen, setSeen] = useState('');
  const [mismatchNote, setMismatchNote] = useState('');
  const sent = label('Sent to the server.', 'تم الإرسال إلى الخادم.');

  if (!client) return <Page><Empty icon="lan-disconnect" title="Server address required." /></Page>;

  const listBlocks = async () => setBlocks(await client.roadBlockReports(zoneId.trim() ? { zoneId: zoneId.trim() } : { siteId: siteId.trim() }));
  const decideBlock = (decide: () => Promise<unknown>) => run(async () => {
    await decide();
    setReason('');
    await listBlocks();
    return sent;
  });

  return (
    <Page>
      <Choices disabled={busy} value={kind} onChange={next => { setKind(next); setNotice(undefined); }} options={[
        { value: 'complaint', label: label('Complaint', 'شكوى'), icon: 'account-alert-outline' },
        { value: 'inspection', label: label('Inspection report', 'تقرير تفتيش'), icon: 'clipboard-text-outline' },
        { value: 'road-block', label: label('Road block', 'إغلاق طريق'), icon: 'road-variant' },
        { value: 'mismatch', label: label('Mismatch', 'عدم تطابق'), icon: 'car-off' },
      ]} />
      <Notice notice={notice} onDismiss={() => setNotice(undefined)} />

      {kind === 'complaint' && (
        <Panel>
          <Text tone="muted">{label('About a person below you in the hierarchy; the server routes it to the person above you.', 'عن شخص أدنى منك في التسلسل؛ الخادم يوجهها إلى من هو أعلى منك.')}</Text>
          <Field label={label('Reference of the person', 'معرف الشخص')} value={aboutPersonId} onChangeText={setAboutPersonId} editable={!busy} />
          <Field multiline autoCapitalize="sentences" label={label('What happened', 'ماذا حدث')} value={complaint} onChangeText={setComplaint} editable={!busy} />
          <Button icon="send-outline" busy={busy} disabled={!aboutPersonId.trim() || !complaint.trim()} label={label('File complaint', 'قدم الشكوى')} onPress={() => void run(async () => {
            await client.fileComplaint(aboutPersonId.trim(), complaint.trim());
            setComplaint('');
            return sent;
          })} />
        </Panel>
      )}

      {kind === 'inspection' && (
        <Panel>
          <Field label={label('Site reference', 'معرف الموقف')} value={siteId} onChangeText={setSiteId} editable={!busy} />
          <Field multiline autoCapitalize="sentences" label={label('Findings', 'الملاحظات')} value={findings} onChangeText={setFindings} editable={!busy} />
          <Button icon="send-outline" busy={busy} disabled={!siteId.trim() || !findings.trim()} label={label('File inspection report', 'قدم تقرير التفتيش')} onPress={() => void run(async () => {
            await client.fileInspectionReport(siteId.trim(), findings.trim());
            setFindings('');
            return sent;
          })} />
        </Panel>
      )}

      {kind === 'road-block' && (
        <>
          <Section title={label('Report a road block', 'أبلغ عن إغلاق طريق')} hint={label('At your site (attendant) or in your zone (inspector).', 'عند موقفك (السايس) أو في منطقتك (المفتش).')}>
            <Panel>
              <Field label={label('Site reference', 'معرف الموقف')} value={siteId} onChangeText={setSiteId} editable={!busy} />
              <Field multiline autoCapitalize="sentences" label={label('What blocks the road', 'ما الذي يغلق الطريق')} value={blockText} onChangeText={setBlockText} editable={!busy} />
              <Button icon="send-outline" busy={busy} disabled={!siteId.trim() || !blockText.trim()} label={label('Report the road block', 'أبلغ عن الإغلاق')} onPress={() => void run(async () => {
                setReportId(await client.reportRoadBlock(siteId.trim(), blockText.trim()));
                setBlockText('');
                return sent;
              })} />
            </Panel>
          </Section>

          <Section title={label('Road-block reports', 'بلاغات الإغلاق')}>
            <Panel>
              <Field label={label('Zone reference (inspector, optional)', 'معرف المنطقة (للمفتش، اختياري)')} value={zoneId} onChangeText={setZoneId} editable={!busy} />
              <Button kind="secondary" icon="refresh" busy={busy} disabled={!siteId.trim() && !zoneId.trim()} label={label('Show road-block reports', 'اعرض بلاغات الإغلاق')} onPress={() => void run(listBlocks)} />
            </Panel>
            {blocks?.length === 0 && <Text tone="muted">{label('No reports here.', 'لا توجد بلاغات هنا.')}</Text>}
            {blocks !== undefined && blocks.length > 0 && (
              <List>
                {blocks.map(block => (
                  <Row key={block.reportId} disabled={busy} selected={block.reportId === reportId} leading={<Badge icon="road-variant" />}
                    title={`${block.siteId} · ${block.state}`} subtitle={block.text} onPress={() => setReportId(block.reportId)} />
                ))}
              </List>
            )}
          </Section>

          <Section title={label('Decide on a report', 'اتخذ قرارًا في بلاغ')}>
            <Panel>
              <Field label={label('Road-block report reference', 'معرف بلاغ إغلاق الطريق')} value={reportId} onChangeText={setReportId} editable={!busy} />
              <Button icon="check" busy={busy} disabled={!reportId.trim()} label={label('Confirm the block', 'أكد الإغلاق')} onPress={() => void decideBlock(() => client.confirmRoadBlock(reportId.trim()))} />
              <Field label={label('Reason (to reject or to clear)', 'السبب (للرفض أو لرفع الإغلاق)')} value={reason} onChangeText={setReason} editable={!busy} />
              <Button kind="secondary" icon="close" busy={busy} disabled={!reportId.trim() || !reason.trim()} label={label('Reject the report', 'ارفض البلاغ')} onPress={() => void decideBlock(() => client.rejectRoadBlock(reportId.trim(), reason.trim()))} />
              <Button kind="secondary" icon="road" busy={busy} disabled={!reportId.trim() || !reason.trim()} label={label('The road is open again: clear the block', 'الطريق مفتوح: ارفع الإغلاق')} onPress={() => void decideBlock(() => client.clearRoadBlock(reportId.trim(), reason.trim()))} />
            </Panel>
          </Section>
        </>
      )}

      {kind === 'mismatch' && (
        <Panel>
          <Text tone="muted">{label('What you see on the street against the server\'s open tickets; the server decides whether it is a mismatch.', 'ما تراه في الشارع مقابل التذاكر المفتوحة؛ الخادم يقرر إن كان عدم تطابق.')}</Text>
          <Field label={label('Site reference', 'معرف الموقف')} value={siteId} onChangeText={setSiteId} editable={!busy} />
          <Choices disabled={busy} value={mismatchKind} onChange={setMismatchKind} options={[
            { value: 'car without ticket', label: label('A car with no ticket', 'سيارة بلا تذكرة'), icon: 'car' },
            { value: 'ticket without car', label: label('A ticket with no car', 'تذكرة بلا سيارة'), icon: 'ticket-outline' },
          ]} />
          <Field label={mismatchKind === 'car without ticket' ? label('Plate', 'اللوحة') : label('Ticket reference', 'معرف التذكرة')} value={seen} onChangeText={setSeen} editable={!busy} />
          <Field multiline autoCapitalize="sentences" label={label('Note (optional)', 'ملاحظة (اختياري)')} value={mismatchNote} onChangeText={setMismatchNote} editable={!busy} />
          <Button icon="send-outline" busy={busy} disabled={!siteId.trim() || !seen.trim()} label={label('Report the mismatch', 'أبلغ عن عدم التطابق')} onPress={() => void run(async () => {
            const what: MismatchSeen = mismatchKind === 'car without ticket' ? { kind: mismatchKind, plate: seen.trim() } : { kind: mismatchKind, ticketId: seen.trim() };
            await client.reportMismatch(siteId.trim(), what, mismatchNote);
            setSeen('');
            setMismatchNote('');
            return sent;
          })} />
        </Panel>
      )}
    </Page>
  );
}
