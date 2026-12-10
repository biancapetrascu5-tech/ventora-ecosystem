/* Decision 7, screen 8 — Setări › „Rezervări online” (BookingOnlineSettings, S146): the checks
   before saving, as the server checks them (B.11d: 1–72 hours, a message of at most 300
   characters), and what changed since the page was read. */

export const CUTOFF_MIN = 1;
export const CUTOFF_MAX = 72;
export const MESSAGE_MAX = 300;

export type OnlineForm = {
  enabled: boolean;
  cutoff: string;
  message: string;
  /** service id → shown online */
  services: Record<string, boolean>;
  /** „Avans obligatoriu pentru «Risc ridicat»” (B.22b). */
  highRisk: boolean;
};

export type OnlineErrors = { cutoff?: true; message?: true };

export function checkOnline(f: Pick<OnlineForm, 'cutoff' | 'message'>): OnlineErrors {
  const e: OnlineErrors = {};
  const n = Number(f.cutoff.trim());
  if (!/^\d+$/.test(f.cutoff.trim()) || n < CUTOFF_MIN || n > CUTOFF_MAX) e.cutoff = true;
  if ([...f.message].length > MESSAGE_MAX) e.message = true;
  return e;
}

export const hasOnlineErrors = (e: OnlineErrors) => !!(e.cutoff || e.message);

/** The services whose „Online” differs from the page as read. */
export function changedServices(
  form: OnlineForm,
  saved: OnlineForm,
): { id: string; on: boolean }[] {
  return Object.entries(form.services)
    .filter(([id, on]) => saved.services[id] !== on)
    .map(([id, on]) => ({ id, on }));
}

export function isDirty(form: OnlineForm, saved: OnlineForm): boolean {
  return (
    form.enabled !== saved.enabled ||
    form.cutoff.trim() !== saved.cutoff.trim() ||
    form.message !== saved.message ||
    form.highRisk !== saved.highRisk ||
    changedServices(form, saved).length > 0
  );
}
