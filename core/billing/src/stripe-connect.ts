import Stripe from 'stripe';

/*
 * Lot B.22a — Stripe Connect for the businesses' own payments (EasyBook deposits). Decision of the
 * founder (14.11.2026), replacing S116-D13 (Express): direct charges on the salon's own account —
 * Accounts v2 with the merchant configuration, the full Stripe Dashboard, Stripe fees and losses
 * on the salon's account (fees_collector / losses_collector = stripe). The salon is the merchant
 * of record; the money goes straight to it and Ventora Systems never holds it.
 *
 * Like stripe.ts, the only place that talks to Stripe for Connect: a small gateway, the real one
 * over the official SDK, a fake in the tests (CI has no Stripe keys). Nothing about the salon's
 * company or bank is stored by Ventora beyond the account id, its display name and its status.
 */

/**
 * The account as EasyBook shows it (BookingPayments, S116 d):
 * - `onboarding`: created, the salon has not finished Stripe's form („Conectează Stripe” again);
 * - `in_review`: submitted, Stripe checks it (1–2 working days; clients book without a deposit);
 * - `active`: card payments active — deposits can be asked;
 * - `problems`: Stripe paused the payments (requirements due, restricted or rejected).
 */
export type ConnectAccountStatus = 'onboarding' | 'in_review' | 'active' | 'problems';

export interface ConnectAccountState {
  id: string;
  status: ConnectAccountStatus;
  displayName: string | null;
}

/** A notification about a connected account (a thin v2 event): which account to read again. */
export interface ConnectAccountNotification {
  eventId: string;
  type: string;
  accountId: string | null;
}

export interface ConnectGateway {
  createAccount(input: {
    organizationId: string;
    displayName: string;
    contactEmail: string | null;
    idempotencyKey: string;
  }): Promise<ConnectAccountState>;
  /** Stripe's hosted onboarding (first time) or update (requirements due) form. */
  createAccountLink(input: {
    accountId: string;
    kind: 'onboarding' | 'update';
    refreshUrl: string;
    returnUrl: string;
  }): Promise<{ url: string; expiresAt: Date }>;
  retrieveAccount(accountId: string): Promise<ConnectAccountState>;
  /** Verifies the signature of a v2 event notification; throws on a bad one. */
  parseAccountNotification(
    rawBody: string,
    signature: string,
    secret: string,
  ): ConnectAccountNotification;
}

// ── B.22b: the deposit, paid on the salon's account ────────────────────────────────────────

/**
 * Lot B.22b — the deposit at the online booking: a Checkout Session (ui_mode `elements`, the
 * Payment Element in the page, S116-D4) created on the salon's account (direct charge, the
 * Stripe-Account header). No Ventora Systems fee (S116-D14), the card never kept (S116-D6), the
 * payment methods chosen by Stripe (no payment_method_types). The session lives at least 30 minutes
 * at Stripe; EasyBook holds the time 15 minutes (S116-D5) and expires it itself.
 */
export interface DepositCheckoutState {
  sessionId: string;
  status: 'open' | 'complete' | 'expired';
  /** The money is in (payment_status paid). */
  paid: boolean;
  paymentIntentId: string | null;
  /** For the Payment Element while the session is open (resuming the payment), else null. */
  clientSecret: string | null;
}

/** B.22d: the brand and the last 4 digits of the card of a payment. */
export interface DepositCard {
  /** „Visa”, „Mastercard”, … (Stripe's brand, capitalized). */
  brand: string;
  last4: string;
}

/** B.22d: what the client's e-mails show of a payment; null when Stripe has none. */
export interface DepositPayment {
  card: DepositCard | null;
  /** The receipt page Stripe keeps for the charge („Vezi chitanța Stripe”). */
  receiptUrl: string | null;
}

/** Stripe's card brands as they are written on the card. */
const CARD_BRANDS: Record<string, string> = {
  amex: 'American Express',
  cartes_bancaires: 'Cartes Bancaires',
  diners: 'Diners Club',
  discover: 'Discover',
  eftpos_au: 'eftpos',
  jcb: 'JCB',
  mastercard: 'Mastercard',
  unionpay: 'UnionPay',
  visa: 'Visa',
};

export function cardBrandName(brand: string): string {
  return CARD_BRANDS[brand] ?? (brand ? brand.charAt(0).toUpperCase() + brand.slice(1) : brand);
}

