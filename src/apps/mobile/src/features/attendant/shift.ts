import { useState } from 'react';
import { staffError, type CashDue, type StaffClient } from '@5osh-hatgebak/shared-client/staff/staff-client';

/**
 * Where the server bound the attendant's session: cash due answers the site, or "not clocked in". Every attendant tab
 * asks when it comes into view, so each shows the server's word and none trusts what another tab saw (Rule G).
 */
export function useShift(client: StaffClient | undefined) {
  const [siteId, setSiteId] = useState<string>();
  const [due, setDue] = useState<CashDue>();

  async function refreshShift(): Promise<string | undefined> {
    if (!client) return undefined;
    try {
      const today = await client.cashDue();
      setDue(today);
      setSiteId(today.siteId);
      return today.siteId;
    } catch (error) {
      if (staffError(error) !== 'not clocked in') throw error;
      setDue(undefined);
      setSiteId(undefined);
      return undefined;
    }
  }

  return { siteId, setSiteId, due, setDue, refreshShift };
}
