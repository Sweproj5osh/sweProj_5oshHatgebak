import { randomUUID } from 'expo-crypto';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import { createStaffClient, staffError, type StaffClient } from '@5osh-hatgebak/shared-client/staff/staff-client';
import { useMemo, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Button, styles } from '../../controls';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';

type Page = 'complaint' | 'inspection' | 'road-block';

/**
 * Staff reports (the team work plan): a complaint about a person, an inspection report for a site, and the confirmation
 * or rejection of a road-block report. The screens collect and display only (Rule A); who may complain about whom, and
 * what happens to a report, is the server's decision. The routes are the contract expected from the messages-and-
 * complaints slice; until its operations land, the server answers 404 and the screen says the action is unavailable.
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
  ];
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
        </>
      )}
    </>
  );
}
