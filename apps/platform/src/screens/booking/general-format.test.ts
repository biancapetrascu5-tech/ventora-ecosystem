import { describe, expect, it } from 'vitest';
import {
  bufferOf,
  checkGeneral,
  formToWeek,
  hasGeneralErrors,
  hoursChanged,
  isGeneralDirty,
  weekToForm,
  type GeneralForm,
} from './general-format';

const week = weekToForm([
  { weekday: 1, isOpen: true, opensAtMin: 540, closesAtMin: 1140 },
  { weekday: 6, isOpen: true, opensAtMin: 600, closesAtMin: 960 },
  { weekday: 7, isOpen: false, opensAtMin: null, closesAtMin: null },
]);

const form = (patch: Partial<GeneralForm> = {}): GeneralForm => ({
  hours: week,
  rules: { notice: 120, cancel: 24, buffer: '10', confirm: 'auto' },
  noShows: 2,
  months: 6,
  ...patch,
});

describe('Setări › General — the form', () => {
  it('turns the saved week into rows and back (a missing day is closed)', () => {
    expect(week[1]).toEqual({ on: true, from: '09:00', to: '19:00' });
    expect(week[2]).toEqual({ on: false, from: '09:00', to: '18:00' });
    const back = formToWeek(week);
    expect(back).toHaveLength(7);
    expect(back[0]).toEqual({ weekday: 1, isOpen: true, opensAtMin: 540, closesAtMin: 1140 });
    expect(back[6]).toEqual({ weekday: 7, isOpen: false, opensAtMin: null, closesAtMin: null });
  });

  it('checks the break as the server does: 0–120 minutes in steps of 5', () => {
    expect(bufferOf('0')).toBe(0);
    expect(bufferOf(' 15 ')).toBe(15);
    expect(bufferOf('120')).toBe(120);
    for (const bad of ['', '7', '125', '-5', '1.5', 'zece']) expect(bufferOf(bad)).toBeNull();
  });

  it('marks the open days whose closing is not after the opening, never a closed day', () => {
    const hours = {
      ...week,
      1: { on: true, from: '18:00', to: '09:00' },
      7: { on: false, from: '20:00', to: '08:00' },
    };
    const e = checkGeneral(form({ hours, rules: { ...form().rules, buffer: '7' } }));
    expect(e).toEqual({ hours: [1], buffer: true });
    expect(hasGeneralErrors(e)).toBe(true);
    expect(hasGeneralErrors(checkGeneral(form()))).toBe(false);
  });

  it('is dirty only when something really changed', () => {
    expect(isGeneralDirty(form(), form())).toBe(false);
    expect(isGeneralDirty(form({ rules: { ...form().rules, buffer: ' 10 ' } }), form())).toBe(
      false,
    );
    // the hours of a closed day do not count
    expect(hoursChanged({ ...week, 7: { on: false, from: '10:00', to: '12:00' } }, week)).toBe(
      false,
    );
    expect(isGeneralDirty(form({ months: 12 }), form())).toBe(true);
    expect(isGeneralDirty(form({ rules: { ...form().rules, confirm: 'manual' } }), form())).toBe(
      true,
    );
    expect(isGeneralDirty(form({ hours: { ...week, 2: { ...week[2]!, on: true } } }), form())).toBe(
      true,
    );
  });
});
