import { authorize } from '@ventora/access';
import {
  listAutomationRunsInOrg,
  listAutomationsInOrg,
  setAutomationInOrg,
  type Automation,
  type AutomationRun,
} from '../server/automations';

/*
 * Lot CR.13a — the predefined automations (D-WF-6; design S133). Reading the list needs crm:read;
 * switching on / off, the settings and the run history need crm:settings and the owner or admin
 * role (decision 08.12.2026), checked again on the server.
 */

type Session = { sessionToken: string };

/** The six automations of the design, in its order, with the last run and the runs in 30 days. */
export async function listAutomations(params: Session): Promise<Automation[]> {
  const ctx = await authorize({
    sessionToken: params.sessionToken,
    applicationId: 'crm',
    permission: 'crm:read',
  });
  return listAutomationsInOrg(ctx);
}

/** Switch on / off (from now on, not backwards) and the simple settings of one automation. */
export async function setAutomation(
  params: Session & { code?: unknown; enabled?: unknown; settings?: unknown },
): Promise<Automation> {
  const ctx = await authorize({
    sessionToken: params.sessionToken,
    applicationId: 'crm',
    permission: 'crm:settings',
  });
  return setAutomationInOrg(ctx, params);
}

/** „Istoricul rulărilor”: by automation and result, newest first, 50 per page (`before`). */
export async function listAutomationRuns(
  params: Session & { code?: unknown; result?: unknown; before?: unknown },
): Promise<{ runs: AutomationRun[]; next: string | null }> {
  const ctx = await authorize({
    sessionToken: params.sessionToken,
    applicationId: 'crm',
    permission: 'crm:settings',
  });
  return listAutomationRunsInOrg(ctx, params);
}

export type { Automation, AutomationRun };
