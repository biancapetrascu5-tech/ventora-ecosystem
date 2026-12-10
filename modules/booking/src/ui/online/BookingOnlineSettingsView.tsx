'use client';

import { useTranslations } from 'next-intl';
import {
  Badge,
  Button,
  DataTable,
  FormField,
  Icon,
  Input,
  Notice,
  Sheet,
  SheetSection,
  StatusPill,
  Textarea,
  Toggle,
  type DataTableColumn,
} from '@ventora/ui';
import type { ScreenMode } from '../services/BookingServicesView';
import { useTableLabels } from '../services/texts';
import sv from '../services/services.module.css';
import s from './online.module.css';

/* BookingOnlineSettings (S146; Decision 7, screen 8) — EasyBook · Setări › „Rezervări online”: one
   screen for what the public page does. The page on / off (B.11d), its link, copy / preview / QR;
   the services shown online (bookable_online, „Cine îl face” S129); the deposit and the guarantee
   (B.22, read here, changed in „Plăți și avans”); until when the client moves / cancels (B.11d) and
   the free-cancellation window of Setări › General; the booking questions (B.12); the blocked
   clients and „Avans obligatoriu pentru «Risc ridicat»” (B.7b); the message after booking (B.11d).
   States: set up, on, off, read only (a member without booking:settings). Controlled: the page keeps
   the values; a section or an action without data / handler is not drawn (the gallery draws all). */

export type OnlineServiceRow = {
  id: string;
  name: string;
  /** „Toată echipa”, nobody (hidden online), or the names of the members who do it. */
  who: 'all' | 'none' | string;
  /** bookable_online */
  on: boolean;
};

/** The deposit and the guarantee, read from „Plăți și avans”. 'off': the deposit is turned off
   (PROPUS, not drawn in S146). A null card / fee: the row is not drawn (B.22c); the Notice about
   the fee goes with the fee. */
export type OnlineDeposit =
  | { kind: 'noStripe' }
  | { kind: 'off' }
  | { kind: 'rows'; services: string; amount: string; card: string | null; fee: string | null };

/** „Avans obligatoriu pentru «Risc ridicat»”: the switch, or the note is off (Setări › General). */
export type OnlineRisk = { kind: 'switch'; on: boolean } | { kind: 'noteOff' };

/** The first 3 steps of the setup guide (S140). */
export type OnlineSetupSteps = { business: boolean; services: boolean; team: boolean };

export type BookingOnlineSettingsViewProps = {
  mode: ScreenMode;
  /** The page is on (online_off_since null). */
  enabled: boolean;
  /** A member without booking:settings: everything disabled, no save bar. */
  readOnly?: boolean;
  /** Not set up yet: the steps of the guide, the switch disabled, the link hidden. */
  setup?: OnlineSetupSteps | null;
  /** The business's phone, in the help of the page off. */
  phone: string;
  /** „Rezervările online sunt oprite din {date}”, when off. */
  offSince?: string | null;
  /** The link shown (without https://). */
  link: string;
  onToggle?: (on: boolean) => void;
  onCopy?: () => void;
  onPreview?: () => void;
  /** „Descarcă codul QR” (absent → not drawn; the page saves an SVG, online-qr.ts). */
  onQr?: () => void;
  services: OnlineServiceRow[];
  onServiceToggle?: (id: string, on: boolean) => void;
  /** „Alege cine îl face” on a service nobody does. */
  onFixService?: (id: string) => void;
  deposit?: OnlineDeposit | null;
  onDeposit?: () => void;
  /** „Până cu câte ore înainte” (the field's text). */
  cutoff: string;
  cutoffError?: string | null;
  onCutoff?: (value: string) => void;
  freeCancelHours: number;
  /** „{n} întrebări active, la {m} servicii”. */
  questions?: { n: number; m: number } | null;
  onQuestions?: () => void;
  blocked: number;
  onBlocked?: () => void;
  risk?: OnlineRisk | null;
  onRisk?: (on: boolean) => void;
  message: string;
  messageError?: string | null;
  onMessage?: (value: string) => void;
  /** „Ai schimbări nesalvate”. */
  dirty?: boolean;
  busy?: boolean;
  onSave?: () => void;
  /** A Notice above the sections („Nu am putut salva…”). */
  error?: string | null;
};

