import { describe, expect, it } from 'vitest';
import {
  FORM_KINDS,
  emptyQuestion,
  fromServerKind,
  toServerKind,
  validateQuestion,
} from '../ui/forms/forms-format';
import { FORM_QUESTION_KINDS } from '../server/forms';

/* BookingCustomForms (S127, S146) — the pure rules of the builder, with the examples of
   preview.html: the 7 answer types map one to one onto the server's, and the editor's errors are the
   design's (no question, fewer than two options). */

describe('BookingCustomForms · forms-format', () => {
  it('maps the 7 answer types of the design onto the server kinds, both ways', () => {
    expect(FORM_KINDS.map(toServerKind)).toEqual([...FORM_QUESTION_KINDS]);
    for (const k of FORM_KINDS) expect(fromServerKind(toServerKind(k))).toBe(k);
    expect(fromServerKind('unknown')).toBe('short');
  });

  it('frame 2: a choice with three options is valid', () => {
    expect(
      validateQuestion({
        ...emptyQuestion(),
        label: 'Ce lungime are părul acum?',
        kind: 'single',
        options: ['Scurt (până la umeri)', 'Mediu (până la omoplați)', 'Lung (sub omoplați)'],
      }),
    ).toEqual({});
  });

  it('frame 3: no question and one option give both errors and the summary', () => {
    expect(
      validateQuestion({
        ...emptyQuestion(),
        label: '  ',
        kind: 'single',
        options: ['Scurt', ' '],
      }),
    ).toEqual({
      summary: true,
      label: true,
      options: true,
    });
  });

  it('options are asked only for the choices', () => {
    expect(validateQuestion({ ...emptyQuestion(), label: 'La ce eveniment mergeți?' })).toEqual({});
    expect(
      validateQuestion({ ...emptyQuestion(), label: 'x', kind: 'multi', options: ['a'] }),
    ).toEqual({
      summary: true,
      options: true,
    });
  });
});
