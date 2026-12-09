# Lot B.22c: rambursările avansului, taxa de anulare târzie și taxa de neprezentare

**Branch:** `feat/b22c-booking-fees-refunds`, construit peste B.22b (PR #231, `42a2b99`), pe `main` `841f313`. După îmbinarea #231 fac rebase pe `main`.

**Status:** PROPUS. Integrarea e verde; PR „[SQL de revizuit] B.22c” deschis, după #231.

## Deciziile pe care se sprijină

- **Fondatoarea, 02.12.2026** (detaliile sunt în memorie):
  - **Taxele:** două taxe separate. Fiecare are sumă fixă sau procent și e plafonată la preț.
  - **Anulare târzie cu avans:** avansul se reține automat până la valoarea taxei. Diferența se rambursează automat. Echipa poate oricând să ramburseze manual.
  - **„Nu a venit”:** se folosește dialogul din design.
  - **„Rambursează…” pe o plată online:** banii se întorc prin Stripe.
- **Fondatoarea, 02.12.2026, la raportul B.22c:**
  - **Taxa de anulare târzie oprită:** se reține tot avansul doar dacă exact asta scrie în politica afișată la plată. Textul de la plată (`BookingDepositView`, `deposit.policy.late`, la fel în cele 6 limbi) spune: „Dacă anulați mai târziu sau nu veniți, salonul păstrează avansul.” Prin urmare, comportamentul rămâne neschimbat.
  - **„Fără taxă” la neprezentare, cu `booking:write`:** acceptat, cu audit.
  - **Taxele fără Stripe, ca sold restant:** acceptat.
  - **E-mailurile avansului, al orei eliberate și al rambursării:** se fac în B.22d, imediat după B.22c, în primul pachet.
- **Din design (S116 / S127):**
  - salonul anulează → rambursare integrală, automată;
  - fără card salvat (S116-D6);
  - taxa nu se încasează niciodată automat peste avans (BookingMoney, DE DECIS S127: echipa confirmă).

## Lista de bifat

| Punct | Fișier | Test |
| --- | --- | --- |
| Setările taxelor (anulare târzie, neprezentare): pornit/oprit, sumă fixă (moneda afacerii, 1–100 000) sau 10–100% din preț | migrarea `20261208000002_booking_fees_refunds` (`fee_settings`), `server/fees.ts`, `contract/fees.ts` | `fees-refunds.integration.test.ts` „the fees in Setări …” |
| Suma taxei: plafonată la preț, procentul rotunjit la unitate, 100% = prețul exact, cealaltă monedă → fără sumă fixă | `server/deposit-amount.ts` (`feeAmount`, `lateCancelSplit`, exportate și în `@ventora/booking/ui`) | `deposit-amount.test.ts` (7/7, rulat) |
| Salonul anulează → tot ce s-a plătit online se întoarce pe card, o singură dată | `server/refunds.ts` (`settleCancellationMoney`), `appointments.ts` (`cancelRow`) | „the salon cancels …” |
| Clientul anulează în fereastra gratuită (regula `window`) sau oricând înainte (regula `before`) → integral | `refunds.ts` | „the client cancels within …”, „the rule „any time before” …” |
| Anulare târzie: avansul reținut până la taxă (cu taxa oprită, tot avansul), scris ca taxă; diferența rambursată automat | `refunds.ts`, `appointment_fee` | „late: the deposit kept up to …”, „late with the fee off …” |
| Restul taxei peste avans → sold restant, doar la alegerea echipei; încasarea soldului pe programarea anulată | `fees.ts` (`chargeFeeInOrg`), `payments.ts` | „a fee above the deposit …” |
| „Nu a venit”: taxa (din avans, restul ca sold, surplusul de avans înapoi) sau fără taxă (avansul înapoi); o singură alegere; alegerea e auditată (cine, ce, sumele) | `fees.ts`, `contract/fees.ts` (`chargeAppointmentFee`) | cele 4 teste „Nu a venit”; „no fee: …” verifică rândul de audit |
| Soldul: pe o programare anulată sau „Nu a venit”, se datorează taxele, nu prețul (`feesMinor`) | `payments.ts` (`balanceOf`) | testele de mai sus |
| „Rambursează…” pe avans → prin Stripe, cu nota echipei; plafon: cât se mai poate întoarce; Stripe refuză → `stripe_refund_failed`, nu se scrie nimic | `payments.ts` (`recordRefundInOrg`), `refunds.ts` (`sendRefund`) | „to the card through Stripe …” |
| Stripe căzut la anulare → rambursarea așteaptă, jobul o trimite o singură dată (cheie de idempotență = id-ul rândului); maximum 5 încercări | `refunds.ts` (`sendDueRefunds`), `deposits.ts` (`runDepositExpiryJob`), `apps/platform/src/server/jobs.ts` | „a cancellation while Stripe is down …” |
| Gateway: rambursare parțială și id-ul rambursării Stripe | `core/billing/src/stripe-connect.ts` (`refundDeposit`) | testul fals (FakeDeposit) |
| Acțiunile de server (UI le leagă) | `booking-stripe-actions.ts` (`readFeeSettings`, `saveFeeSettingsAction`, `chargeAppointmentFeeAction`), `booking-payments-actions.ts` | typecheck, build |
| RLS pe tabelele noi; taxele doar cu INSERT; fără DELETE | migrarea | „in the database …”; `services.integration.test.ts` (lista completată) |

## NEFĂCUT

- **E-mailurile „Am primit avansul”, „ora s-a eliberat” și „rambursare”:** se fac în lotul **B.22d**, imediat după B.22c, în primul pachet (decizia fondatoarei, 02.12). Au migrarea lor (tipuri noi în `client_message`), textele în 6 limbi și intrări în editorul de texte (B.14b).
- **Ecranele:** dialogul „Nu a venit”, câmpurile taxelor din „Plăți și avans”, „Rambursare pe card” din istoric. Le face UI. Datele sunt în acțiuni: `feesMinor`, `online` pe rând, eroarea `stripe_failed`.
- **Rambursările la anularea unei vizite sau a unei serii:** se trimit prin job, în cel mult un minut, nu imediat. Avansul există doar pe programările simple, din pagina publică.
- **Locația pe interval** (`staff_weekly_hours.location_id`, regula „nu în două locații în același timp”): devine lot separat, după primul pachet (decizia fondatoarei, 02.12). Programul pe locație și zilele libere (BookingClosures) le face UI.

## Abateri

- **`booking-payments-actions.ts` aparține ecranului 5 (UI).** Am făcut doar adăugări: `online` pe rând, `feesMinor`, eroarea `stripe_failed`. De coordonat cu UI.
- **Taxele nu cer Stripe activ.** Fără avans, o taxă devine doar sold restant. Acceptat de fondatoare (02.12).
- **„Fără taxă” la „Nu a venit” rambursează avansul cu `booking:write`, nu doar cu `booking:admin`.** Acceptat de fondatoare (02.12), cu audit: cine a ales, ce a ales, taxa și suma rambursată. „Rambursează…” rămâne doar pentru owner și admin.
- **Nota echipei la „Rambursează…” nu se păstrează în rândul de așteptare.** Se scrie doar pe rambursarea programării, care se șterge la ștergerea GDPR. Dacă Stripe reușește, dar baza cade, jobul finalizează rambursarea fără notă.
- **Corectarea „Nu a venit” → „Încheiată”:** taxa rămâne scrisă, dar soldul se calculează din nou din preț. Starea decide ce se datorează.

- **`composite-fks.integration.test.ts`:** `appointment_fee.appointment_id`, `appointment_fee.client_id`, `stripe_refund.appointment_id`, `stripe_refund.payment_id`, `stripe_refund.refund_payment_id` adăugate în `UNTRIED` (fixture-ul nu are taxe și nici rambursări Stripe). Cheile lor sunt compuse, verificate de testul de catalog.

## DE VALIDAT TEHNIC

- **Rambursarea reușită la Stripe, dar nescrisă în bază** (de exemplu, o cădere între cele două):
  - jobul o reia cu aceeași cheie, iar Stripe întoarce aceeași rambursare;
  - pentru „Rambursează…”, rândul devine `failed` doar dacă Stripe a refuzat.
- **Rambursările făcute direct din dashboard-ul Stripe al salonului nu apar în EasyBook.** Ar cere webhook-ul `charge.refunded`. Propun un lot ulterior.

## Verificări (pe B.22b `42a2b99`)

| Comandă | Rezultat |
| --- | --- |
| `pnpm format:check` | verde |
| `pnpm lint` | verde |
| `pnpm typecheck` | verde |
| `pnpm test` | verde (`deposit-amount.test.ts` 7/7) |
| `pnpm i18n:check` | verde |
| `pnpm guards:verify` | verde |
| `pnpm brand:check` | verde |
| `pnpm build` | verde |
| `pnpm test:integration -- --only booking,billing` | booking 48/48 fișiere, 497/497 teste (inclusiv `fees-refunds.integration.test.ts`); billing 85 trecute, 3 sărite; garda de drift verde |

## Verificări 09.12 (după rebase pe `d76575d`, rulate pe vârful B.22d)

| Comandă | Rezultat |
|---|---|
| `pnpm format:check`, `lint`, `typecheck`, `test`, `build`, `i18n:check` | verzi |
| `pnpm test:integration -- --only booking,billing` | booking 51/51 fișiere, 520/520 teste; billing 85 trecute, 3 sărite; garda de drift verde |

## SHA-uri

PR #232 (bază `feat/b22b-booking-deposit`, #231). Toate pushed pe `origin/feat/b22c-booking-fees-refunds` (`git status -sb` fără „ahead”), după rebase pe `d76575d` (09.12):
- `4f01887` [SQL de revizuit] feat(booking): B.22c — rambursările avansului, taxele de anulare târzie și neprezentare
- `55075b6` test(booking): auditul alegerii „fără taxă”; raportul cu deciziile din 02.12
- `0367188` test(booking): legăturile taxelor și rambursărilor în UNTRIED; raportul după integrare
- `964e386` docs(booking): raportul B.22c — SHA-urile și PR #232
- `d4c8b3b` chore(booking): migrarea redenumită `20261208000002_booking_fees_refunds` (după B.10b și B.22b)
- commit-ul acestei secțiuni (doar raportul)