export const ONLINE_MESSAGE_MAX = 300;

export function BookingOnlineSettingsView(p: BookingOnlineSettingsViewProps) {
  const t = useTranslations('booking.online');
  const pay = useTranslations('booking.payments');
  const labels = useTableLabels();
  const mob = p.mode === 'mobile';
  const ro = !!p.readOnly;
  const setup = !!p.setup;
  const off = !p.enabled && !setup;
  const dis = ro || setup;

  const pill = setup ? (
    <StatusPill tone="neutral" icon="clock">
      {t('st.setup')}
    </StatusPill>
  ) : off ? (
    <StatusPill tone="neutral" icon="circle-x">
      {t('st.off')}
    </StatusPill>
  ) : (
    <StatusPill tone="done" icon="check">
      {t('st.on')}
    </StatusPill>
  );

  const shown = p.services.filter((r) => r.on && r.who !== 'none').length;
  const hidden = p.services.filter((r) => r.who === 'none');
  const columns: DataTableColumn<OnlineServiceRow>[] = [
    { key: 'name', header: t('svc.col.service'), primary: true },
    {
      key: 'who',
      header: t('svc.col.who'),
      secondary: true,
      render: (r) =>
        r.who === 'all' ? (
          t('svc.all')
        ) : r.who === 'none' ? (
          <span className="muted">{t('svc.nobody')}</span>
        ) : (
          r.who
        ),
    },
    {
      key: 'on',
      header: t('svc.col.online'),
      trailing: true,
      render: (r) =>
        r.who === 'none' ? (
          <span className={`${s.row} ${s.end}`}>
            <Badge tone="neutral">{t('svc.hidden')}</Badge>
            {dis || mob || !p.onFixService ? null : (
              <Button size="sm" variant="quiet" onPress={() => p.onFixService?.(r.id)}>
                {t('svc.fix')}
              </Button>
            )}
          </span>
        ) : (
          <span className={`${s.row} ${s.end}`}>
            {r.on ? null : <span className="caption muted">{t('svc.off')}</span>}
            <Toggle
              aria-label={t('svc.col.online')}
              isSelected={r.on}
              isDisabled={dis}
              onChange={(on) => p.onServiceToggle?.(r.id, on)}
            />
          </span>
        ),
    },
  ];

  const countLine =
    t('svc.count', { n: shown, total: p.services.length }) +
    (hidden.length > 0 ? ` · ${t('svc.hiddenWhy')}: ${hidden.map((r) => r.name).join(', ')}` : '');

  return (
    <div className={`${sv.body} ${mob ? sv.m : ''}`}>
      {ro ? (
        <Notice className={sv.notice} tone="neutral" icon="eye" title={t('ro.title')}>
          {t('ro.body')}
        </Notice>
      ) : null}
      {p.error ? (
        <Notice className={sv.notice} tone="danger" icon="circle-alert" title={p.error} />
      ) : null}
      {p.setup ? <SetupSheet mode={p.mode} steps={p.setup} /> : null}
      <Sheet>
        <SheetSection title={t('page.title')} actions={pill}>
          <div className={s.stack}>
            <Toggle
              isSelected={!off && !setup}
              isDisabled={dis}
              description={
                setup
                  ? t('page.setupHelp')
                  : off
                    ? t('page.offHelp', { phone: p.phone })
                    : t('page.onHelp')
              }
              onChange={(on) => p.onToggle?.(on)}
            >
              {t('page.toggle')}
            </Toggle>
            {off && p.offSince ? (
              <Notice className={sv.notice} tone="attention" icon="info">
                {t('page.offNotice', { date: p.offSince })}
              </Notice>
            ) : null}
            {setup ? null : (
              <FormField label={t('page.link')}>
                <div className={`${s.row} ${mob ? '' : s.nowrap}`}>
                  <div className={s.link}>
                    <Input readOnly value={p.link} icon="globe" aria-label={t('page.link')} />
                  </div>
                  <Button variant="secondary" icon="copy" onPress={p.onCopy}>
                    {t('page.copy')}
                  </Button>
                  <Button variant="quiet" icon="external-link" onPress={p.onPreview}>
                    {t('page.preview')}
                  </Button>
                </div>
              </FormField>
            )}
            {setup || !p.onQr ? null : (
              <div className={s.row}>
                <Button size="sm" variant="secondary" icon="qr-code" onPress={p.onQr}>
                  {t('page.qr')}
                </Button>
                <span className="caption muted">{t('page.qrHelp')}</span>
              </div>
            )}
          </div>
        </SheetSection>
        <SheetSection title={t('svc.title')} description={t('svc.lead')}>
          <div className={s.stack}>
            <DataTable
              caption={t('svc.title')}
              columns={columns}
              rows={p.services}
              labels={labels}
            />
            <p className={`body-small ${sv.xline}`}>
              <Icon icon="eye-off" size={16} />
              {countLine}
            </p>
          </div>
        </SheetSection>
        {setup || !p.deposit ? null : (
          <SheetSection
            title={t('dep.title')}
            description={t('dep.lead')}
            actions={
              mob || dis || !p.onDeposit ? undefined : (
                <Button size="sm" variant="quiet" iconEnd="arrow-right" onPress={p.onDeposit}>
                  {t('dep.edit')}
                </Button>
              )
            }
          >
            <div className={s.stack}>
              {p.deposit.kind === 'noStripe' || p.deposit.kind === 'off' ? (
                <Notice className={sv.notice} tone="neutral" icon="info">
                  {t(p.deposit.kind === 'off' ? 'dep.off' : 'dep.noStripe')}
                </Notice>
              ) : (
                <>
                  <dl className={s.kv}>
                    <dt className="caption">{t('dep.services')}</dt>
                    <dd className="body">{p.deposit.services}</dd>
                    <dt className="caption">{t('dep.amount')}</dt>
                    <dd className="body">{p.deposit.amount}</dd>
                    {p.deposit.card ? (
                      <>
                        <dt className="caption">{t('dep.card')}</dt>
                        <dd className="body">{p.deposit.card}</dd>
                      </>
                    ) : null}
                    {p.deposit.fee ? (
                      <>
                        <dt className="caption">{t('dep.fee')}</dt>
                        <dd className="body">{p.deposit.fee}</dd>
                      </>
                    ) : null}
                  </dl>
                  {p.deposit.fee ? (
                    <Notice className={sv.notice} tone="neutral" icon="info">
                      {t('dep.feeNever')}
                    </Notice>
                  ) : null}
                </>
              )}
              {mob && !dis && p.onDeposit ? (
                <Button variant="quiet" iconEnd="arrow-right" block onPress={p.onDeposit}>
                  {t('dep.edit')}
                </Button>
              ) : null}
            </div>
          </SheetSection>
        )}
        {setup ? null : (
          <SheetSection title={t('chg.title')} description={t('chg.lead')}>
            <div className={s.stack}>
              <div className={sv.narrow}>
                <FormField
                  label={t('chg.until')}
                  hint={p.cutoffError ? undefined : t('chg.untilHelp')}
                  error={p.cutoffError ?? undefined}
                >
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={72}
                    value={p.cutoff}
                    disabled={dis}
                    isInvalid={!!p.cutoffError}
                    onChange={(ev) => p.onCutoff?.(ev.target.value)}
                    suffix={<span className="body-small muted">{t('chg.hours')}</span>}
                  />
                </FormField>
              </div>
              <dl className={s.kv}>
                <dt className="caption">{t('chg.moves')}</dt>
                <dd className="body">{t('chg.movesV')}</dd>
                <dt className="caption">{t('chg.free')}</dt>
                <dd className="body">{t('chg.freeV', { hours: p.freeCancelHours })}</dd>
              </dl>
            </div>
          </SheetSection>
        )}
        {setup || !p.questions ? null : (
          <SheetSection
            title={t('q.title')}
            description={t('q.lead', { n: p.questions.n, m: p.questions.m })}
            actions={
              p.onQuestions ? (
                <Button size="sm" variant="secondary" iconEnd="arrow-right" onPress={p.onQuestions}>
                  {t('q.open')}
                </Button>
              ) : undefined
            }
          />
        )}
        {setup ? null : (
          <SheetSection title={t('blk.title')}>
            <div className={s.stack}>
              {/* preview.html draws Icon "ban", which the system has not: nothing is drawn */}
              <div className={s.lock}>
                <div className={s.grow}>
                  <p className="body-strong">{t('blk.blocked')}</p>
                  <p className="body-small muted">
                    {`${t('blk.blockedHelp')} · ${t('blk.count', { n: p.blocked })}`}
                  </p>
                </div>
                {p.onBlocked ? (
                  <Button size="sm" variant="quiet" onPress={p.onBlocked}>
                    {t('blk.list')}
                  </Button>
                ) : null}
              </div>
              {p.risk?.kind === 'switch' ? (
                <Toggle
                  isSelected={p.risk.on}
                  isDisabled={dis}
                  description={t('blk.riskHelp')}
                  onChange={(on) => p.onRisk?.(on)}
                >
                  {t('blk.risk')}
                </Toggle>
              ) : p.risk?.kind === 'noteOff' ? (
                <p className={`body-small ${sv.xline}`}>
                  <Icon icon="info" size={16} />
                  {t('blk.riskOff')}
                </p>
              ) : null}
            </div>
          </SheetSection>
        )}
        {setup ? null : (
          <SheetSection title={t('msg.title')} description={t('msg.lead')}>
            <FormField
              label={t('msg.label')}
              hint={
                p.messageError
                  ? undefined
                  : `${t('msg.help')} ${t('msg.count', { n: [...p.message].length })}`
              }
              error={p.messageError ?? undefined}
            >
              <Textarea
                rows={3}
                disabled={dis}
                value={p.message}
                isInvalid={!!p.messageError}
                onChange={(ev) => p.onMessage?.(ev.target.value)}
              />
            </FormField>
          </SheetSection>
        )}
      </Sheet>
      {ro || setup ? null : (
        <div className={`${s.save} ${mob ? s.m : ''}`}>
          <span className="caption muted">{p.dirty ? pay('unsaved') : ''}</span>
          <Button
            variant="primary"
            icon="check"
            isPending={p.busy}
            isDisabled={!p.dirty}
            onPress={p.onSave}
          >
            {pay('save')}
          </Button>
        </div>
      )}
    </div>
  );
}

function SetupSheet({ mode, steps }: { mode: ScreenMode; steps: OnlineSetupSteps }) {
  const t = useTranslations('booking.online');
  const mob = mode === 'mobile';
  const items: [keyof OnlineSetupSteps, boolean][] = [
    ['business', steps.business],
    ['services', steps.services],
    ['team', steps.team],
  ];
  return (
    <Sheet>
      <SheetSection
        title={t('setup.title')}
        description={t('setup.body')}
        actions={
          mob ? undefined : (
            <Button size="sm" variant="primary" icon="list">
              {t('setup.action')}
            </Button>
          )
        }
      >
        <ul className={s.steps}>
          {items.map(([id, done]) => (
            <li key={id}>
              <Icon icon={done ? 'circle-check' : 'clock'} size={16} />
              <span className={`body-strong ${s.step}`}>{t(`setup.step.${id}`)}</span>
              <Badge tone="neutral">{t(done ? 'setup.done' : 'setup.todo')}</Badge>
            </li>
          ))}
        </ul>
        {mob ? (
          <Button variant="primary" icon="list" block>
            {t('setup.action')}
          </Button>
        ) : null}
      </SheetSection>
    </Sheet>
  );
}
