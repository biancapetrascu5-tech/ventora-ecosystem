# Reparație: datele testelor booking, calculate față de ziua de azi

**Branch:** `fix/booking-test-dates`, din `main` `e4b76a1`.
**Status:** PROPUS.

## De ce

Pe 08.12.2026, CI-ul de pe `main` (merge #233) a picat pe booking cu 9 teste: availability, classes, packages, series, visits.

Cauza: testele foloseau zile fixe din decembrie 2026 (`2026-12-07` …), care azi sunt în trecut. Programările în trecut nu se mai pot anula, muta sau marca.

Un an fix nu ajunge. „Primul loc liber” caută doar 62 de zile înainte, iar un pachet poate începe cel mult peste 365 de zile. Am încercat 2037 (același calendar): au picat 12 teste.

## Decizia

Fondatoarea a aprobat pe 08.12: datele se calculează față de ziua de azi, în toate testele booking, înaintea lui B.22d.

## Lista de bifat

| Punct | Fișier | Test |
| --- | --- | --- |
| Helper comun pentru date | `modules/booking/src/__tests__/support/when.ts` | — |
| Ce oferă helperul | `grid(ziuaDeLuni)` dă `D(n)`, `at(n, hh:mm)` și `iso(n, hh:mm)`: ziua de luni a grilei e la o săptămână sau mai mult de azi, iar zilele săptămânii rămân cele din grila veche. Mai sunt `addDays`, `addMonths`, `today` și `nextTimeChanges` (următoarea trecere la ora de vară și înapoi). Ora locală din București se calculează cu decalajul real (+02:00 / +03:00) | toate testele de mai jos |
| Grilele lunare fixe (`dec`, `jan`, `feb`, `mar`, `may`, `jun`) înlocuite cu `grid()` | availability, appointments, appointments-quota, appointment-resources, classes, clients, packages, reports, series, staff, staff-service-terms, staff-services, visits, waitlist (`*.integration.test.ts`) | aceleași |
| Instantele așteptate (`'2026-12-07T07:00:00.000Z'`) devin `iso(7, '09:00')` | aceleași | aceleași |
| Testele orei de vară folosesc următoarea schimbare, nu martie / octombrie 2027 | `availability.integration.test.ts` („the change of hour”), `appointments.integration.test.ts` („summer time”) | aceleași |
| Pachetele: valabilitatea de o lună e calculată ca în baza de date (`+1 lună − 1 zi`); prelungirile se calculează față de ea | `packages.integration.test.ts` (`UNTIL`) | „paid at the salon …”, „D-9e-2 …”, „erase_client …” |

## Ce rămâne fix, intenționat

- **Zilele din trecut,** de exemplu `2026-11-02` („a date in the past has nothing”), programările trecute din appointments și appointments-quota, și verificările din staff (noiembrie 2026, ora de vară din martie / octombrie 2026). Rămân în trecut pentru totdeauna.
- **Datele care se resping oricum:** `2026-02-30`, intervalul `2026-01-01`–`2027-01-02` (prea lung) și INSERT-ul refuzat de trigger din staff.
- **Regula seriilor** (`seriesDates`, funcție pură, nu depinde de azi) și testele unitare de formatare: au „now” fix în cod.
- **„next” din staff** (`2030-02` / `2030-03`): viitor îndepărtat.
- **`booking.integration.test.ts`** (`RANGE`): verifică doar accesul, nu depinde de dată.

## Abateri

- Am adăugat `nextTimeChanges()` pentru testele orei de vară. Altfel, „martie 2027” ar fi picat din nou în aprilie 2027.

## Verificări

| Comandă | Rezultat |
| --- | --- |
| `pnpm format:check` | verde |
| `pnpm lint` | verde |
| `pnpm typecheck` | verde |
| `pnpm test` | verde |
| `pnpm i18n:check` | verde |
| `pnpm build` | verde |
| `pnpm test:integration -- --only booking` (09.12) | exit 0 — 47 fișiere, 477 teste trecute, 0 picate; garda de drift verde pe toate schemele |

## SHA-uri

- `348761c` — test(booking): datele testelor calculate față de ziua de azi — pushed pe `fix/booking-test-dates`.
- Commit-ul raportului: vezi `git log` pe ramură (pushed).
