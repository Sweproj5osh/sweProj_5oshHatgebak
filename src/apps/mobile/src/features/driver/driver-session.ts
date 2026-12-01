import { randomUUID } from 'expo-crypto';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import { createDriverClient, type DriverClient } from '@5osh-hatgebak/shared-client/driver/driver-client';
import { serverAddress } from '../../server-address';

/** The session the development preview signs in with: no server, empty lists, every write refused. */
export const DRIVER_PREVIEW_TOKEN = 'driver-preview';

const previewUnavailable = async (): Promise<never> => {
  throw new Error('Server access required');
};
const previewClient: DriverClient = {
  nearby: async () => [],
  cars: async () => [],
  tickets: async () => [],
  saveCar: previewUnavailable,
  open: previewUnavailable,
  close: previewUnavailable,
  pay: previewUnavailable,
  receipt: previewUnavailable,
  erase: previewUnavailable,
  badge: previewUnavailable,
  attachPhoto: previewUnavailable,
  reportMisconduct: previewUnavailable,
  rate: previewUnavailable,
  notifications: async () => [],
};

let shared: { token: string; client: DriverClient } | undefined;

/**
 * One driver client per session, shared by every driver tab, so a write retried from another tab keeps its request id
 * (Rule H). Undefined when the app has no server address.
 */
export function driverClient(token: string): DriverClient | undefined {
  if (token === DRIVER_PREVIEW_TOKEN) return previewClient;
  const address = serverAddress();
  if (address === undefined) return undefined;
  if (shared?.token !== token) shared = { token, client: createDriverClient(fetchHandle(address), token, randomUUID) };
  return shared.client;
}

const siteLabels = new Map<string, string>();

/** The street names the map answered, kept in memory for this session so a ticket can show its street. */
export function rememberSites(sites: readonly { siteId: string; label: string }[]) {
  for (const site of sites) siteLabels.set(site.siteId, site.label);
}

export function siteName(siteId: string, language: 'en' | 'ar'): string {
  return siteLabels.get(siteId) ?? (language === 'ar' ? `موقف ${siteId.slice(0, 8)}` : `Site ${siteId.slice(0, 8)}`);
}
