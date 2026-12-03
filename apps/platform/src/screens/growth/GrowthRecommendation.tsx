'use client';

import { useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { AppTile, GrowthSlot, RecommendationCard, Toast, type AccessState } from '@ventora/ui';
import type { GrowthSlotView } from '@/server/growth-slot';
import { growthInteraction } from '@/server/growth-actions';
import { useAppTileLabels } from '../labels';
import { GrowthUpgrade } from './GrowthUpgrade';
import { ReportDialog } from './ReportDialog';
import { useCostLine } from './cost';
import styles from './growth.module.css';

/*
 * Lotul 5.9a — o recomandare Growth într-un slot (GrowthSlot): gol = nimic desenat.
 *   - „Nu mă interesează” → recomandarea dispare, Toast „Am înțeles, nu-ți mai arătăm asta.” cu
 *     „Anulează” (anularea șterge suprimarea);
 *   - „Amintește-mi mai târziu” → „Bine, îți amintim peste o săptămână / o lună.” cu „Anulează”;
 *   - acțiunea principală nu activează nimic: deschide UpgradeDialog la `options` (GrowthUpgrade,
 *     5.9c), iar plata are pasul ei de confirmare (D-GRW-10);
 *   - pentru membru: doar „Recomandă aplicația”, niciodată o ofertă de cumpărare (P21);
 *   - S149 · „Nu e relevant pentru mine” (doar proprietarul, recomandare proactivă, pe card):
 *     confirmarea cu motiv opțional, apoi recomandarea dispare și apare mulțumirea (fără
 *     „Anulează”: raportul a plecat la Founder).
 */

const key = () => crypto.randomUUID();

type Hidden = { kind: 'dismiss' | 'snooze' | 'report'; period?: 'week' | 'month' } | null;

function useGrowthGestures(view: GrowthSlotView) {
  const [hidden, setHidden] = useState<Hidden>(null);
  const [toast, setToast] = useState(false);
  const busy = useRef(false);

  const send = (
    kind: 'click' | 'dismiss' | 'snooze' | 'recommend' | 'undo' | 'complaint',
    snooze?: 'week' | 'month',
    note?: string,
  ) =>
    growthInteraction({
      contentId: view.contentId,
      kind,
      key: key(),
      ...(snooze ? { snooze } : {}),
      ...(note ? { note } : {}),
    });
  // one key per report: a retry after an error is the same gesture
  const reportKey = useRef(key());

  return {
    hidden,
    toast,
    closeToast: () => setToast(false),
    dismiss: () => {
      setHidden({ kind: 'dismiss' });
      setToast(true);
      void send('dismiss');
    },
    snooze: (period: 'week' | 'month') => {
      setHidden({ kind: 'snooze', period });
      setToast(true);
      void send('snooze', period);
    },
    undo: async () => {
      if (busy.current) return;
      busy.current = true;
      setToast(false);
      const r = await send('undo');
      busy.current = false;
      if (r.ok) setHidden(null);
    },
    report: async (note: string) => {
      const r = await growthInteraction({
        contentId: view.contentId,
        kind: 'complaint',
        key: reportKey.current,
        ...(note ? { note } : {}),
      });
      if (r.ok) {
        setHidden({ kind: 'report' });
        setToast(true);
      }
      return r.ok;
    },
    click: () => void send('click'),
    recommend: () => send('recommend'),
  };
}

function GestureToast({
  hidden,
  onUndo,
  onClose,
}: {
  hidden: NonNullable<Hidden>;
  onUndo: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('hub.growth.toast');
  const report = useTranslations('hub.growth.report');
  const toastT = useTranslations('toast');
  if (hidden.kind === 'report') {
    return (
      <div className={styles.toast}>
        <Toast
          tone="done"
          title={report('thanks')}
          description={report('thanksBody')}
          onDismiss={onClose}
          dismissLabel={toastT('close')}
        />
      </div>
    );
  }
  return (
    <div className={styles.toast}>
      <Toast
        tone="done"
        title={
          hidden.kind === 'dismiss'
            ? t('dismissed')
            : hidden.period === 'month'
              ? t('snoozedMonth')
              : t('snoozedWeek')
        }
        onUndo={onUndo}
        undoLabel={toastT('undo')}
        onDismiss={onClose}
        dismissLabel={toastT('close')}
      />
    </div>
  );
}

export interface GrowthRecommendationProps {
  view: GrowthSlotView | null;
  /** Rolul Hub al persoanei: owner / admin decid, ceilalți recomandă. */
  role: string;
  /** Cine decide (proprietarul), pentru membru. */
  decider?: string | null;
  /**
   * După „Continuă” din UpgradeDialog (5.9c): predă fluxului existent, care are confirmarea și
   * plata lui (pagina aplicației, PurchaseDialog, cererea de abonament). Nu cumpără nimic.
   */
  onContinue: (view: GrowthSlotView) => void;
  /** `row`: pe rândul aplicației din „Alte aplicații” (AppTile); `card`: RecommendationCard. */
  layout?: 'row' | 'card';
  /** Starea aplicației pe rând (AppTile). */
  access?: AccessState;
  /** Clasa AppTile-ului pe rând (stilurile ecranului gazdă). */
  tileClassName?: string;
  className?: string;
}

export function GrowthRecommendation(props: GrowthRecommendationProps) {
  if (!props.view) return null;
  return <GrowthRecommendationInner {...props} view={props.view} />;
}

function GrowthRecommendationInner({
  view,
  role,
  decider,
  onContinue,
  layout = 'card',
  access = 'notInPlan',
  tileClassName,
  className,
}: GrowthRecommendationProps & { view: GrowthSlotView }) {
  const t = useTranslations('hub.growth');
  const pay = useTranslations('pay');
  const tileLabels = useAppTileLabels();
  const cost = useCostLine(view);
  const g = useGrowthGestures(view);
  const [recommended, setRecommended] = useState(false);
  const member = view.audience === 'member' || !(role === 'owner' || role === 'admin');

  const [upgrade, setUpgrade] = useState(false);
  const [reporting, setReporting] = useState(false);
  // S149: only the owner (not the admins) reports; the server checks the role again
  const onReport = view.proactive && role === 'owner' ? () => setReporting(true) : undefined;
  const open = () => {
    g.click();
    setUpgrade(true);
  };
  const remind = view.proactive ? g.snooze : undefined;
  const dismiss = view.proactive ? g.dismiss : undefined;

  let content: ReactNode = null;
  if (!g.hidden) {
    content =
      layout === 'row' && view.app ? (
        <AppTile
          app={view.app}
          access={access}
          layout="row"
          className={tileClassName}
          recommendation={{ reason: view.body, ...(member ? {} : { cost }) }}
          onDetails={open}
          onDismiss={dismiss}
          onRemindLater={remind}
          labels={tileLabels}
        />
      ) : (
        <RecommendationCard
          app={view.app ?? undefined}
          title={view.title}
          benefit={view.body}
          cost={member ? undefined : cost}
          role={member ? 'member' : 'owner'}
          actionLabel={
            member
              ? undefined
              : view.cost.trial
                ? t('actions.tryFree', { days: view.cost.trial.days })
                : t('actions.seeOptions')
          }
          actionIcon={member ? undefined : 'arrow-right'}
          onAction={member ? undefined : open}
          decider={member ? (decider ?? undefined) : undefined}
          onRecommend={
            member
              ? async () => {
                  const r = await g.recommend();
                  if (r.ok) setRecommended(true);
                }
              : undefined
          }
          recommended={recommended}
          status={recommended ? 'pending' : undefined}
          proactive={view.proactive}
          onDismiss={dismiss}
          onRemindLater={remind}
          onReport={onReport}
          labels={{
            recommendation: pay('recommendation'),
            recommendSend: t('actions.recommendApp'),
            decides: (who) => pay('decides', { who }),
            recommendSent: (who) => pay('recommendSent', { who }),
            recoActivated: t('status.activated'),
            recoDeclined: t('status.declined'),
            recoPending: t('status.pending'),
            remind: { ...tileLabels.remind, reportIrrelevant: t('report.menu') },
          }}
        />
      );
  }

  return (
    <>
      <GrowthSlot label={pay('recommendation')} className={className}>
        {content}
      </GrowthSlot>
      {upgrade && (
        <GrowthUpgrade
          view={view}
          owner={role === 'owner'}
          decider={decider}
          onContinue={onContinue}
          onClose={() => setUpgrade(false)}
        />
      )}
      {reporting && (
        <ReportDialog
          onClose={() => setReporting(false)}
          onSubmit={async (note) => {
            const ok = await g.report(note);
            if (ok) setReporting(false);
            return ok;
          }}
        />
      )}
      {g.toast && g.hidden && (
        <GestureToast hidden={g.hidden} onUndo={() => void g.undo()} onClose={g.closeToast} />
      )}
    </>
  );
}
