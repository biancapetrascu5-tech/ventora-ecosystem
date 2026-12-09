import { describe, expect, it } from 'vitest';
import { checkLocation, hasErrors } from './locations-format';

/* Screen 7, lot C — the editor of a location (BookingLocations S150, frame 11): the checks before
   saving, as the server checks them. */

const open = (from: string, to: string) => ({ on: true, from, to });
const closed = { on: false, from: '09:00', to: '18:00' };
const form = (patch: object = {}) => ({
  name: 'Turnișor',
  address: 'Str. Ștefan cel Mare 140, Sibiu',
  phone: '+40 269 210 330',
  ownHours: true,
  days: {
    1: closed,
    2: open('10:00', '18:00'),
    3: open('10:00', '18:00'),
    4: open('10:00', '18:00'),
    5: open('10:00', '20:00'),
    6: open('10:00', '16:00'),
    7: closed,
  },
  ...patch,
});

describe('checkLocation', () => {
  it('a valid location (phone with spaces, or none) has no errors', () => {
    expect(hasErrors(checkLocation(form()))).toBe(false);
    expect(hasErrors(checkLocation(form({ phone: '' })))).toBe(false);
  });

  it('the name and the address are required', () => {
    expect(checkLocation(form({ name: '  ', address: '' }))).toMatchObject({
      name: true,
      address: true,
    });
  });

  it('a phone without the country prefix is refused (frame 11)', () => {
    expect(checkLocation(form({ phone: '0269 210 330' })).phone).toBe(true);
  });

  it('closing before (or at) opening on an open day; closed days and „La fel” are not checked', () => {
    const bad = form();
    bad.days[5] = open('10:00', '08:00');
    bad.days[1] = { on: false, from: '18:00', to: '09:00' };
    expect(checkLocation(bad).hours).toEqual([5]);
    bad.days[2] = open('10:00', '10:00');
    expect(checkLocation(bad).hours).toEqual([2, 5]);
    expect(checkLocation({ ...bad, ownHours: false }).hours).toBeUndefined();
  });
});
