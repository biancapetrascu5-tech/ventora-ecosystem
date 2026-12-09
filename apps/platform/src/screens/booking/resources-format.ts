import {
  RESOURCE_NAME_MAX,
  RESOURCE_UNITS_MAX,
  type ResourceErrors,
  type ResourceForm,
} from '@ventora/booking/ui';

/* Screen 10 — „Resurse” (S124): the form checked as the server checks it (B.3a): a name of at most
   80 characters, unique among the active resources without regard to case; 1–50 bookings at the
   same time. The server checks again. */

export const emptyResource = (): ResourceForm => ({
  name: '',
  kind: 'room',
  serviceIds: [],
  units: '1',
});

/** The whole number in „Câte programări simultan”, or null when it is not one. */
export function unitsOf(text: string): number | null {
  const t = text.trim();
  return /^\d+$/.test(t) ? Number(t) : null;
}

const key = (name: string) => name.trim().toLocaleLowerCase('ro');

/** `others`: the names of the other active resources. */
export function checkResource(form: ResourceForm, others: readonly string[]): ResourceErrors {
  const e: ResourceErrors = {};
  const name = form.name.trim();
  if (!name || name.length > RESOURCE_NAME_MAX) e.name = 'required';
  else if (others.some((o) => key(o) === key(name))) e.name = 'taken';
  const units = unitsOf(form.units);
  if (units === null || units < 1) e.units = 'min';
  else if (units > RESOURCE_UNITS_MAX) e.units = 'max';
  return e;
}

export const hasResourceErrors = (e: ResourceErrors) => !!(e.name || e.units || e.save);
