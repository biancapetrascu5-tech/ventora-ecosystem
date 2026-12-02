/*
 * S150 (HubBrand, „Datele afacerii”): the business's phone. Stored in E.164 (+ and 7–15 digits,
 * core/organizations `cleanPhone`); written with the country code and shown with spaces on groups
 * (the design's recommendation: „+40 722 123 456”).
 */

/** The number without spaces, dots, dashes or brackets; '' when empty. */
export const phoneDigits = (v: string): string => v.replace(/[\s().-]/g, '');

/** Empty (no phone) or + with the country code, as core/organizations accepts it. */
export const phoneValid = (v: string): boolean => {
  const d = phoneDigits(v);
  return d === '' || /^\+[1-9][0-9]{6,14}$/.test(d);
};

/** E.164 → the field's text: a Romanian number as „+40 722 123 456”, any other as stored. */
export function phoneInput(e164: string | null): string {
  if (!e164) return '';
  const m = /^\+40(\d{3})(\d{3})(\d{3})$/.exec(e164);
  return m ? `+40 ${m[1]} ${m[2]} ${m[3]}` : e164;
}
