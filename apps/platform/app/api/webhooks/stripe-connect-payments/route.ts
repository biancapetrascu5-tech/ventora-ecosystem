import * as Sentry from '@sentry/nextjs';
import { DepositEventSignatureError, parseDepositEvent } from '@ventora/billing';
import { handleDepositEvent } from '@ventora/booking';
import { summarizeError } from '@ventora/errors';
import { safeErrorForSentry } from '@/server/report-error';

/* Lotul B.22b — plățile avansurilor pe conturile Stripe ale saloanelor (Connect, evenimente v1
   „snapshot” ale conturilor conectate, STRIPE_CONNECT_PAYMENTS_WEBHOOK_SECRET; alt endpoint decât
   notificările conturilor din B.22a). Corpul brut, ca semnătura să poată fi verificată; o semnătură
   greșită → 400, fără efect. checkout.session.completed / async_payment_succeeded (plătită) →
   programarea „Confirmată” și plata ei, o singură dată (același eveniment de două ori nu mai schimbă
   nimic); expired / async_payment_failed → programarea anulată, ora eliberată. O eroare → 500, iar
   Stripe reîncearcă. */

export async function POST(request: Request): Promise<Response> {
  const body = await request.text();
  try {
    const event = parseDepositEvent(body, request.headers.get('stripe-signature'));
    const outcome = await handleDepositEvent(event);
    return Response.json({ received: true, outcome });
  } catch (err) {
    if (err instanceof DepositEventSignatureError) {
      console.warn('[platform] stripe connect payments webhook: invalid signature');
      return Response.json({ received: false }, { status: 400 });
    }
    const summary = summarizeError(err);
    console.error('[platform] stripe connect payments webhook failed', summary);
    Sentry.captureException(safeErrorForSentry(err, summary), {
      tags: {
        app: 'platform',
        area: 'booking-deposit',
        ...(summary.code ? { code: summary.code } : {}),
      },
    });
    return Response.json({ received: false }, { status: 500 });
  }
}
