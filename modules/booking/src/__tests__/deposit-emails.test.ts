import { describe, it, expect } from 'vitest';
import { emailMessages, fill, formatMoney } from '@ventora/notifications';
import { renderClientEmail, type ClientEmailInput } from '../server/client-emails';
import { CLIENT_LOCALES } from '../server/appointments';

/*
 * Lot B.22d — the deposit e-mails drawn as BookingClientEmails „5 · Avansul primit” and
 * „6 · Avansul rambursat” (S116 g), the time released with the texts of BookingDeposit „expired”,
 * in the 6 languages of the client (every variable of the texts filled).
 */

const base: Omit<ClientEmailInput, 'kind' | 'locale'> = {
  business: 'Salon Aurora',
  timeZone: 'Europe/Bucharest',
  clientName: 'Cristina Dobre',
  to: 'cristina@test.local',
  service: 'Vopsit',
  member: 'Ioana Pavel',
  startsAt: new Date('2026-12-04T10:00:00Z'),
  where: 'Str. Lipscani 12, București',
  manageUrl: 'https://app.test/r/aurora/m/tok',
  bookUrl: 'https://app.test/r/aurora',
  freeCancelHours: 24,
};
const visa = { brand: 'Visa', last4: '4242' };

describe('B.22d — the deposit e-mails', () => {
  for (const locale of CLIENT_LOCALES) {
    it(`${locale}: paid, refunded (with and without the card), expired`, () => {
      const t = emailMessages(locale).booking;
      const amount = formatMoney(5000, 'RON', locale);
      const paid = renderClientEmail({
        ...base,
        kind: 'deposit_paid',
        locale,
        deposit: {
          amountMinor: 5000,
          currency: 'RON',
          card: visa,
          receiptUrl: 'https://pay.stripe.com/receipts/r1',
          restMinor: 30000,
        },
      });
      expect(paid.subject.startsWith(fill(t.paid.title, { amount }))).toBe(true);
      // „Vezi chitanța Stripe”: a text link right under the amount; the button stays the client's page
      const amountAt = paid.text.indexOf(`${t.k.amount}: ${amount}`);
      const receiptAt = paid.text.indexOf(`${t.paid.receipt}: https://pay.stripe.com/receipts/r1`);
      expect(amountAt).toBeGreaterThan(-1);
      expect(receiptAt).toBeGreaterThan(amountAt);
      expect(receiptAt).toBeLessThan(paid.text.indexOf(`${t.k.card}:`));
      expect(paid.html).toContain('href="https://pay.stripe.com/receipts/r1"');
      expect(paid.text).toContain(`${t.k.card}: Visa ···· 4242`);
      expect(paid.text).toContain(`${t.k.rest}: ${formatMoney(30000, 'RON', locale)}`);
      expect(paid.text).toContain(`${t.manage}: ${base.manageUrl}`);

      const refunded = renderClientEmail({
        ...base,
        kind: 'deposit_refunded',
        locale,
        deposit: { amountMinor: 5000, currency: 'RON', card: visa, restMinor: null },
      });
      expect(refunded.subject.startsWith(fill(t.refunded.title, { amount }))).toBe(true);
      expect(refunded.text).toContain(fill(t.refunded.lead, { last4: '4242' }));
      expect(refunded.text).toContain(`${t.rebook}: ${base.bookUrl}`);

      const noCard = renderClientEmail({
        ...base,
        kind: 'deposit_refunded',
        locale,
        deposit: { amountMinor: 5000, currency: 'RON', card: null, restMinor: null },
      });
      expect(noCard.text).toContain(t.refunded.leadNoCard);
      expect(noCard.text).not.toContain('····');

      const expired = renderClientEmail({ ...base, kind: 'deposit_expired', locale });
      expect(expired.subject.startsWith(t.expired.title)).toBe(true);
      expect(expired.text).toContain(t.expired.lead);
      expect(expired.text).toContain(`${t.cancelSalon.cta}: ${base.bookUrl}`);
    });
  }

  it('the rest at the salon only when something is left (a price „de la” has no rest)', () => {
    const t = emailMessages('ro').booking;
    for (const restMinor of [0, null]) {
      const paid = renderClientEmail({
        ...base,
        kind: 'deposit_paid',
        locale: 'ro',
        deposit: { amountMinor: 5000, currency: 'RON', card: null, restMinor },
      });
      expect(paid.text).not.toContain(t.k.rest);
      expect(paid.text).not.toContain(t.k.card);
      // no receipt from Stripe: no link
      expect(paid.text).not.toContain(t.paid.receipt);
    }
  });

  it('the business text of the editor never replaces a deposit e-mail', () => {
    const paid = renderClientEmail({
      ...base,
      kind: 'deposit_paid',
      locale: 'ro',
      deposit: { amountMinor: 5000, currency: 'RON', card: visa, restMinor: 30000 },
      custom: { subject: 'Textul salonului', body: 'Altceva' },
    });
    expect(paid.subject).not.toContain('Textul salonului');
  });
});
