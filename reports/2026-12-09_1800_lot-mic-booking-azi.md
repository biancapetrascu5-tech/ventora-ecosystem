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

- **`booking.limit.dialog`** (din `BOOKING.md` §B.35): nu-l declar. Niciun cod nu îl citește, iar dialogul de limită folosește `hub.limit.dialog`. Un slot declarat fără cititor ar apărea în Founder ca slot gol. NECESITĂ DECIZIE dacă îl vrem acum.

## DE VALIDAT TEHNIC

- **Din ce mediu vine 404-ul.** Din cod reiese că vine de pe preview-uri. Dacă staging rulează ca preview Vercel și are un mediu de ramură Inngest, setăm `INNGEST_ENV` acolo ca să rămână trezirea; fără el, pe staging livrează doar cron-ul (rar, `JOBS_SCHEDULE=quiet`).
- **Slotul pe staging/producție:** apare după următoarea rulare a `sync-growth-registry` la deploy (scrie rândul în `growth.placement`). Apoi, din Founder, o campanie trebuie legată de slot.

## Verificări

| Comandă | Rezultat |
| --- | --- |
| `pnpm format:check`, `lint`, `typecheck`, `test`, `i18n:check`, `guards:verify` | verzi |
| `pnpm build` | de rulat, la rândul meu la Docker |
| `pnpm test:integration -- --only growth,integrations,booking` | de rulat, la rândul meu la Docker (atinge `core/` și `modules/`) |

## SHA-uri

De completat la push.
