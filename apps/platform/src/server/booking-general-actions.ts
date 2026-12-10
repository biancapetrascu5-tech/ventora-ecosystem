'use server';

import './access-config';
import { headers } from 'next/headers';
import { authorize } from '@ventora/access';
import {
  getBehaviorNoteSettings,
  getBookingSettings,
  getBusinessHours,
  setBehaviorNoteSettings,
  setBookingSettings,
  setBusinessHours,
  type BusinessDay,
} from '@ventora/booking';
import { getSession } from '@ventora/identity';
import { reportActionError } from './report-error';

/* Decision 7, screen 9 — EasyBook · Setări › „General” (BookingSettings, BookingBehaviorNote S139).
   The business and the person come only from the session; the page needs booking:settings, like
   „Zile libere” under it (lot C). Every write goes through the booking contracts, which check
   again: the week (B.2 setBusinessHours: closing after opening, steps of 5; the members' hours are
   cut to it and the answer names them), the rules (B.4 setBookingSettings: noticeMin 0–10080,
   freeCancelHours 0–720, bufferMin 0–120, confirmationMode) and the behaviour note (B.7b). */

export type GeneralPageData = {
  week: BusinessDay[];
  noticeMin: number;
  freeCancelHours: number;
  bufferMin: number;
  confirmationMode: 'auto' | 'manual';
  behavior: { enabled: boolean; noShows: 2 | 3; months: 3 | 6 | 12 };
};

export type GeneralPage =
  | { kind: 'ok'; data: GeneralPageData }
  | { kind: 'signedOut' }
  | { kind: 'notEnabled' }
  | { kind: 'forbidden' };

export type GeneralSave = {
  /** Only when the hours changed (saving them cuts the members' hours). */
  week?: BusinessDay[];
  noticeMin: number;
  freeCancelHours: number;
  bufferMin: number;
  confirmationMode: 'auto' | 'manual';
  noShows: 2 | 3;
  months: 3 | 6 | 12;
};

export type GeneralSaveError = 'hours' | 'buffer' | 'forbidden' | 'failed';
export type GeneralSaveResult =
  { ok: true; data: GeneralPageData; cut: string[] } | { ok: false; error: GeneralSaveError };

export type BehaviorResult =
  { ok: true; data: GeneralPageData } | { ok: false; error: 'forbidden' | 'failed' };

const codeOf = (err: unknown) => (err as { code?: string } | null)?.code;

async function sessionToken(): Promise<string | null> {
  const session = await getSession(await headers());
  return session?.token ?? null;
}

async function load(token: string): Promise<GeneralPageData> {
  const [week, settings, note] = await Promise.all([
    getBusinessHours({ sessionToken: token }),
    getBookingSettings({ sessionToken: token }),
    getBehaviorNoteSettings({ sessionToken: token }),
  ]);
  return {
    week,
    noticeMin: settings.noticeMin,
    freeCancelHours: settings.freeCancelHours,
    bufferMin: settings.bufferMin,
    confirmationMode: settings.confirmationMode,
    behavior: { enabled: note.enabled, noShows: note.noShows, months: note.months },
  };
}

async function manage(token: string) {
  return authorize({
    sessionToken: token,
    applicationId: 'booking',
    permission: 'booking:settings',
  });
}

export async function readGeneralPage(): Promise<GeneralPage> {
  const token = await sessionToken();
  if (!token) return { kind: 'signedOut' };
  try {
    await manage(token);
  } catch (err) {
    const code = codeOf(err);
    if (code === 'APP_NOT_ENABLED') return { kind: 'notEnabled' };
    if (code === 'NOT_AUTHENTICATED') return { kind: 'signedOut' };
    reportActionError('booking.general.read', err, { quietIfExpected: true });
    return { kind: 'forbidden' };
  }
  return { kind: 'ok', data: await load(token) };
}

/**
 * „Salvează schimbările”: the week (only when it changed), then the rules, then the rule of the
 * behaviour note. Not one transaction: a failure leaves the earlier parts saved and the page reads
 * everything again.
 */
export async function saveGeneral(input: GeneralSave): Promise<GeneralSaveResult> {
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'forbidden' };
  try {
    await manage(token);
    let cut: string[] = [];
    if (input.week) {
      const saved = await setBusinessHours({ sessionToken: token, days: input.week });
      cut = saved.affected.map((a) => a.displayName);
    }
    await setBookingSettings({
      sessionToken: token,
      noticeMin: input.noticeMin,
      freeCancelHours: input.freeCancelHours,
      bufferMin: input.bufferMin,
      confirmationMode: input.confirmationMode,
    });
    await setBehaviorNoteSettings({
      sessionToken: token,
      noShows: input.noShows,
      months: input.months,
    });
    return { ok: true, data: await load(token), cut };
  } catch (err) {
    reportActionError('booking.general.save', err, { quietIfExpected: true });
    const code = codeOf(err);
    if (code === 'INVALID_INPUT') {
      const field = (err as { field?: string }).field;
      if (field === 'bufferMin') return { ok: false, error: 'buffer' };
      if (field && /day|weekday|opensAtMin|closesAtMin/.test(field))
        return { ok: false, error: 'hours' };
    }
    if (code === 'FORBIDDEN' || code === 'NOT_AUTHENTICATED')
      return { ok: false, error: 'forbidden' };
    return { ok: false, error: 'failed' };
  }
}

/** The switch of the behaviour note: on after „Pornește”, off at once. */
export async function setBehaviorNote(enabled: boolean): Promise<BehaviorResult> {
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'forbidden' };
  try {
    await setBehaviorNoteSettings({ sessionToken: token, enabled });
    return { ok: true, data: await load(token) };
  } catch (err) {
    reportActionError('booking.general.behavior', err, { quietIfExpected: true });
    const code = codeOf(err);
    if (code === 'FORBIDDEN' || code === 'NOT_AUTHENTICATED')
      return { ok: false, error: 'forbidden' };
    return { ok: false, error: 'failed' };
  }
}
