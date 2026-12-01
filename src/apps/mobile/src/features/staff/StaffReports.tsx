import { randomUUID } from 'expo-crypto';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import { createStaffClient, staffError, type MismatchSeen, type RoadBlockLine, type StaffClient } from '@5osh-hatgebak/shared-client/staff/staff-client';
import { useMemo, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Button, styles } from '../../controls';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';

type Page = 'complaint' | 'inspection' | 'road-block' | 'mismatch';

/**
 * Staff reports (the team work plan, ADR-32): a complaint about a person, an inspection report for a site, a road block
 * reported, listed, confirmed, rejected or cleared, and a mismatch between the street and the server's open tickets.
 * The screens collect and display only (Rule A); who may complain about whom, and what happens to a report, is the
 * server's decision, shown as the server said it.
 */
export function StaffReports({ token, language }: ScreenProps) {
  const address = serverAddress();
  const client = useMemo(() => (address ? createStaffClient(fetchHandle(address), token, randomUUID) : undefined), [address, token]);
  return client ? <ReportForms client={client} language={language} /> : <Text>Server address required.</Text>;
}

function ReportForms({ client, language }: { client: StaffClient; language: ScreenProps['language'] }) {
  const label = (english: string, arabic: string) => (language === 'ar' ? arabic : english);
  const [page, setPage] = useState<Page>('complaint');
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
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  async function run(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNotice('');
    try {
      await action();
    } catch (error) {
      setNotice(staffError(error));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  const fields = (name: string, value: string, change: (text: string) => void, lines = 1) => (
    <View>
      <Text>{name}</Text>
      <TextInput accessibilityLabel={name} style={styles.input} autoCorrect={false} multiline={lines > 1} numberOfLines={lines} value={value} onChangeText={change} editable={!busy} />
    </View>
  );
  const action = (name: string, work: () => Promise<void>, disabled = false) => <Button label={name} disabled={busy || disabled} onPress={() => void run(work)} />;
  const navigation: { page: Page; title: string }[] = [
    { page: 'complaint', title: label('Complaint', 'شكوى') },
    { page: 'inspection', title: label('Inspection report', 'تقرير تفتيش') },
    { page: 'road-block', title: label('Road block', 'إغلاق طريق') },
    { page: 'mismatch', title: label('Mismatch', 'عدم تطابق') },
  ];
  const listBlocks = async () => setBlocks(await client.roadBlockReports(zoneId.trim() ? { zoneId: zoneId.trim() } : { siteId: siteId.trim() }));
  const sent = label('Sent to the server.', 'تم الإرسال إلى الخادم.');

  return (
    <>
      {navigation
        .filter((item) => item.page !== page)
        .map((item) => <Button key={item.page} label={item.title} disabled={busy} onPress={() => { setPage(item.page); setNotice(''); }} />)}
      <Text accessibilityRole="header" style={styles.heading}>
        {navigation.find((item) => item.page === page)?.title}
      </Text>
      {notice !== '' && <Text accessibilityLiveRegion="polite">{notice}</Text>}

      {page === 'complaint' && (
        <>
          <Text>{label('About a person below you in the hierarchy; the server routes it to the person above you.', 'عن شخص أدنى منك في التسلسل؛ الخادم يوجهها إلى من هو أعلى منك.')}</Text>
          {fields(label('Reference of the person', 'معرف الشخص'), aboutPersonId, setAboutPersonId)}
          {fields(label('What happened', 'ماذا حدث'), complaint, setComplaint, 4)}
          {action(label('File complaint', 'قدم الشكوى'), async () => {
            await client.fileComplaint(aboutPersonId.trim(), complaint.trim());
            setComplaint('');
            setNotice(sent);
          }, !aboutPersonId.trim() || !complaint.trim())}
        </>
      )}

      {page === 'inspection' && (
        <>
          {fields(label('Site reference', 'معرف الموقف'), siteId, setSiteId)}
          {fields(label('Findings', 'الملاحظات'), findings, setFindings, 4)}
          {action(label('File inspection report', 'قدم تقرير التفتيش'), async () => {
            await client.fileInspectionReport(siteId.trim(), findings.trim());
            setFindings('');
            setNotice(sent);
          }, !siteId.trim() || !findings.trim())}
        </>
      )}

      {page === 'road-block' && (
        <>
          <Text>{label('Report a blocked road at your site (attendant) or in your zone (inspector).', 'أبلغ عن طريق مغلق عند موقفك (السايس) أو في منطقتك (المفتش).')}</Text>
          {fields(label('Site reference', 'معرف الموقف'), siteId, setSiteId)}
          {fields(label('What blocks the road', 'ما الذي يغلق الطريق'), blockText, setBlockText, 3)}
          {action(label('Report the road block', 'أبلغ عن الإغلاق'), async () => {
            setReportId(await client.reportRoadBlock(siteId.trim(), blockText.trim()));
            setBlockText('');
            setNotice(sent);
          }, !siteId.trim() || !blockText.trim())}
          {fields(label('Zone reference (inspector, optional)', 'معرف المنطقة (للمفتش، اختياري)'), zoneId, setZoneId)}
          {action(label('Show road-block reports', 'اعرض بلاغات الإغلاق'), listBlocks, !siteId.trim() && !zoneId.trim())}
          {blocks?.length === 0 && <Text>{label('No reports here.', 'لا توجد بلاغات هنا.')}</Text>}
          {blocks?.map((block) => (
            <Button key={block.reportId} label={`${block.reportId} · ${block.siteId} · ${block.state} · ${block.text}`} disabled={busy} onPress={() => setReportId(block.reportId)} />
          ))}
          {fields(label('Road-block report reference', 'معرف بلاغ إغلاق الطريق'), reportId, setReportId)}
          {action(label('Confirm the block', 'أكد الإغلاق'), async () => {
            await client.confirmRoadBlock(reportId.trim());
            setNotice(sent);
          }, !reportId.trim())}
          {fields(label('Reason for rejecting', 'سبب الرفض'), reason, setReason)}
          {action(label('Reject the report', 'ارفض البلاغ'), async () => {
            await client.rejectRoadBlock(reportId.trim(), reason.trim());
            setReason('');
            setNotice(sent);
          }, !reportId.trim() || !reason.trim())}
          {action(label('The road is open again: clear the block', 'الطريق مفتوح: ارفع الإغلاق'), async () => {
            await client.clearRoadBlock(reportId.trim(), reason.trim());
            setReason('');
            setNotice(sent);
          }, !reportId.trim() || !reason.trim())}
        </>
      )}

      {page === 'mismatch' && (
        <>
          <Text>{label('What you see on the street against the server\'s open tickets; the server decides whether it is a mismatch.', 'ما تراه في الشارع مقابل التذاكر المفتوحة؛ الخادم يقرر إن كان عدم تطابق.')}</Text>
          {fields(label('Site reference', 'معرف الموقف'), siteId, setSiteId)}
          <Button label={`${mismatchKind === 'car without ticket' ? '✓ ' : ''}${label('A car with no ticket', 'سيارة بلا تذكرة')}`} disabled={busy} onPress={() => setMismatchKind('car without ticket')} />
          <Button label={`${mismatchKind === 'ticket without car' ? '✓ ' : ''}${label('A ticket with no car', 'تذكرة بلا سيارة')}`} disabled={busy} onPress={() => setMismatchKind('ticket without car')} />
          {fields(mismatchKind === 'car without ticket' ? label('Plate', 'اللوحة') : label('Ticket reference', 'معرف التذكرة'), seen, setSeen)}
          {fields(label('Note (optional)', 'ملاحظة (اختياري)'), mismatchNote, setMismatchNote, 3)}
          {action(label('Report the mismatch', 'أبلغ عن عدم التطابق'), async () => {
            const what: MismatchSeen = mismatchKind === 'car without ticket' ? { kind: mismatchKind, plate: seen.trim() } : { kind: mismatchKind, ticketId: seen.trim() };
            await client.reportMismatch(siteId.trim(), what, mismatchNote);
            setSeen('');
            setMismatchNote('');
            setNotice(sent);
          }, !siteId.trim() || !seen.trim())}
        </>
      )}
    </>
  );
}
