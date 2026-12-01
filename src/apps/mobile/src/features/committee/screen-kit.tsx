import { useEffect, useMemo, useState } from 'react';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import { createSitesClient, type CommitteeZone } from '@5osh-hatgebak/shared-client/committee/sites-client';
import { serverAddress } from '../../server-address';
import { Choices, Field, labeller, Text, useLanguage } from '../../ui';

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
      <Field label={label('Site reference', 'معرف الموقف')} value={value} onChangeText={onChange} editable={editable}
        hint={sites.length > 0 ? label('Filled in when you tap a site above.', 'يُملأ عند اختيار موقف بالأعلى.') : undefined} />
    </>
  );
}
