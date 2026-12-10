import { describe, expect, it } from 'vitest';
import { changedServices, checkOnline, hasOnlineErrors, isDirty } from './online-format';

/* Decision 7, screen 8 — Setări › „Rezervări online” (S146): the checks before saving, as the
   server checks them (B.11d), and the save bar. */

const saved = {
  enabled: true,
  cutoff: '2',
  message: '',
  services: { a: true, b: false },
  highRisk: false,
};

describe('checkOnline', () => {
  it('1–72 whole hours and a message of at most 300 characters pass', () => {
    expect(hasOnlineErrors(checkOnline({ cutoff: '2', message: '' }))).toBe(false);
    expect(hasOnlineErrors(checkOnline({ cutoff: '72', message: 'ă'.repeat(300) }))).toBe(false);
  });

  it('refuses 0, 73, a fraction, an empty field and 301 characters', () => {
    for (const cutoff of ['0', '73', '1.5', '', 'x']) {
      expect(checkOnline({ cutoff, message: '' }).cutoff).toBe(true);
    }
    expect(checkOnline({ cutoff: '2', message: 'a'.repeat(301) }).message).toBe(true);
  });
});

describe('the save bar', () => {
  it('nothing changed → not dirty; a service turned back is not a change', () => {
    expect(isDirty({ ...saved, services: { ...saved.services } }, saved)).toBe(false);
    expect(changedServices({ ...saved, services: { a: true, b: false } }, saved)).toEqual([]);
  });

  it('the page, the hours, the message, „Risc ridicat” or a service make it dirty', () => {
    expect(isDirty({ ...saved, enabled: false }, saved)).toBe(true);
    expect(isDirty({ ...saved, cutoff: '4' }, saved)).toBe(true);
    expect(isDirty({ ...saved, message: 'Vă așteptăm' }, saved)).toBe(true);
    expect(isDirty({ ...saved, highRisk: true }, saved)).toBe(true);
    const form = { ...saved, services: { a: false, b: false } };
    expect(isDirty(form, saved)).toBe(true);
    expect(changedServices(form, saved)).toEqual([{ id: 'a', on: false }]);
  });
});
