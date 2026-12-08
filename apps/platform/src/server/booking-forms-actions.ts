'use server';

import './access-config';
import { headers } from 'next/headers';
import { authorize } from '@ventora/access';
import {
  archiveFormQuestion,
  createFormQuestion,
  listFormQuestions,
  listMedicalFields,
  listServices,
  reorderFormQuestions,
  updateFormQuestion,
  type FormQuestion,
  type FormQuestionFields,
} from '@ventora/booking';
import { getSession } from '@ventora/identity';
import { reportActionError } from './report-error';

/* BookingCustomForms (S127, S146; server B.12) — EasyBook · Setări › Rezervări online ›
   „Întrebări la rezervare”. The business and the person come only from the session; the questions
   are configured with booking:settings (the contracts check it). The medical fields are „on” when
   the business has the feature (listMedicalFields answers instead of FeatureNotIncluded). */

export type FormQuestionData = Omit<FormQuestion, 'archivedAt'>;

export type FormsPageData = {
  questions: FormQuestionData[];
  services: { id: string; name: string; category: string | null }[];
  health: 'on' | 'off';
};

export type FormsPage =
  | { kind: 'ok'; data: FormsPageData }
  | { kind: 'signedOut' }
  | { kind: 'notEnabled' }
  | { kind: 'forbidden' };

export type FormsActionError = 'forbidden' | 'failed' | `invalid:${string}:${string}`;
export type FormsActionResult<T> = { ok: true; value: T } | { ok: false; error: FormsActionError };

const codeOf = (err: unknown) => (err as { code?: string } | null)?.code;

async function sessionToken(): Promise<string | null> {
  const session = await getSession(await headers());
  return session?.token ?? null;
}

const toData = ({ archivedAt: _a, ...q }: FormQuestion): FormQuestionData => q;

async function readQuestions(token: string): Promise<FormQuestionData[]> {
  return (await listFormQuestions({ sessionToken: token }))
    .filter((q) => !q.archivedAt)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(toData);
}

export async function readFormsPage(): Promise<FormsPage> {
  const token = await sessionToken();
  if (!token) return { kind: 'signedOut' };
  try {
    await authorize({
      sessionToken: token,
      applicationId: 'booking',
      permission: 'booking:settings',
    });
  } catch (err) {
    const code = codeOf(err);
    if (code === 'APP_NOT_ENABLED') return { kind: 'notEnabled' };
    if (code === 'NOT_AUTHENTICATED') return { kind: 'signedOut' };
    reportActionError('booking.forms.read', err, { quietIfExpected: true });
    return { kind: 'forbidden' };
  }
  const [questions, services, health] = await Promise.all([
    readQuestions(token),
    listServices({ sessionToken: token }),
    listMedicalFields({ sessionToken: token }).then(
      () => 'on' as const,
      (err: unknown) => {
        if (codeOf(err) !== 'FEATURE_NOT_INCLUDED') {
          reportActionError('booking.forms.health', err, { quietIfExpected: true });
        }
        return 'off' as const;
      },
    ),
  ]);
  return {
    kind: 'ok',
    data: {
      questions,
      services: services
        .filter((s) => !s.archivedAt)
        .map((s) => ({ id: s.id, name: s.name, category: s.categoryName })),
      health,
    },
  };
}

async function run<T>(
  action: string,
  fn: (token: string) => Promise<T>,
): Promise<FormsActionResult<T>> {
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'forbidden' };
  try {
    return { ok: true, value: await fn(token) };
  } catch (err) {
    reportActionError(action, err, { quietIfExpected: true });
    const code = codeOf(err);
    if (code === 'INVALID_INPUT') {
      const e = err as { field?: string; reason?: string; message: string };
      return { ok: false, error: `invalid:${e.field ?? ''}:${e.reason ?? e.message}` };
    }
    if (code === 'FORBIDDEN' || code === 'NOT_AUTHENTICATED')
      return { ok: false, error: 'forbidden' };
    return { ok: false, error: 'failed' };
  }
}

/** A new question (at the end) or the edit of one; the list after it. */
export async function saveFormQuestion(
  questionId: string | null,
  fields: Omit<FormQuestionFields, 'sortOrder'>,
): Promise<FormsActionResult<FormQuestionData[]>> {
  return run('booking.forms.save', async (sessionToken) => {
    if (questionId) await updateFormQuestion({ sessionToken, questionId, ...fields });
    else await createFormQuestion({ sessionToken, ...fields });
    return readQuestions(sessionToken);
  });
}

/** „Șterge întrebarea”: archived (the answers already given stay on their bookings). */
export async function removeFormQuestion(
  questionId: string,
): Promise<FormsActionResult<FormQuestionData[]>> {
  return run('booking.forms.remove', async (sessionToken) => {
    await archiveFormQuestion({ sessionToken, questionId });
    return readQuestions(sessionToken);
  });
}

/** „Mută mai sus / mai jos”: the whole order. */
export async function reorderFormQuestionsAction(
  questionIds: string[],
): Promise<FormsActionResult<FormQuestionData[]>> {
  return run('booking.forms.reorder', async (sessionToken) => {
    await reorderFormQuestions({ sessionToken, questionIds });
    return readQuestions(sessionToken);
  });
}
