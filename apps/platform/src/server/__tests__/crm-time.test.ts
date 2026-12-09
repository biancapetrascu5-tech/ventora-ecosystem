import { describe, expect, it } from 'vitest';
import { monthStart, zonedMidnight } from '../crm-time';

// CR-UI.1b: „Contacte noi în noiembrie” counts the business's calendar month (C.0).
describe('ClientDesk: the months of the business', () => {
  it('local midnight in Bucharest, in winter and in summer time', () => {
    expect(zonedMidnight('2026-11-01', 'Europe/Bucharest')).toBe('2026-10-31T22:00:00.000Z');
    expect(zonedMidnight('2026-07-01', 'Europe/Bucharest')).toBe('2026-06-30T21:00:00.000Z');
    // the day summer time ends (25.10.2026): midnight is still +03:00
    expect(zonedMidnight('2026-10-25', 'Europe/Bucharest')).toBe('2026-10-24T21:00:00.000Z');
    expect(zonedMidnight('2026-11-01', 'UTC')).toBe('2026-11-01T00:00:00.000Z');
    expect(zonedMidnight('2026-11-01', 'America/New_York')).toBe('2026-11-01T04:00:00.000Z');
  });

  it('the first day of this month and of the one before, across a year', () => {
    expect(monthStart('2026-11-10')).toBe('2026-11-01');
    expect(monthStart('2026-11-10', -1)).toBe('2026-10-01');
    expect(monthStart('2027-01-31', -1)).toBe('2026-12-01');
  });
});
