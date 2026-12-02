import { describe, expect, it } from 'vitest';
import { phoneDigits, phoneInput, phoneValid } from './phone';

describe('S150 · the business phone (HubBrand)', () => {
  it('accepts an empty field and a number with the country code', () => {
    expect(phoneValid('')).toBe(true);
    expect(phoneValid('  ')).toBe(true);
    expect(phoneValid('+40 722 123 456')).toBe(true);
    expect(phoneValid('+49 (151) 234-5678')).toBe(true);
  });

  it('refuses a number without the country code (frame 12)', () => {
    expect(phoneValid('0722 123 456')).toBe(false);
    expect(phoneValid('+0722123456')).toBe(false);
    expect(phoneValid('+40 72')).toBe(false);
  });

  it('sends the number without separators', () => {
    expect(phoneDigits('+40 722-123.456')).toBe('+40722123456');
  });

  it('shows a Romanian number in groups, any other as stored', () => {
    expect(phoneInput('+40722123456')).toBe('+40 722 123 456');
    expect(phoneInput('+4915123456789')).toBe('+4915123456789');
    expect(phoneInput(null)).toBe('');
  });
});
