import { describe, expect, it } from 'vitest';
import {
  AMOUNT_FIELD,
  AUTOMATION_ORDER,
  amountText,
  parseAmount,
  automationParams,
  didKey,
  reasonKey,
  toAutomationItem,
  toAutomationRunItem,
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

  it('turns the contract rows into props: ISO dates, no server-only fields', () => {
    const item = toAutomationItem({
      code: 'client_inactive',
      enabled: true,
      available: true,
      settings: { days: 90 },
      tagId: '00000000-0000-4000-8000-000000000001',
      segmentId: '00000000-0000-4000-8000-000000000002',
      enabledAt: new Date('2026-11-01T10:00:00Z'),
      lastRunAt: new Date('2026-11-10T06:15:00Z'),
      runs30d: 4,
    });
    expect(item).toEqual({
      code: 'client_inactive',
      enabled: true,
      available: true,
      settings: { days: 90 },
      lastRunAt: '2026-11-10T06:15:00.000Z',
      runs30d: 4,
    });
    expect(
      toAutomationItem({
        code: 'site_form',
        enabled: false,
        available: false,
        settings: {},
        tagId: null,
        segmentId: null,
        enabledAt: null,
        lastRunAt: null,
        runs30d: 0,
      }).lastRunAt,
    ).toBeNull();
    const run = toAutomationRunItem({
      id: '00000000-0000-4000-8000-000000000003',
      code: 'deal_won',
      subjectType: 'deal',
      subjectId: '00000000-0000-4000-8000-000000000004',
      subjectName: null,
      result: 'done',
      reason: 'tag_missing',
      createdAt: new Date('2026-11-09T15:00:00Z'),
      cursor: '2026-11-09T15:00:00.000000Z|00000000-0000-4000-8000-000000000003',
    });
    expect(run).toEqual({
      id: '00000000-0000-4000-8000-000000000003',
      code: 'deal_won',
      subjectName: null,
      result: 'done',
      reason: 'tag_missing',
      createdAt: '2026-11-09T15:00:00.000Z',
    });
  });

  it('keeps the hours / days fields inside the limits of the server', () => {
    const L = AUTOMATION_LIMITS;
    expect(AMOUNT_FIELD.lead_no_reply).toMatchObject({ key: 'hours', ...L.hours });
    expect(AMOUNT_FIELD.deal_stuck).toMatchObject({ key: 'days', ...L.stuckDays });
    expect(AMOUNT_FIELD.deal_won).toMatchObject({ key: 'followUpDays', ...L.followUpDays });
    expect(AMOUNT_FIELD.client_inactive).toMatchObject({ key: 'days', ...L.inactiveDays });
    expect(AMOUNT_FIELD.lead_round_robin).toBeNull();
    expect(AMOUNT_FIELD.site_form).toBeNull();
    expect(amountText({ code: 'deal_stuck', settings: {} })).toBe('14');
    expect(amountText({ code: 'deal_won', settings: { followUpDays: 10 } })).toBe('10');
    expect(amountText({ code: 'lead_round_robin', settings: {} })).toBe('');
    expect(parseAmount('lead_no_reply', ' 48 ')).toBe(48);
    expect(parseAmount('lead_no_reply', '0')).toBeNull();
    expect(parseAmount('lead_no_reply', '169')).toBeNull();
    expect(parseAmount('client_inactive', '29')).toBeNull();
    expect(parseAmount('client_inactive', '12.5')).toBeNull();
    expect(parseAmount('client_inactive', '')).toBeNull();
    expect(parseAmount('site_form', '5')).toBeNull();
  });

  it('has the field texts for every automation with a number', () => {
    for (const code of AUTOMATION_ORDER) {
      if (AMOUNT_FIELD[code]) expect(ro.auto.f.amount[code as 'deal_won']).toBeTruthy();
    }
  });
});
