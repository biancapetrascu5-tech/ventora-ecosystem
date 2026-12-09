import type { IconName } from '@ventora/ui';
import type {
  Automation,
  AutomationCode,
  AutomationRun,
  AutomationRunResult,
} from '../../server/automations';

export type { AutomationCode, AutomationRunResult };

export type ScreenMode = 'desktop' | 'tablet' | 'mobile';

/** The order of the design (S133), the same as AUTOMATION_CODES on the server. */
export const AUTOMATION_ORDER: readonly AutomationCode[] = [
  'lead_round_robin',
  'lead_no_reply',
  'deal_stuck',
  'deal_won',
  'client_inactive',
  'site_form',
];

/** preview.html AUTOS: the icon of each automation. */
export const AUTOMATION_ICON: Record<AutomationCode, IconName> = {
  lead_round_robin: 'users',
  lead_no_reply: 'clock',
  deal_stuck: 'kanban',
  deal_won: 'circle-check',
  client_inactive: 'refresh-cw',
  site_form: 'mail',
};

/** Sends an e-mail (the „Trimite e-mail” badge). */
export const SENDS_MAIL: Record<AutomationCode, boolean> = {
  lead_round_robin: false,
  lead_no_reply: false,
  deal_stuck: false,
  deal_won: false,
  client_inactive: false,
  site_form: true,
};

/** The public settings of one automation, as the contract returns them. */
export type AutomationSettingsView = {
  memberIds?: string[];
  hours?: number;
  days?: number;
  followUpDays?: number;
};

/** One row of the list: the contract's Automation, with the dates as ISO strings. */
export type AutomationItem = {
  code: AutomationCode;
  enabled: boolean;
  /** false: shown, cannot be switched on yet (site_form until CR.17). */
  available: boolean;
  settings: AutomationSettingsView;
  lastRunAt: string | null;
  runs30d: number;
};

export type Member = { id: string; name: string };

/** One row of „Istoricul rulărilor”. */
export type AutomationRunItem = {
  id: string;
  code: AutomationCode;
  /** null: the lead, deal or contact no longer exists. */
  subjectName: string | null;
  result: AutomationRunResult;
  reason: string | null;
  createdAt: string;
};

/** The parameters of the texts of one automation (titles and settings with its numbers). */
export function automationParams(
  a: Pick<AutomationItem, 'code' | 'settings'>,
): Record<string, number> {
  const s = a.settings;
  switch (a.code) {
    case 'lead_no_reply':
      return { hours: s.hours ?? 24 };
    case 'deal_stuck':
      return { days: s.days ?? 14 };
    case 'deal_won':
      return { days: s.followUpDays ?? 7 };
    case 'client_inactive':
      return { days: s.days ?? 90 };
    default:
      return {};
  }
}

const KNOWN_REASONS = new Set([
  'no_member',
  'no_owner',
  'tag_missing',
  'too_many_tags',
  'no_contact',
  'consent',
  'bounce',
]);

/** The key of the reason line under the result (`why.*`), or null. */
export function reasonKey(reason: string | null): string | null {
  if (!reason) return null;
  return KNOWN_REASONS.has(reason) ? reason : 'other';
}

/** The key of „Ce a făcut” (`did.<code>.<key>`). */
export function didKey(r: Pick<AutomationRunItem, 'code' | 'result' | 'reason'>): string {
  if (r.code === 'deal_won' && r.result === 'done' && r.reason) return 'partial';
  return r.result;
}

const dayKey = (d: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(d);

/** „azi, 08:15”, „ieri, 10:00”, „8 nov., 09:00” (preview.html AUTOS.last / RUNS.w). */
export function whenParts(
  iso: string,
  now: Date,
  locale: string,
  timeZone: string,
): { kind: 'today' | 'yesterday' | 'date'; time: string; date: string } {
  const d = new Date(iso);
  const time = new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
  const date = new Intl.DateTimeFormat(locale, { timeZone, day: 'numeric', month: 'short' }).format(
    d,
  );
  const k = dayKey(d, timeZone);
  if (k === dayKey(now, timeZone)) return { kind: 'today', time, date };
  if (k === dayKey(new Date(now.getTime() - 86_400_000), timeZone))
    return { kind: 'yesterday', time, date };
  return { kind: 'date', time, date };
}

/**
 * The contract's Automation as a row of the screen: the dates as ISO strings (props cross the
 * server / client boundary), without the server-only fields (tag, segment, enabledAt).
 */
export function toAutomationItem(a: Automation): AutomationItem {
  return {
    code: a.code,
    enabled: a.enabled,
    available: a.available,
    settings: { ...a.settings },
    lastRunAt: a.lastRunAt ? a.lastRunAt.toISOString() : null,
    runs30d: a.runs30d,
  };
}

/** The contract's AutomationRun as a row of „Istoricul rulărilor” (the cursor stays on the page). */
export function toAutomationRunItem(r: AutomationRun): AutomationRunItem {
  return {
    id: r.id,
    code: r.code,
    subjectName: r.subjectName,
    result: r.result,
    reason: r.reason,
    createdAt: r.createdAt.toISOString(),
  };
}
