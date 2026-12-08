import { describe, expect, it } from 'vitest';
import {
  AUTOMATION_ORDER,
  automationParams,
  didKey,
  reasonKey,
  whenParts,
} from '../ui/automations/automations-format';
import { AUTOMATION_CODES, AUTOMATION_LIMITS } from '../server/automations';
import ro from '../../messages/ro.json';

const TZ = 'Europe/Bucharest';

describe('CR.13b — the automations screens', () => {
  it('lists the six automations in the order of the server', () => {
    expect(AUTOMATION_ORDER).toEqual([...AUTOMATION_CODES]);
  });

  it('uses the defaults of the server when a setting is missing', () => {
    expect(automationParams({ code: 'lead_no_reply', settings: {} })).toEqual({
      hours: AUTOMATION_LIMITS.hours.default,
    });
    expect(automationParams({ code: 'deal_stuck', settings: {} })).toEqual({
      days: AUTOMATION_LIMITS.stuckDays.default,
    });
    expect(automationParams({ code: 'deal_won', settings: {} })).toEqual({
      days: AUTOMATION_LIMITS.followUpDays.default,
    });
    expect(automationParams({ code: 'client_inactive', settings: {} })).toEqual({
      days: AUTOMATION_LIMITS.inactiveDays.default,
    });
    expect(automationParams({ code: 'deal_won', settings: { followUpDays: 3 } })).toEqual({
      days: 3,
    });
    expect(automationParams({ code: 'lead_round_robin', settings: {} })).toEqual({});
  });

  it('has a text for every reason the server writes, and „other” for the rest', () => {
    for (const r of ['no_member', 'no_owner', 'tag_missing', 'too_many_tags', 'no_contact']) {
      expect(reasonKey(r)).toBe(r);
      expect(ro.auto.why).toHaveProperty(r);
    }
    expect(reasonKey('something_new')).toBe('other');
    expect(reasonKey(null)).toBeNull();
  });

  it('has „Ce a făcut” for every automation and result', () => {
    for (const code of AUTOMATION_ORDER)
      for (const result of ['done', 'skipped', 'failed'] as const) {
        const k = didKey({ code, result, reason: null });
        expect(ro.auto.did[code]).toHaveProperty(k);
      }
    expect(didKey({ code: 'deal_won', result: 'done', reason: 'tag_missing' })).toBe('partial');
  });

  it('says „azi”, „ieri” or the date, in the time zone of the business', () => {
    const now = new Date('2026-11-09T07:30:00Z'); // 09:30 in Bucharest
    expect(whenParts('2026-11-09T06:15:00Z', now, 'ro', TZ)).toMatchObject({
      kind: 'today',
      time: '08:15',
    });
    expect(whenParts('2026-11-08T08:00:00Z', now, 'ro', TZ)).toMatchObject({
      kind: 'yesterday',
      time: '10:00',
    });
    // 23:30 UTC on the 8th is already the 9th in Bucharest
    expect(whenParts('2026-11-08T23:30:00Z', now, 'ro', TZ).kind).toBe('today');
    expect(whenParts('2026-11-06T07:00:00Z', now, 'ro', TZ)).toMatchObject({
      kind: 'date',
      time: '09:00',
    });
  });
});
