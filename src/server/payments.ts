import crypto from 'crypto';
import Stripe from 'stripe';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  assessmentSessions,
  coupons,
  invoices,
  payments,
  subscriptionPlans,
  subscriptions,
  users,
} from '../db/schema.ts';
import { issueCertificateForSession } from './certificates.ts';
import { sendTransactionalEmail } from './email.ts';

export type SupportedCurrency = 'USD' | 'EUR' | 'GBP' | 'INR';
export type PaymentProvider = 'stripe' | 'razorpay' | 'paypal';

export function getPlanPriceCents(
  plan: typeof subscriptionPlans.$inferSelect,
  currency: SupportedCurrency
): number {
  switch (currency) {
    case 'EUR':
      return plan.priceEurCents;
    case 'GBP':
      return plan.priceGbpCents;
    case 'INR':
      return plan.priceInrPaise;
    case 'USD':
    default:
      return plan.priceUsdCents;
  }
}

export function formatMoney(amountCents: number, currency: string): string {
  const value = amountCents / 100;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency.toUpperCase(),
    }).format(value);
  } catch {
    return `${currency.toUpperCase()} ${value.toFixed(2)}`;
  }
}

export function getProviderAvailability() {
  return {
    stripe: {
      configured: Boolean(process.env.STRIPE_SECRET_KEY),
      webhookConfigured: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
      supportedCurrencies: ['USD', 'EUR', 'GBP', 'INR'],
    },
    razorpay: {
      configured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
      keyId: process.env.RAZORPAY_KEY_ID || null,
      supportedCurrencies: ['INR'],
    },
    paypal: {
      configured: Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET),
      supportedCurrencies: ['USD', 'EUR', 'GBP'],
    },
  };
}

export function getStripeClient(): Stripe | null {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

export async function validateCoupon(code: string, baseAmountCents: number) {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return { valid: false, discountCents: 0, coupon: null, error: 'Empty code' };

  const [coupon] = await db
    .select()
    .from(coupons)
    .where(and(eq(coupons.code, normalized), eq(coupons.isActive, true)))
    .limit(1);

  if (!coupon) {
    return { valid: false, discountCents: 0, coupon: null, error: 'Coupon code not found or inactive.' };
  }
  if (coupon.validUntil && new Date(coupon.validUntil) < new Date()) {
    return { valid: false, discountCents: 0, coupon: null, error: 'Coupon has expired.' };
  }
  if (coupon.maxRedemptions !== null && coupon.redemptionCount >= coupon.maxRedemptions) {
    return { valid: false, discountCents: 0, coupon: null, error: 'Coupon redemption limit reached.' };
  }

  let discountCents = 0;
  if (coupon.discountType === 'percent') {
    discountCents = Math.round((baseAmountCents * Math.min(100, coupon.discountValue)) / 100);
  } else {
    discountCents = Math.min(baseAmountCents, coupon.discountValue);
  }

  return { valid: true, discountCents, coupon, error: null };
}

export async function hasActivePremiumAccess(userId: number): Promise<boolean> {
  const subs = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId))
    .orderBy(desc(subscriptions.createdAt));

  const now = new Date();
  for (const sub of subs) {
    if (sub.status === 'active' || sub.status === 'trialing') {
      if (sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) < now) {
        // Auto-expire lapsed subscription
        await db
          .update(subscriptions)
          .set({ status: 'expired', updatedAt: now })
          .where(eq(subscriptions.id, sub.id));
        continue;
      }
      return true;
    }
  }
  return false;
}

