import { useEffect, useMemo, useRef, useState } from 'react';
import { committeeError } from '@5osh-hatgebak/shared-client/committee/committee-client';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import { createSitesClient, type CommitteeZone } from '@5osh-hatgebak/shared-client/committee/sites-client';
import { serverAddress } from '../../server-address';
import { Choices, Field as UiField, labeller, Notice as UiNotice, Section as UiSection, Text, useLanguage } from '../../ui';

export { labeller };

/**
 * One action at a time with a busy state and the server's word on a failure, for the committee screens written before
 * the design kit (Attendants and tickets, Complaints and reports). No rule lives here (Rule A).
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

/** A labelled field in the design kit's style, under the name those two screens use. */
export function Field({ name, value, onChange, editable }: { name: string; value: string; onChange: (text: string) => void; editable: boolean }) {
  return <UiField label={name} value={value} onChangeText={onChange} editable={editable} />;
}

/** The server's word, shown once; a refusal reads as an error, anything else as information. */
export function Notice({ text }: { text: string }) {
  return text === '' ? null : <UiNotice notice={{ tone: /refused|not |unknown|invalid|no connection|unavailable/i.test(text) ? 'error' : 'info', text }} />;
}

export function Section({ title }: { title: string }) {
  return <UiSection title={title} />;
}

/** A whole number typed on the screen, or undefined; the server decides whether it is acceptable. */
export function wholeNumber(text: string): number | undefined {
  const trimmed = text.trim();
  return /^-?\d+$/.test(trimmed) ? Number(trimmed) : undefined;
}

/** The zones and sites this committee member may see, read once for pickers; a failure leaves the typed field. */
export function useCommitteeZones(token: string) {
  const address = serverAddress();
  const client = useMemo(() => (address ? createSitesClient(fetchHandle(address), token) : undefined), [address, token]);
  const [zones, setZones] = useState<readonly CommitteeZone[]>();
  useEffect(() => {
    let active = true;
    // A failed read leaves no choices; the typed field below still works and the screen's own action shows the server's word.
    client?.zones().then(found => { if (active) setZones(found); }, () => { if (active) setZones([]); });
    return () => { active = false; };
  }, [client]);
  return zones;
}

/** A site chosen from the member's sites by its street name, or typed as a reference. */
export function SitePicker({ zones, value, onChange, editable }: { zones: readonly CommitteeZone[] | undefined; value: string; onChange: (siteId: string) => void; editable: boolean }) {
  const label = labeller(useLanguage());
  const sites = zones?.flatMap(zone => zone.sites) ?? [];
  return (
    <>
      {sites.length > 0 && (
        <>
          <Text variant="label" tone="muted">{label('Site', 'الموقف')}</Text>
          <Choices disabled={!editable} value={value} onChange={onChange} options={sites.map(site => ({ value: site.siteId, label: site.label }))} />
        </>
      )}
      <UiField label={label('Site reference', 'معرف الموقف')} value={value} onChangeText={onChange} editable={editable}
        hint={sites.length > 0 ? label('Filled in when you tap a site above.', 'يُملأ عند اختيار موقف بالأعلى.') : undefined} />
    </>
  );
}
