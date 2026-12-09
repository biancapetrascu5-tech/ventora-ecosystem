# Lot B.22b: avansul la rezervarea online („Așteaptă plata”, expirarea, webhook-ul plății)

**Branch:** `feat/b22b-booking-deposit`, rebased pe `main` `841f313` (după #227, #228, #224).
**Status:** PROPUS. Integrarea e verde; PR „[SQL de revizuit]” deschis.

## Deciziile pe care se sprijină

- **Fondatoarea, 02.12.2026** (detaliile în memorie):
  - suma fixă e doar în moneda afacerii;
  - procentul se calculează din prețul minim; un serviciu gratuit nu cere avans; sub minimul Stripe nu se cere avans;
  - plătit → „Confirmată” mereu;
  - plata vine după cod.
- **Din design (S116):**
  - D4: plata în pagină (Payment Element);
  - D5: ora e ținută 15 minute;
  - D6: cardul nu se păstrează;
  - D14: fără comision Ventora în pilot.
- **Plăți directe în contul salonului** (B.22a, 14.11).

## Lista de bifat

| Punct | Fișier | Test |
| --- | --- | --- |
| Setările avansului: pornit/oprit, sumă fixă (moneda afacerii) sau 10–50%, toate serviciile sau cele alese, „Risc ridicat” la orice serviciu, regula de rambursare (citită în B.22c) | migrarea `20261208000001_booking_deposits` (`deposit_settings`, `service.deposit_required`), `server/deposits.ts`, `contract/deposits.ts` | `deposits.integration.test.ts` „Setări · Plăți și avans” |
| Fără cont Stripe activ, avansul nu pornește (`stripe_not_active`) și nu se cere | `deposits.ts` (`setDepositSettingsInOrg`, `depositRuleFor`) | același test; „no deposit without an active Stripe account” |
| Suma: fixă, plafonată la preț; procent din prețul minim, rotunjit la unitate; gratuit sau sub minimul Stripe → fără avans; suma fixă nu se aplică la un serviciu în cealaltă monedă | `server/deposit-amount.ts` (pur, exportat și în `@ventora/booking/ui`) | `deposit-amount.test.ts` (4/4, rulat) |
| Codul corect → programarea în „Așteaptă plata”, cu avansul și `payment_due_at` = acum + 15 minute; prețul membrului (condițiile S123) decide suma | `server/appointments.ts` (`deposit` în crearea programării, doar din pagina publică), `server/public.ts` | „the right code → Așteaptă plata …” |
| Sesiunea Stripe (Checkout Session, `ui_mode: 'elements'`) pe contul salonului, idempotentă pe programare, fără `payment_method_types`, fără comision; Stripe căzut → programarea anulată imediat, `payment_unavailable` | `core/billing/src/stripe-connect.ts` (`DepositGateway`), `deposits.ts` (`startDepositCheckout`) | „the right code …”, „Stripe failing …” |
| Webhook-ul plăților (Connect, v1): plătit → „Confirmată” + plata programării (B.21, card, fără utilizator, cu PaymentIntent), o singură dată; expired / async_payment_failed → anulată | `apps/platform/app/api/webhooks/stripe-connect-payments/route.ts`, `deposits.ts` (`handleDepositEvent`, `settleCheckout`) | „paid: the same event twice → one confirmation …” |
| Eveniment al altui cont pentru aceeași sesiune → ignorat | `settleCheckout` | „an event of another account …” |
| Expirarea (saga): sesiunea expirată la Stripe, programarea anulată (nu ca „târzie”), ora liberă din nou; și la fiecare cerere publică a afacerii, nu doar din job | `deposits.ts` (`runDepositExpiryJob`, `expireDueDepositsInOrg`), `apps/platform/src/server/jobs.ts` (`booking.deposit-expiry`) | „not paid in time …” |
| Plată ajunsă după expirare → rambursare integrală, o singură dată (cheie de idempotență) | `deposits.ts` (`refund_due` → `refunded`) | „paid after the time ran out …” |
| Programare „Așteaptă plata” fără sesiune (cădere între Stripe și bază) → anulată după 5 minute | migrarea (`deposit_checkouts_due`), `runDepositExpiryJob` | — (cazul cere o cădere simulată; NEFĂCUT ca test) |
| Reluarea plății din linkul clientului (B.11b) cât timp ora e ținută | `deposits.ts` (`resumeDepositInOrg`), `contract/deposits.ts` (`resumePublicDeposit`), `apps/platform/src/server/booking-deposit-public-actions.ts` | „not paid in time …” (reluare înainte și după) |
| Acțiunile de server pentru setări (UI le leagă) | `apps/platform/src/server/booking-stripe-actions.ts` | typecheck, build |
| RLS pe tabelele noi, fără DELETE | migrarea | „in the database …”; `services.integration.test.ts` (lista completată) |

## NEFĂCUT

- **Ecranele (pasul de plată, „Plăți și avans”):** le face UI. Datele pentru Payment Element sunt `clientSecret`, contul salonului, cheia publică, suma și ora-limită.
- **Avansul la locurile din clase (B.9d2):** nu se cere încă. Locul se rezervă ca înainte. NECESITĂ DECIZIE dacă se vrea și acolo.
- **E-mailul „ora s-a eliberat” la expirare și e-mailul „Am primit avansul”:** cer tipuri noi de mesaj (`client_message`). Propun să intre în B.22c, cu e-mailul de rambursare. Confirmarea obișnuită pleacă deja, pentru că programarea devine „Confirmată”.
- **Test pentru programarea fără sesiune** (căderea între Stripe și bază): nu are încă un test automat.
- **Locația pe interval** (`staff_weekly_hours.location_id` și regula „nu în două locații în același timp”): devine lot separat, după primul pachet (decizia fondatoarei, 02.12). Programul pe locație și zilele libere (BookingClosures) le face UI, împreună cu ecranele; au ieșit din coada mea.

## Abateri

- **`booking-public-actions.ts` e fișierul UI (ecranul 6).** Am făcut acolo o modificare minimă (rezultatul codului primește `awaiting_payment` și `payment`), fără de care typecheck-ul platformei pica. De coordonat cu UI.
- **`appointment_payment.recorded_by_user_id` devine opțional**, doar pentru plățile prin Stripe (CHECK). `AppointmentPayment` primește `online`.
- **Un al doilea webhook și un al doilea secret** (`STRIPE_CONNECT_PAYMENTS_WEBHOOK_SECRET`): evenimentele de plată ale conturilor conectate sunt „snapshot” v1, iar cele ale conturilor (B.22a) sunt „thin” v2, deci au destinații diferite în Stripe.
- **Plățile cu confirmare întârziată** (de exemplu debitul bancar): dacă banii nu au intrat până la 15 minute, ora se eliberează, iar o reușită ulterioară se rambursează integral. DE VALIDAT TEHNIC: dacă vrem să le excludem din metodele de plată ale salonului.

## NECESITĂ (fondatoarea)

- `STRIPE_CONNECT_PAYMENTS_WEBHOOK_SECRET` și destinația de evenimente pentru conturile conectate (`checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `checkout.session.async_payment_failed`) → `/api/webhooks/stripe-connect-payments`.
- `STRIPE_PUBLISHABLE_KEY` setată (pagina o primește prin acțiune).
- Nu ating cheile.

## Verificări (după rebase pe `841f313`)

| Comandă | Rezultat |
| --- | --- |
| `pnpm format:check` | verde |
| `pnpm lint` | verde |
| `pnpm typecheck` | verde |
| `pnpm test` | verde (inclusiv `deposit-amount.test.ts`, 4/4) |
| `pnpm i18n:check` | verde |
| `pnpm guards:verify` | verde |
| `pnpm brand:check` | verde |
| `pnpm build` | verde |
| `pnpm test:integration -- --only booking,billing` | prima rulare: 1 eșec din 480 (`composite-fks`: legătura nouă `deposit_checkout.appointment_id` lipsea din `UNTRIED`); după corectură: booking 47/47 fișiere, 480/480 teste; billing 85 trecute, 3 sărite; garda de drift verde |

## Abatere după rebase

- `composite-fks.integration.test.ts`: `deposit_checkout.appointment_id` adăugată în `UNTRIED` (fixture-ul nu are avans online), ca la loturile B.13 și B.9d2. Cheia ei e compusă, verificată de testul de catalog.

## Verificări 09.12 (după rebase pe `d76575d`, rulate pe vârful B.22d)

| Comandă | Rezultat |
|---|---|
| `pnpm format:check`, `lint`, `typecheck`, `test`, `build`, `i18n:check` | verzi |
| `pnpm test:integration -- --only booking,billing` | booking 51/51 fișiere, 520/520 teste; billing 85 trecute, 3 sărite; garda de drift verde |

## SHA-uri

PR #231. Toate pushed pe `origin/feat/b22b-booking-deposit` (`git status -sb` fără „ahead”), după rebase pe `d76575d` (09.12):
- `6d52508` [SQL de revizuit] feat(booking): B.22b — avansul la rezervarea online
- `e77a5ef` docs(booking): raportul B.22b — locația pe interval NEFĂCUT
- `e567cea` test(booking): deposit_checkout.appointment_id în UNTRIED; raportul după integrare
- `a01b858` docs(booking): raportul B.22b — SHA-urile și PR #231
- `a25a2ab` chore(booking): migrarea redenumită `20261208000001_booking_deposits` (după B.10b, `20261202000001`)
- commit-ul acestei secțiuni (doar raportul)