export async function fulfillConfirmedPayment(params: {
  paymentId: number;
  providerPaymentId: string;
  providerSubscriptionId?: string | null;
  providerCustomerId?: string | null;
  baseUrl: string;
}) {
  const [payment] = await db
    .select()
    .from(payments)
    .where(eq(payments.id, params.paymentId))
    .limit(1);

  if (!payment) throw new Error('Payment record not found.');
  if (payment.status === 'succeeded') {
    return { alreadyFulfilled: true, payment };
  }

  const [user] = await db.select().from(users).where(eq(users.id, payment.userId)).limit(1);
  const [plan] = payment.planId
    ? await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, payment.planId)).limit(1)
    : [undefined];

  const now = new Date();

  await db
    .update(payments)
    .set({
      status: 'succeeded',
      providerPaymentId: params.providerPaymentId,
    })
    .where(eq(payments.id, payment.id));

  // Increment coupon usage if applied
  if (payment.couponId) {
    const [c] = await db.select().from(coupons).where(eq(coupons.id, payment.couponId)).limit(1);
    if (c) {
      await db
        .update(coupons)
        .set({ redemptionCount: c.redemptionCount + 1 })
        .where(eq(coupons.id, c.id));
    }
  }

  // Activate subscription if applicable
  let subscriptionId = payment.subscriptionId;
  if (subscriptionId && plan && plan.billingInterval !== 'one_time') {
    const periodEnd = new Date(now);
    if (plan.trialDays > 0) {
      periodEnd.setDate(periodEnd.getDate() + plan.trialDays);
    } else if (plan.billingInterval === 'year') {
      periodEnd.setFullYear(periodEnd.getFullYear() + 1);
    } else {
      periodEnd.setMonth(periodEnd.getMonth() + 1);
    }

    await db
      .update(subscriptions)
      .set({
        status: plan.trialDays > 0 ? 'trialing' : 'active',
        providerSubscriptionId: params.providerSubscriptionId || null,
        providerCustomerId: params.providerCustomerId || null,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        updatedAt: now,
      })
      .where(eq(subscriptions.id, subscriptionId));
  }

  // Generate invoice receipt
  const invoiceNumber = `INV-${now.getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const [invoice] = await db
    .insert(invoices)
    .values({
      invoiceNumber,
      userId: payment.userId,
      paymentId: payment.id,
      subscriptionId: subscriptionId ?? null,
      amountCents: payment.amountCents,
      currency: payment.currency,
      status: 'paid',
      lineItemsJson: JSON.stringify([
        {
          description: plan ? plan.name : 'CogniMetric Digital Access',
          amountCents: payment.amountCents,
          discountCents: payment.discountCents,
          currency: payment.currency,
        },
      ]),
    })
    .returning();

  // Unlock assessment session & issue digital certificate if linked
  let issuedCertificate = null;
  if (payment.sessionId) {
    await db
      .update(assessmentSessions)
      .set({
        userId: payment.userId,
        isUnlocked: true,
        unlockedVia: plan?.tier === 'premium' ? 'premium_membership' : 'certificate_plan',
      })
      .where(eq(assessmentSessions.id, payment.sessionId));

    issuedCertificate = await issueCertificateForSession(payment.sessionId, payment.userId);
  }

  // Dispatch transactional emails
  if (user) {
    await sendTransactionalEmail({
      userId: user.id,
      to: user.email,
      templateKey: 'payment_confirmed',
      subject: `Payment Receipt ${invoiceNumber} — CogniMetric`,
      headline: 'Payment Confirmed',
      bodyLines: [
        `Thank you for your order. We have received ${formatMoney(payment.amountCents, payment.currency)} for ${plan?.name || 'CogniMetric Access'}.`,
        `Invoice Number: ${invoiceNumber}`,
        'Your billing history and downloadable receipts are available anytime in your Dashboard.',
      ],
      ctaLabel: 'Open Your Dashboard',
      ctaUrl: `${params.baseUrl}/dashboard`,
    });

    if (subscriptionId && plan && plan.billingInterval !== 'one_time') {
      await sendTransactionalEmail({
        userId: user.id,
        to: user.email,
        templateKey: 'subscription_activated',
        subject: `Your ${plan.name} is Now Active`,
        headline: 'Subscription Activated',
        bodyLines: [
          `Your ${plan.name} subscription is now active.`,
          `Recurring rate: ${formatMoney(getPlanPriceCents(plan, payment.currency as SupportedCurrency), payment.currency)} per ${plan.billingInterval}.`,
          'You can manage or cancel your subscription online anytime from Dashboard > Billing.',
        ],
        ctaLabel: 'Manage Subscription',
        ctaUrl: `${params.baseUrl}/dashboard`,
      });
    }

    if (issuedCertificate) {
      await sendTransactionalEmail({
        userId: user.id,
        to: user.email,
        templateKey: 'certificate_issued',
        subject: `Certificate Issued: ${issuedCertificate.certificateNumber}`,
        headline: 'Your Digital Certificate & Full Report Are Ready',
        bodyLines: [
          `Certificate ID: ${issuedCertificate.certificateNumber}`,
          `Reported Result: ${issuedCertificate.reportedScore} (${issuedCertificate.scoreLabel})`,
          'You can download your print-grade PDF certificate or share your public QR verification link from your Dashboard.',
        ],
        ctaLabel: 'View Certificate',
        ctaUrl: `${params.baseUrl}/verify/${issuedCertificate.certificateNumber}`,
      });
    }
  }

  return { alreadyFulfilled: false, payment, invoice, issuedCertificate };
}

export async function recordFailedPayment(paymentId: number, reason: string, baseUrl: string) {
  const [payment] = await db
    .select()
    .from(payments)
    .where(eq(payments.id, paymentId))
    .limit(1);
  if (!payment) return;

  await db
    .update(payments)
    .set({ status: 'failed', failureReason: reason })
    .where(eq(payments.id, paymentId));

  if (payment.subscriptionId) {
    await db
      .update(subscriptions)
      .set({ status: 'past_due', updatedAt: new Date() })
      .where(eq(subscriptions.id, payment.subscriptionId));
  }

  const [user] = await db.select().from(users).where(eq(users.id, payment.userId)).limit(1);
  if (user) {
    await sendTransactionalEmail({
      userId: user.id,
      to: user.email,
      templateKey: 'payment_failed',
      subject: 'Action Required: Payment Unsuccessful — CogniMetric',
      headline: 'Your Payment Could Not Be Processed',
      bodyLines: [
        `We were unable to process your payment of ${formatMoney(payment.amountCents, payment.currency)}.`,
        `Reason reported by payment gateway: ${reason}`,
        'No funds were captured. You may retry checkout or select another payment method at your convenience.',
      ],
      ctaLabel: 'Return to Billing',
      ctaUrl: `${baseUrl}/dashboard`,
    });
  }
}

export async function createRazorpayOrder(params: {
  amountPaise: number;
  currency: string;
  receipt: string;
  notes: Record<string, string>;
}) {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    throw new Error('Razorpay credentials are not configured on the server.');
  }
  const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${authHeader}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: params.amountPaise,
      currency: params.currency,
      receipt: params.receipt,
      notes: params.notes,
    }),
  });
  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Razorpay order creation failed: ${errText}`);
  }
  return response.json() as Promise<{ id: string; amount: number; currency: string }>;
}

