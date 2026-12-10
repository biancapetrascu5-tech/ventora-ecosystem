import { describe, expect, it } from 'vitest';
import { checkResource, emptyResource, hasResourceErrors, unitsOf } from './resources-format';

describe('„Resurse” (S124) — the form', () => {
  it('a new resource starts as a room for one booking, with no service', () => {
    expect(emptyResource()).toEqual({ name: '', kind: 'room', serviceIds: [], units: '1' });
  });

  it('the name: required, unique among the active ones without regard to case', () => {
    const f = { ...emptyResource(), name: '  ' };
    expect(checkResource(f, []).name).toBe('required');
    expect(checkResource({ ...f, name: 'x'.repeat(81) }, []).name).toBe('required');
    expect(checkResource({ ...f, name: ' sala de MASAJ ' }, ['Sala de masaj']).name).toBe('taken');
    expect(checkResource({ ...f, name: 'Sala de presoterapie' }, ['Sala de masaj']).name).toBe(
      undefined,
    );
  });

  it('„Câte programări simultan”: a whole number, 1–50', () => {
    const f = { ...emptyResource(), name: 'Coafor' };
    expect(checkResource({ ...f, units: '0' }, []).units).toBe('min');
    expect(checkResource({ ...f, units: '' }, []).units).toBe('min');
    expect(checkResource({ ...f, units: '2.5' }, []).units).toBe('min');
    expect(checkResource({ ...f, units: '51' }, []).units).toBe('max');
    expect(checkResource({ ...f, units: '3' }, [])).toEqual({});
    expect(unitsOf(' 3 ')).toBe(3);
    expect(unitsOf('-1')).toBe(null);
  });

  it('the errors of the frame 4 of the design: a taken name and „simultan” 0', () => {
    const e = checkResource({ ...emptyResource(), name: 'Sala de masaj', units: '0' }, [
      'Sala de masaj',
    ]);
    expect(e).toEqual({ name: 'taken', units: 'min' });
    expect(hasResourceErrors(e)).toBe(true);
    expect(hasResourceErrors({})).toBe(false);
  });
});
