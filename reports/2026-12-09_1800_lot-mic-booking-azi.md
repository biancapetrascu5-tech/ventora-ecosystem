# Lot mic: /booking/today — avertismentul pg, Inngest 404, slotul `booking.today.aside`

**Branch:** `fix/booking-today-small`, pe `main` `526339e` (după #231).
**Status:** PROPUS. Fără migrări, fără pachete noi.

## Lista de bifat

| Punct | Fișier | Test |
| --- | --- | --- |
| Avertismentul pg „client.query() when the client is already executing a query” pe /booking/today: `readGrowthSlot` → `readCatalog` (6 interogări) și `readPersonState` (5) le porneau în `Promise.all` pe aceeași conexiune. Acum rulează una după alta (`inOrder`); pe o conexiune pg le punea oricum la coadă, deci timpul nu se schimbă | `core/growth/src/service.ts` | testele Growth existente (`growth-service`, `growth-signals`, `growth-autostop*`, `founder-notifications` — integrare) |
| Inngest „404 Branch environment does not exist” la trezirea outbox-ului: pe Vercel, SDK-ul trimite numele ramurii (`VERCEL_GIT_COMMIT_REF`) ca mediu Inngest. Pe un preview fără `INNGEST_ENV` trezirea nu mai pornește; producția și local, ca înainte; cron-ul de siguranță livrează oricum | `core/integrations/src/jobs/outbox-wake.ts` (`outboxWakeEnabled`), `apps/platform/instrumentation.ts` | `jobs.test.ts` „outboxWakeEnabled: where the wake-up is sent” |
| Slotul `booking.today.aside` lipsea din manifestul EasyBook (găsit de F5): sincronizarea de la deploy (`scripts/sync-growth-registry.ts`) nu-l scria în `growth.placement`, deci recomandarea de pe „Azi” nu apărea. Declarat: `card`, necritic, nu e cerut de utilizator; `growthSignals: []` | `modules/booking/src/manifest.ts` | `manifest.test.ts` „booking manifest — Growth slots” (și `validateManifestGrowth` fără erori) |

## NEFĂCUT

- **`booking.limit.dialog`** (din `BOOKING.md` §B.35): nu-l declar. Niciun cod nu îl citește, iar dialogul de limită folosește `hub.limit.dialog`. Un slot declarat fără cititor ar apărea în Founder ca slot gol. **Decizia fondatoarei (09.12): nu se declară.**

## DE VALIDAT TEHNIC

- **Preview (decizia fondatoarei, 09.12):** pe preview rămâne doar cron-ul, fără `INNGEST_ENV`.
- **Slotul pe staging/producție:** apare după următoarea rulare a `sync-growth-registry` la deploy (scrie rândul în `growth.placement`). Apoi, din Founder, o campanie trebuie legată de slot.

## Verificări

| Comandă | Rezultat |
| --- | --- |
| `pnpm format:check`, `lint`, `typecheck`, `test`, `i18n:check`, `guards:verify` | verzi |
| `pnpm build` | verde |
| `pnpm test:integration -- --only growth,integrations,booking` | exit 0: integrations 2/2 fișiere, 14 teste; booking 49/49, 492 teste; growth 7/7, 65 teste; garda de drift verde |

## SHA-uri

Pushed pe `origin/fix/booking-today-small` (`git status -sb` fără „ahead”):
- `02db6b7` fix(booking): /booking/today — interogările Growth una după alta, trezirea outbox-ului pe preview, slotul `booking.today.aside`
- commit-ul acestei secțiuni (doar raportul)