/** A payment event of a connected account (snapshot v1 event, the Connect endpoint). */
export interface DepositEvent {
  eventId: string;
  type: string;
  accountId: string | null;
  /** The Checkout Session of the event, or null for another kind of object. */
  sessionId: string | null;
  paid: boolean;
  paymentIntentId: string | null;
}

export interface DepositGateway {
  createDepositCheckout(input: {
    accountId: string;
    amountMinor: number;
    currency: 'RON' | 'EUR';
    /** What the client pays for („Avans · Vopsit”), shown by Stripe. */
    description: string;
    customerEmail: string | null;
    returnUrl: string;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<{ sessionId: string; clientSecret: string }>;
  retrieveDepositCheckout(accountId: string, sessionId: string): Promise<DepositCheckoutState>;
  /** Ends an open session (the time ran out); a session already complete is returned as it is. */
  expireDepositCheckout(accountId: string, sessionId: string): Promise<DepositCheckoutState>;
  /**
   * The payment back on the client's card: the whole of it (a deposit paid after its time ran out)
   * or `amountMinor` of it (B.22c: a cancellation, the part of a deposit above a fee, „Rambursează…”).
   * The same idempotency key returns the same refund. Returns the id of the Stripe refund.
   */
  refundDeposit(input: {
    accountId: string;
    paymentIntentId: string;
    amountMinor?: number;
    idempotencyKey: string;
  }): Promise<{ refundId: string }>;
  /**
   * B.22d: the card of a payment („Visa ···· 4242”) and its Stripe receipt, for the client's
   * e-mails, read from Stripe when the e-mail is sent (nothing of the card is stored).
   */
  depositPayment(accountId: string, paymentIntentId: string): Promise<DepositPayment>;
  /** Verifies the signature of a Connect webhook event; throws on a bad one. */
  parseDepositEvent(rawBody: string, signature: string, secret: string): DepositEvent;
}

/** Stripe's minimum charge per currency (minor units): below it no deposit is asked. */
export const STRIPE_MINIMUM_MINOR = { RON: 200, EUR: 50 } as const;

/** Tags the deposit sessions in the Stripe Dashboard (a label with an 8-letter suffix). */
const DEPOSIT_INTEGRATION = 'easybook-deposit-kqzvmrta';

/** Stripe keeps a Checkout Session at least 30 minutes; EasyBook expires it at 15. */
const SESSION_MINUTES = 31;

type CheckoutSessionLike = {
  id: string;
  status: string | null;
  payment_status: string;
  payment_intent: string | { id: string } | null;
  client_secret?: string | null;
};

function sessionState(s: CheckoutSessionLike): DepositCheckoutState {
  const pi = s.payment_intent;
  return {
    sessionId: s.id,
    status: s.status === 'complete' ? 'complete' : s.status === 'expired' ? 'expired' : 'open',
    paid: s.payment_status === 'paid',
    paymentIntentId: typeof pi === 'string' ? pi : (pi?.id ?? null),
    clientSecret: s.status === 'open' ? (s.client_secret ?? null) : null,
  };
}

// ── The real gateway ───────────────────────────────────────────────────────────────────────

const ACCOUNT_INCLUDE = ['configuration.merchant', 'requirements'] as const;

type V2Account = Stripe.V2.Core.Account;

/** The EasyBook status from the v2 account (capability status, then the requirements). */
export function connectStatusOf(account: {
  configuration?: { merchant?: { capabilities?: { card_payments?: { status?: string } } } } | null;
  requirements?: { entries?: Array<{ awaiting_action_from?: string }> } | null;
}): ConnectAccountStatus {
  const card = account.configuration?.merchant?.capabilities?.card_payments?.status;
  if (card === 'active') return 'active';
  const userDue = (account.requirements?.entries ?? []).some(
    (e) => e.awaiting_action_from === 'user',
  );
  if (card === 'restricted' || card === 'rejected') return 'problems';
  // pending (or not yet reported): Stripe checks it, unless the salon still has fields to fill
  return userDue ? 'onboarding' : 'in_review';
}

function accountState(a: V2Account): ConnectAccountState {
  return {
    id: a.id,
    status: connectStatusOf(a as unknown as Parameters<typeof connectStatusOf>[0]),
    displayName: a.display_name ?? null,
  };
}

export class SdkConnectGateway implements ConnectGateway, DepositGateway {
  constructor(private readonly stripe: Stripe) {}

  async createAccount(input: {
    organizationId: string;
    displayName: string;
    contactEmail: string | null;
    idempotencyKey: string;
  }): Promise<ConnectAccountState> {
    const account = await this.stripe.v2.core.accounts.create(
      {
        display_name: input.displayName,
        ...(input.contactEmail ? { contact_email: input.contactEmail } : {}),
        dashboard: 'full',
        identity: { country: 'ro' },
        configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
        defaults: {
          currency: 'ron',
          responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' },
        },
        metadata: { ventora_organization_id: input.organizationId },
        include: [...ACCOUNT_INCLUDE],
      },
      { idempotencyKey: input.idempotencyKey },
    );
    return accountState(account);
  }

  async createAccountLink(input: {
    accountId: string;
    kind: 'onboarding' | 'update';
    refreshUrl: string;
    returnUrl: string;
  }): Promise<{ url: string; expiresAt: Date }> {
    const urls = { refresh_url: input.refreshUrl, return_url: input.returnUrl };
    const link = await this.stripe.v2.core.accountLinks.create({
      account: input.accountId,
      use_case:
        input.kind === 'onboarding'
          ? { type: 'account_onboarding', account_onboarding: urls }
          : { type: 'account_update', account_update: urls },
    });
    return { url: link.url, expiresAt: new Date(link.expires_at) };
  }

  async retrieveAccount(accountId: string): Promise<ConnectAccountState> {
    return accountState(
      await this.stripe.v2.core.accounts.retrieve(accountId, { include: [...ACCOUNT_INCLUDE] }),
    );
  }

  parseAccountNotification(
    rawBody: string,
    signature: string,
    secret: string,
  ): ConnectAccountNotification {
    const n = this.stripe.parseEventNotification(rawBody, signature, secret) as unknown as {
      id: string;
      type: string;
      related_object?: { id?: string; type?: string } | null;
    };
    const related = n.related_object;
    return {
      eventId: n.id,
      type: n.type,
      accountId: related?.type === 'v2.core.account' ? (related.id ?? null) : null,
    };
  }

  async createDepositCheckout(input: {
    accountId: string;
    amountMinor: number;
    currency: 'RON' | 'EUR';
    description: string;
    customerEmail: string | null;
    returnUrl: string;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<{ sessionId: string; clientSecret: string }> {
    const session = await this.stripe.checkout.sessions.create(
      {
        mode: 'payment',
        ui_mode: 'elements',
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: input.currency.toLowerCase(),
              unit_amount: input.amountMinor,
              product_data: { name: input.description },
            },
          },
        ],
        ...(input.customerEmail ? { customer_email: input.customerEmail } : {}),
        return_url: input.returnUrl,
        expires_at: Math.floor(Date.now() / 1000) + SESSION_MINUTES * 60,
        metadata: input.metadata,
        payment_intent_data: { metadata: input.metadata, description: input.description },
        integration_identifier: DEPOSIT_INTEGRATION,
      },
      { stripeAccount: input.accountId, idempotencyKey: input.idempotencyKey },
    );
    if (!session.client_secret) throw new Error('[billing] checkout session without client_secret');
    return { sessionId: session.id, clientSecret: session.client_secret };
  }

  async retrieveDepositCheckout(
    accountId: string,
    sessionId: string,
  ): Promise<DepositCheckoutState> {
    const s = await this.stripe.checkout.sessions.retrieve(
      sessionId,
      {},
      { stripeAccount: accountId },
    );
    return sessionState(s as unknown as CheckoutSessionLike);
  }

  async expireDepositCheckout(accountId: string, sessionId: string): Promise<DepositCheckoutState> {
    const current = await this.retrieveDepositCheckout(accountId, sessionId);
    if (current.status !== 'open') return current;
    try {
      const s = await this.stripe.checkout.sessions.expire(
        sessionId,
        {},
        { stripeAccount: accountId },
      );
      return sessionState(s as unknown as CheckoutSessionLike);
    } catch (err) {
      // completed in the meantime: Stripe refuses to expire it, and its state decides
      const again = await this.retrieveDepositCheckout(accountId, sessionId);
      if (again.status !== 'open') return again;
      throw err;
    }
  }

  async refundDeposit(input: {
    accountId: string;
    paymentIntentId: string;
    amountMinor?: number;
    idempotencyKey: string;
  }): Promise<{ refundId: string }> {
    const refund = await this.stripe.refunds.create(
      {
        payment_intent: input.paymentIntentId,
        ...(input.amountMinor === undefined ? {} : { amount: input.amountMinor }),
      },
      { stripeAccount: input.accountId, idempotencyKey: input.idempotencyKey },
    );
    return { refundId: refund.id };
  }

  async depositPayment(accountId: string, paymentIntentId: string): Promise<DepositPayment> {
    const pi = await this.stripe.paymentIntents.retrieve(
      paymentIntentId,
      { expand: ['latest_charge'] },
      { stripeAccount: accountId },
    );
    const charge =
      pi.latest_charge && typeof pi.latest_charge !== 'string' ? pi.latest_charge : null;
    const card = charge?.payment_method_details?.card ?? null;
    return {
      card: card?.last4 ? { brand: cardBrandName(card.brand ?? ''), last4: card.last4 } : null,
      receiptUrl: charge?.receipt_url ?? null,
    };
  }

  parseDepositEvent(rawBody: string, signature: string, secret: string): DepositEvent {
    const event = this.stripe.webhooks.constructEvent(rawBody, signature, secret);
    const object = event.data.object as unknown as Partial<CheckoutSessionLike> & {
      object?: string;
    };
    const state =
      object.object === 'checkout.session' && typeof object.id === 'string'
        ? sessionState(object as CheckoutSessionLike)
        : null;
    return {
      eventId: event.id,
      type: event.type,
      accountId: event.account ?? null,
      sessionId: state?.sessionId ?? null,
      paid: state?.paid ?? false,
      paymentIntentId: state?.paymentIntentId ?? null,
    };
  }
}

// ── Which gateway ──────────────────────────────────────────────────────────────────────────

let current: ConnectGateway | null = null;

/** The gateway in use: the tests set a fake; otherwise the SDK with STRIPE_SECRET_KEY. */
export function getConnectGateway(): ConnectGateway {
  if (current) return current;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error('[billing] STRIPE_SECRET_KEY is not set');
  current = new SdkConnectGateway(
    new Stripe(key, { maxNetworkRetries: 2, appInfo: { name: 'Ventora' } }),
  );
  return current;
}

export function setConnectGatewayForTests(gateway: ConnectGateway | null): void {
  current = gateway;
}

export class ConnectNotificationSignatureError extends Error {
  constructor() {
    super('Invalid Stripe Connect notification signature');
    this.name = 'ConnectNotificationSignatureError';
  }
}

/**
 * The webhook of the connected accounts' notifications (STRIPE_CONNECT_WEBHOOK_SECRET): the
 * account to read again, or null for another kind of object. A bad signature → the error class.
 */
export function parseConnectNotification(
  rawBody: string,
  signature: string | null,
): ConnectAccountNotification {
  const secret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
  if (!secret) throw new Error('[billing] STRIPE_CONNECT_WEBHOOK_SECRET is not set');
  try {
    return getConnectGateway().parseAccountNotification(rawBody, signature ?? '', secret);
  } catch {
    throw new ConnectNotificationSignatureError();
  }
}

// ── B.22b: which deposit gateway ───────────────────────────────────────────────────────────

let depositCurrent: DepositGateway | null = null;

/** The deposit gateway: the tests set a fake; otherwise the same SDK gateway as the accounts. */
export function getDepositGateway(): DepositGateway {
  if (depositCurrent) return depositCurrent;
  return getConnectGateway() as unknown as DepositGateway;
}

export function setDepositGatewayForTests(gateway: DepositGateway | null): void {
  depositCurrent = gateway;
}

export class DepositEventSignatureError extends Error {
  constructor() {
    super('Invalid Stripe Connect payment event signature');
    this.name = 'DepositEventSignatureError';
  }
}

/**
 * The webhook of the connected accounts' payment events (snapshot v1, STRIPE_CONNECT_PAYMENTS_
 * WEBHOOK_SECRET; another endpoint than the accounts' thin v2 notifications). A bad signature →
 * the error class.
 */
export function parseDepositEvent(rawBody: string, signature: string | null): DepositEvent {
  const secret = process.env.STRIPE_CONNECT_PAYMENTS_WEBHOOK_SECRET;
  if (!secret) throw new Error('[billing] STRIPE_CONNECT_PAYMENTS_WEBHOOK_SECRET is not set');
  try {
    return getDepositGateway().parseDepositEvent(rawBody, signature ?? '', secret);
  } catch {
    throw new DepositEventSignatureError();
  }
}
