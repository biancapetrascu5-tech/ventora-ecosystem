import type { ApplicationManifest } from '@ventora/contracts';

export const manifest = {
  applicationId: 'booking',
  permissions: [
    { name: 'booking:read', description: 'View appointments' },
    { name: 'booking:write', description: 'Create and update appointments' },
    { name: 'booking:admin', description: 'Manage booking settings and all appointments' },
    // Lot B.1 (D-B1-1 = a): the service catalog and, from B.6d, BookingSettings
    { name: 'booking:settings', description: 'Manage services and booking settings' },
    // Lot B.8 (D-B-14): the health answers of the clients, read and written; every read is logged
    { name: 'booking:medical', description: 'View and record the health answers of the clients' },
  ],
  defaultGrants: {
    owner: '*',
    admin: '*',
    member: ['booking:read', 'booking:write'],
    external_collaborator: ['booking:read'],
    application_manager: [
      'booking:read',
      'booking:write',
      'booking:admin',
      'booking:settings',
      'booking:medical',
    ],
  },
  // Lot 3.1 (ARCHITECTURE §8.4–8.5): keys synced into the commercial registry
  features: [
    { key: 'booking.sms.ownNumber', description: 'SMS reminders from the own phone (D-SMS-4)' },
    // Lot B.8 (D-B-16 = a, proposed): the business is marked medical by Founder (health fields)
    {
      key: 'booking.medical',
      description: 'Health fields on the client card (medical businesses)',
    },
  ],
  quotas: [
    {
      key: 'booking.appointments',
      kind: 'flow',
      unit: 'appointment',
      period: 'month',
      overflow: 'block',
      // 31.10.2026: an appointment cancelled before it takes place gives its unit back
      refundable: true,
      description: 'Appointments',
    },
    {
      key: 'booking.sms.devices',
      kind: 'stock',
      unit: 'device',
      period: null,
      overflow: 'block',
      refundable: false,
      description: 'Phones connected for SMS (D-SMS-4)',
    },
  ],
  // Lot B.35 (D5-18 = a, GROWTH_ENGINE §2.2): the slot of the BookingToday column, read by
  // booking-today-actions.ts for the owner and the admins. Synced into growth.placement at deploy
  // (scripts/sync-growth-registry.ts); not declared, the recommendation on „Azi” never showed.
  placements: [{ id: 'booking.today.aside', kind: 'card', critical: false, userInitiated: false }],
  growthSignals: [],
} as const satisfies ApplicationManifest;

export type BookingPermission = (typeof manifest.permissions)[number]['name'];
