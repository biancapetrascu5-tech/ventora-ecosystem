/* BookingCustomForms (S127, S146; server B.12): the pure rules of the builder — the answer types
   of the design and the server's, the empty question, the design's checks. */

/** The answer types of the design (server: short_text, long_text, yes_no, choice, multi, number, date). */
export const FORM_KINDS = ['short', 'long', 'yesno', 'single', 'multi', 'number', 'date'] as const;
export type FormKind = (typeof FORM_KINDS)[number];

type ServerKind = 'short_text' | 'long_text' | 'yes_no' | 'choice' | 'multi' | 'number' | 'date';
const SERVER_KIND: Record<FormKind, ServerKind> = {
  short: 'short_text',
  long: 'long_text',
  yesno: 'yes_no',
  single: 'choice',
  multi: 'multi',
  number: 'number',
  date: 'date',
};
export const toServerKind = (k: FormKind): ServerKind => SERVER_KIND[k];
export const fromServerKind = (k: string): FormKind =>
  (Object.keys(SERVER_KIND) as FormKind[]).find((x) => SERVER_KIND[x] === k) ?? 'short';

export type QuestionForm = {
  label: string;
  kind: FormKind;
  options: string[];
  help: string;
  serviceIds: string[];
  required: boolean;
  inHub: boolean;
  photo: boolean;
};

export type QuestionErrors = { summary?: boolean; label?: boolean; options?: boolean };

export const emptyQuestion = (): QuestionForm => ({
  label: '',
  kind: 'short',
  options: [],
  help: '',
  serviceIds: [],
  required: false,
  inHub: true,
  photo: false,
});

export const isChoice = (k: FormKind) => k === 'single' || k === 'multi';

/** The design's checks (the server checks the same, with its limits). */
export function validateQuestion(f: QuestionForm): QuestionErrors {
  const e: QuestionErrors = {};
  if (!f.label.trim()) e.label = true;
  if (isChoice(f.kind) && f.options.filter((o) => o.trim()).length < 2) e.options = true;
  if (e.label || e.options) e.summary = true;
  return e;
}
