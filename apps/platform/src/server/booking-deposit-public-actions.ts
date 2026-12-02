'use server';

import { resumePublicDeposit } from '@ventora/booking';
import { toDepositPaymentData, type DepositPaymentData } from './deposit-payment-data';
import { reportActionError } from './report-error';

/* Lotul B.22b — „Programarea așteaptă plata avansului” pe pagina clientului (/r/<slug>/m/<token>,
   BookingClientManage): plata reluată cât timp ora e încă ținută. Fără sesiune: afacerea vine din
   slug, programarea din token. null = nu mai e nimic de plătit (plătit, expirat sau anulat). */

export type ResumeDepositResult =
  { ok: true; payment: DepositPaymentData | null } | { ok: false; error: 'notFound' | 'failed' };

export async function resumeDepositAction(params: {
  slug: string;
  token: string;
}): Promise<ResumeDepositResult> {
  try {
    const p = await resumePublicDeposit(params);
    return { ok: true, payment: p ? toDepositPaymentData(p) : null };
  } catch (err) {
    reportActionError('booking.public.deposit.resume', err, { quietIfExpected: true });
    const code = (err as { code?: string } | null)?.code;
    return { ok: false, error: code === 'RESOURCE_NOT_FOUND' ? 'notFound' : 'failed' };
  }
}
