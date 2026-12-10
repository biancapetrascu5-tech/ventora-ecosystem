# Lot B.22d: e-mailurile avansului („Am primit avansul”, „ora s-a eliberat”, „rambursat”)

**Branch:** `feat/b22d-booking-deposit-emails`, construit peste B.22c (PR #232) și B.22b (PR #231), pe `main` `841f313`. După îmbinarea lor fac rebase pe `main`.
**Status:** PROPUS.

## Deciziile pe care se sprijină

- **Fondatoarea, 02.12.2026:** e-mailurile avansului, al orei eliberate și al rambursării se fac în B.22d, imediat după B.22c, în primul pachet.
- **Fondatoarea, 03.12.2026:** în „Am primit avansul”, un link de text „Vezi chitanța” sub sumă; butonul rămâne „Modificați sau anulați programarea”. „Ora s-a eliberat” rămâne cu textele din `BookingDeposit` (fondatoarea îl trece la design).
- **Designul:**
  - `BookingClientEmails` (S116 g): „5 · Avansul primit” (suma, cardul, restul de plată, chitanța Stripe, linkul clientului) și „6 · Avansul rambursat” (suma, cardul, 5–10 zile lucrătoare, „Faceți o programare nouă”);
  - `BookingDeposit` (S116 b): starea „expired” („Timpul pentru plată a expirat”, „Nu s-a retras niciun ban, iar ora nu mai e rezervată. Puteți alege din nou.”).
- **Regulile cozii B.13 / B.14:** un rând pe eveniment (cheia unică), trimis cel mult o dată, verificat din nou înainte de trimitere; fără date personale în rând.

## Lista de bifat

| Punct | Fișier | Test |
| --- | --- | --- |
| Trei tipuri noi în coada de e-mailuri: `deposit_paid`, `deposit_expired`, `deposit_refunded` | migrarea `20261208000003_booking_deposit_emails` (doar CHECK-ul pe `kind`) | `fees-refunds.integration.test.ts` „B.22d — the deposit e-mails” (rândurile din `client_message`) |
| Puse în coadă de tranzacția care face evenimentul, nu de scanare; o singură dată (cheia unică) | `client-emails.ts` (`queueDepositEmail`); `deposits.ts` (`confirmPaid`, `expireAppointment`, `settleDue`); `refunds.ts` (`sendRefund`) | aceleași teste; jobul rulat de două ori → un singur e-mail |
| „Am primit avansul”: suma, cardul („Visa ···· 4242”), „De plătit la salon” (doar la preț fix și dacă rămâne ceva), blocul programării, linia de anulare gratuită, linkul clientului | `client-emails.ts` (`clientEmailParts`, `deposit_paid`) | „paid → „Am primit avansul” …”; `deposit-emails.test.ts` (6 limbi) |
| „Am primit avansul” ține locul confirmării: un singur e-mail, nu două | `client-emails.ts` (`schedule`: confirmarea sare peste programarea cu `deposit_paid`; `stale`: `deposit_paid`) | „paid → …” (fără „Programarea e confirmată”) |
| „Avansul a fost rambursat”: suma rambursată (integrală sau parțială), cardul și ultimele 4 cifre în text; „Faceți o programare nouă” | `client-emails.ts` (`deposit_refunded`) | „the salon cancels → …”, „a partial refund …”; `deposit-emails.test.ts` |
| Rambursările acoperite: anularea salonului / a clientului, diferența peste taxă, „Nu a venit” fără taxă, „Rambursează…” (B.22c, coada `stripe_refund`) și avansul plătit după expirare (B.22b) | `refunds.ts`, `deposits.ts` | „the salon cancels …”, „a partial refund …”, „not paid in time … paid later …” |
| „Timpul pentru plată a expirat”: serviciul, ora, locul; „Alegeți altă oră” → pagina de rezervare | `client-emails.ts` (`deposit_expired`), `deposits.ts` (`expireAppointment`) | „not paid in time …”; `deposit-emails.test.ts` |
| „Vezi chitanța Stripe”: link de text sub sumă, în „Am primit avansul”; butonul rămâne linkul clientului; fără chitanță de la Stripe → fără link | `core/notifications/src/templates/layout.ts` (`lead` acceptă un link de text), `client-emails.ts` (`receipt`) | `deposit-emails.test.ts` (ordinea: sub sumă, înaintea cardului; HTML-ul are linkul); „paid → …” |
| Cardul și chitanța citite din Stripe la trimitere, nestocate; Stripe căzut → e-mailul pleacă fără ele (textul fără cifre) | `core/billing/src/stripe-connect.ts` (`depositPayment`, `cardBrandName`), `client-emails.ts` (`paymentOf`) | „the salon cancels → … without it when Stripe fails” |
| Textele în cele 6 limbi | `packages/i18n/messages/{ro,en,fr,es,de,it}.json` (`email.booking.k.amount/card/rest`, `paid`, `refunded`, `expired`), `core/notifications/src/templates/messages.ts` (tipul) | `pnpm i18n:check`; `deposit-emails.test.ts` (toate variabilele completate, 6 limbi) |
| Nu se numără în `messaging.email`, ca toate e-mailurile care nu se pot opri | `client-emails.ts` (`COUNTED` neschimbat) | — |

## NEFĂCUT

- **Rândurile despre avans din e-mailurile de anulare și din reamintire** (`cancelClient.refund`, `cancelSalon.refund`, `reminder.late` din design). Clientul primește deja „Avansul a fost rambursat” când banii pleacă. Le pot adăuga într-un lot următor.
- **Intrări în editorul de texte (B.14b) pentru cele trei e-mailuri.** Designul editorului (S127) nu le are. Folosesc textele Ventora.
- **Ecranele:** nimic nou pentru UI.

## Abateri

- **„Ora s-a eliberat” nu are e-mail desenat.** Am folosit textele desenate ale ecranului „expired” din `BookingDeposit`, în șablonul comun al e-mailurilor, și butonul „Alegeți altă oră” din „Anularea, de salon”. Fondatoarea a confirmat textele (03.12) și îl trece la design.
- **Text nou, nedesenat: `email.booking.refunded.leadNoCard`.** E textul desenat fără „···· {last4}”, folosit doar când Stripe nu dă cardul. Îl scriu în cele 6 limbi. PROPUS.
- **Plata eșuată (`async_payment_failed`) primește tot „Timpul pentru plată a expirat”.** Programarea se anulează pe același drum ca expirarea. Textul („Nu s-a retras niciun ban”) rămâne adevărat.
- **Linkul clientului e butonul principal din „Am primit avansul”, iar chitanța e un link de text sub sumă** (decizia fondatoarei, 03.12). În design era invers.
- **Șablonul comun (`core/notifications`) acceptă acum un link de text în corpul e-mailului** (`lead`: `{ text, href }`). Celelalte e-mailuri nu se schimbă.

## DE VALIDAT TEHNIC

- **Cardul se citește din Stripe la fiecare e-mail** (`paymentIntents.retrieve` cu `latest_charge`, pe contul salonului: cardul și `receipt_url`). Un apel pe e-mail, doar pentru plățile online.

## Verificări

| Comandă | Rezultat |
| --- | --- |
| `pnpm format:check` | verde |
| `pnpm lint` | verde |
| `pnpm typecheck` | verde |
| `pnpm test` | verde (`deposit-emails.test.ts` 8/8) |
| `pnpm i18n:check` | verde |
| `pnpm guards:verify` | verde |
| `pnpm brand:check` | verde |
| `pnpm build` | verde |
| `pnpm test:integration -- --only booking,billing` (09.12, după rebase pe `main` `d76575d`, cu reparația datelor #234) | verde: booking 51/51 fișiere, 520/520 teste; billing 85 trecute, 3 sărite; garda de drift verde |
| `notifications` (02.12) | 12/12 |

## SHA-uri

PR „[SQL de revizuit] B.22d” (bază `feat/b22c-booking-fees-refunds`, #232). Pushed pe `origin/feat/b22d-booking-deposit-emails` (`git status -sb` fără „ahead”):
- `b8421d0` [SQL de revizuit] feat(booking): B.22d — e-mailurile avansului; migrarea `20261208000003_booking_deposit_emails`
- commit-ul acestei secțiuni (doar raportul)