export function verifyRazorpaySignature(orderId: string, paymentId: string, signature: string): boolean {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function createPayPalOrder(params: {
  amountCents: number;
  currency: string;
  description: string;
  returnUrl: string;
  cancelUrl: string;
}) {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
  const apiBase = process.env.PAYPAL_API_BASE || 'https://api-m.sandbox.paypal.com';
  if (!clientId || !clientSecret) {
    throw new Error('PayPal credentials are not configured on the server.');
  }

  const tokenRes = await fetch(`${apiBase}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!tokenRes.ok) {
    throw new Error('Failed to authenticate with PayPal REST API.');
  }
  const tokenJson = (await tokenRes.json()) as { access_token: string };

  const orderRes = await fetch(`${apiBase}/v2/checkout/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenJson.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [
        {
          description: params.description,
          amount: {
            currency_code: params.currency,
            value: (params.amountCents / 100).toFixed(2),
          },
        },
      ],
      application_context: {
        return_url: params.returnUrl,
        cancel_url: params.cancelUrl,
        brand_name: 'CogniMetric',
        user_action: 'PAY_NOW',
      },
    }),
  });
  if (!orderRes.ok) {
    const errText = await orderRes.text();
    throw new Error(`PayPal order creation failed: ${errText}`);
  }
  return orderRes.json() as Promise<{
    id: string;
    links: Array<{ href: string; rel: string }>;
  }>;
}
