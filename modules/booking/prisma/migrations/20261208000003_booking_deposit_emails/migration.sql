-- Lot B.22d — the e-mails of the deposit (BOOKING.md B.22; design BookingClientEmails S116 g,
-- BookingDeposit S116 b). Decision of the founder (02.12.2026): the e-mails of the deposit, of the
-- time released and of the refund come right after B.22c, in the first package.
--
-- Three new kinds on the same queue (booking.client_message, B.13), one row each (the unique dedupe
-- key), queued by the transaction that makes the event, never by a scan:
--   deposit_paid:<appointment>        the deposit paid, the appointment „Confirmată” (it takes the
--                                     place of the confirmation for that appointment)
--   deposit_expired:<appointment>     „Așteaptă plata” not paid in time: the time released
--   deposit_refunded:r:<stripe_refund> a refund to the card done (B.22c queue)
--   deposit_refunded:c:<checkout>     a deposit paid after its time ran out, refunded in full (B.22b)
--
-- Like the confirmation and the cancellation, they always go and are not counted in messaging.email.
-- The row keeps no personal data and no card digits: the card is read from Stripe when it is sent.
-- booking.client_messages_due(INTEGER) already finds the pending rows: unchanged.

ALTER TABLE "booking"."client_message" DROP CONSTRAINT "client_message_kind_check";
ALTER TABLE "booking"."client_message" ADD CONSTRAINT "client_message_kind_check"
  CHECK ("kind" IN ('confirmation', 'reminder', 'cancellation', 'change', 'thanks',
                    'deposit_paid', 'deposit_expired', 'deposit_refunded'));
