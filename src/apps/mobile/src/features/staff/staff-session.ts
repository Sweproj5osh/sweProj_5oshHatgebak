import { randomUUID } from 'expo-crypto';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import { createStaffClient, type StaffClient } from '@5osh-hatgebak/shared-client/staff/staff-client';
import { serverAddress } from '../../server-address';
import { labeller, type Language, type PillTone } from '../../ui';

let shared: { token: string; client: StaffClient } | undefined;

/**
 * One staff client per session, shared by the attendant's or the inspector's tabs and the reports tab, so a write
 * retried from another tab keeps its request id (Rule H) and nothing is kept on the phone (ADR-09).
 */
export function staffClient(token: string): StaffClient | undefined {
  const address = serverAddress();
  if (address === undefined) return undefined;
  if (shared?.token !== token) shared = { token, client: createStaffClient(fetchHandle(address), token, randomUUID) };
  return shared.client;
}

export function depositWord(state: string, language: Language): { text: string; tone: PillTone } {
  const label = labeller(language);
  if (state === 'recorded') return { text: label('Waiting for the inspector', 'في انتظار المفتش'), tone: 'warning' };
  if (state === 'confirmed') return { text: label('Confirmed', 'مؤكد'), tone: 'success' };
  if (state === 'rejected') return { text: label('Rejected', 'مرفوض'), tone: 'danger' };
  return { text: state, tone: 'neutral' };
}

export function roadBlockWord(state: string, language: Language): { text: string; tone: PillTone } {
  const label = labeller(language);
  if (state === 'reported') return { text: label('Reported', 'مُبلَّغ عنه'), tone: 'warning' };
  if (state === 'confirmed') return { text: label('Confirmed, site closed', 'مؤكد، الموقف مغلق'), tone: 'danger' };
  if (state === 'rejected') return { text: label('Rejected', 'مرفوض'), tone: 'neutral' };
  if (state === 'cleared') return { text: label('Cleared', 'رُفع الإغلاق'), tone: 'success' };
  return { text: state, tone: 'neutral' };
}
