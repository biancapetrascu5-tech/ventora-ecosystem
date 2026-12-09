import { describe, expect, it } from 'vitest';
import {
  agoParts,
  daysBetween,
  deltaText,
  dueParts,
  greetingKey,
  longDay,
  moneyText,
  monthNames,
} from '../ui/home/home-format';
import ro from '../../messages/ro.json';

// CR-UI.1b — ClientDeskHome (S130): the texts of the home page.
describe('CR-UI.1b — the home page texts', () => {
  it('the day and the months, as in the design', () => {
    expect(longDay('2026-11-10', 'ro')).toBe('Marți, 10 noiembrie');
    expect(monthNames('2026-11-10', 'ro')).toEqual({ now: 'noiembrie', before: 'octombrie' });
    expect(monthNames('2027-01-05', 'ro')).toEqual({ now: 'ianuarie', before: 'decembrie' });
  });

  it('the greeting by the hour of the business (PROPUS beyond the morning)', () => {
    expect(greetingKey('08:15')).toBe('hello');
    expect(greetingKey('12:00')).toBe('helloDay');
    expect(greetingKey('18:30')).toBe('helloEvening');
    for (const k of ['hello', 'helloDay', 'helloEvening'] as const)
      expect(ro.home[k]).toContain('{name}');
  });

  it('the change against last month and the money', () => {
    expect(deltaText(48, 36)).toBe('+12');
    expect(deltaText(3, 5)).toBe('−2');
    expect(deltaText(4, 4)).toBe('0');
    expect(moneyText({ currency: 'RON', minor: 7_790_000 }, 'ro')).toBe('77.900 lei');
    expect(moneyText({ currency: 'EUR', minor: 120_050 }, 'ro')).toBe('1.201 EUR');
  });

  it('„Trebuia ieri” / „Trebuia vineri, 6 nov.” and „acum 30 de ore” / „acum 2 zile”', () => {
    expect(daysBetween('2026-11-06', '2026-11-10')).toBe(4);
    expect(dueParts('2026-11-09', '2026-11-10', 'ro')).toEqual({ kind: 'yesterday' });
    expect(dueParts('2026-11-06', '2026-11-10', 'ro')).toEqual({
      kind: 'date',
      date: 'vineri, 6 nov.',
    });
    const now = new Date('2026-11-10T08:00:00Z');
    expect(agoParts('2026-11-09T02:00:00Z', now)).toEqual({ unit: 'hours', n: 30 });
    expect(agoParts('2026-11-08T07:00:00Z', now)).toEqual({ unit: 'days', n: 2 });
  });
});
