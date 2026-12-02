import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { AlertCircle, Check, CreditCard, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '../lib/authContext';

interface PlanItem {
  id: number;
  code: string;
  name: string;
  tier: string;
  billingInterval: string;
  priceUsdCents: number;
  priceEurCents: number;
  priceGbpCents: number;
  priceInrPaise: number;
  trialDays: number;
  trialPriceUsdCents: number;
  description: string;
  features: string[];
}

interface ProviderInfo {
  stripe: { configured: boolean; webhookConfigured: boolean; supportedCurrencies: string[] };
  razorpay: { configured: boolean; keyId: string | null; supportedCurrencies: string[] };
  paypal: { configured: boolean; supportedCurrencies: string[] };
}

type Currency = 'USD' | 'EUR' | 'GBP' | 'INR';
type Provider = 'stripe' | 'razorpay' | 'paypal';

function getPriceCents(plan: PlanItem, currency: Currency): number {
  switch (currency) {
    case 'EUR':
      return plan.priceEurCents;
    case 'GBP':
      return plan.priceGbpCents;
    case 'INR':
      return plan.priceInrPaise;
    default:
      return plan.priceUsdCents;
  }
}

function fmtMoney(cents: number, currency: Currency): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
  }).format(cents / 100);
}

export function PricingCheckoutPage() {
  const { user, apiFetch } = useAuth();
  const [location, navigate] = useLocation();
  const searchStr = useSearch();
  const params = new URLSearchParams(searchStr);

  const initialPlan = params.get('plan') || 'certificate_one_time';
  const initialCurrency = (params.get('currency') as Currency) || 'USD';
  const sessionToken = params.get('sessionToken') || undefined;
  const canceledFlag = params.get('checkout') === 'canceled';

  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [providers, setProviders] = useState<ProviderInfo | null>(null);
  const [selectedCode, setSelectedCode] = useState(initialPlan);
  const [currency, setCurrency] = useState<Currency>(initialCurrency);
  const [provider, setProvider] = useState<Provider>('stripe');
  const [couponInput, setCouponInput] = useState('');
  const [couponApplied, setCouponApplied] = useState<{
    code: string;
    discountCents: number;
    finalAmountCents: number;
  } | null>(null);
  const [couponMsg, setCouponMsg] = useState<string | null>(null);

  const [consentAccepted, setConsentAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/bootstrap')
      .then((r) => r.json())
      .then((d) => {
        setPlans(d.plans || []);
        setProviders(d.providers || null);
      })
      .catch(() => {});
  }, []);

  const paidPlans = useMemo(() => plans.filter((p) => p.tier !== 'free'), [plans]);
  const selectedPlan = useMemo(
    () => paidPlans.find((p) => p.code === selectedCode) || paidPlans[0] || null,
    [paidPlans, selectedCode]
  );

  // Switch provider automatically if INR chosen and Razorpay is configured
  useEffect(() => {
    if (provider === 'razorpay' && currency !== 'INR') {
      setProvider('stripe');
    }
    if (provider === 'paypal' && currency === 'INR') {
      setProvider('stripe');
    }
  }, [currency, provider]);

  // Reset coupon when plan or currency changes
  useEffect(() => {
    setCouponApplied(null);
    setCouponMsg(null);
  }, [selectedCode, currency]);

  const applyCoupon = async () => {
    if (!selectedPlan || !couponInput.trim()) return;
    setCouponMsg(null);
    try {
      const res = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: couponInput.trim(),
          planCode: selectedPlan.code,
          currency,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setCouponApplied(null);
        setCouponMsg(d.error || 'Invalid coupon code.');
      } else {
        setCouponApplied({
          code: d.code,
          discountCents: d.discountCents,
          finalAmountCents: d.finalAmountCents,
        });
        setCouponMsg(`Coupon ${d.code} applied (-${fmtMoney(d.discountCents, currency)}).`);
      }
    } catch {
      setCouponMsg('Could not verify coupon right now.');
    }
  };

  const handleCheckout = async () => {
    if (!selectedPlan) return;
    if (!user) {
      const target = `/checkout?plan=${selectedPlan.code}&currency=${currency}${
        sessionToken ? `&sessionToken=${encodeURIComponent(sessionToken)}` : ''
      }`;
      navigate(`/login?next=${encodeURIComponent(target)}`);
      return;
    }
    if (!consentAccepted) {
      setError('Please check the billing authorization box confirming the full price and renewal terms.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const idempotencyKey = `cm_${user.id}_${selectedPlan.code}_${Date.now()}`;
      const res = await apiFetch<{
        provider: Provider;
        checkoutUrl?: string;
        orderId?: string;
        paymentId: number;
      }>('/api/checkout/create', {
        method: 'POST',
        body: JSON.stringify({
          planCode: selectedPlan.code,
          provider,
          currency,
          sessionToken,
          couponCode: couponApplied?.code,
          idempotencyKey,
          consentAccepted: true,
          consentTermsVersion: '2026-01',
        }),
      });

      if (res.checkoutUrl) {
        window.location.assign(res.checkoutUrl);
      } else if (res.provider === 'razorpay' && res.orderId) {
        setError(
          `Razorpay order ${res.orderId} created cleanly on server. Complete checkout using your Razorpay Checkout widget integration.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize checkout.');
    } finally {
      setSubmitting(false);
    }
  };

  const basePriceCents = selectedPlan ? getPriceCents(selectedPlan, currency) : 0;
  const isRecurring =
    selectedPlan?.billingInterval === 'month' || selectedPlan?.billingInterval === 'year';
  const dueTodayBase =
    selectedPlan && selectedPlan.trialDays > 0 && selectedPlan.trialPriceUsdCents > 0 && currency === 'USD'
      ? selectedPlan.trialPriceUsdCents
      : basePriceCents;
  const dueTodayFinal = couponApplied
    ? Math.max(0, dueTodayBase - couponApplied.discountCents)
    : dueTodayBase;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
        <div>
          <p className="text-xs font-semibold text-blue-700">
            {location === '/checkout' ? 'Secure Transparent Checkout' : 'International Plans & Billing'}
          </p>
          <h1 className="mt-1.5 font-display font-bold text-3xl sm:text-4xl text-slate-900 tracking-tight">
            {location === '/checkout' ? 'Review Plan & Authorize Payment' : 'Pricing & Membership'}
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-2xl">
            Every charge, trial duration, and renewal rate is displayed transparently before you
            authorize payment.
          </p>
        </div>

        <div
          className="inline-flex items-center p-1 bg-slate-100 rounded-lg self-start sm:self-auto"
          role="group"
          aria-label="Currency selector"
        >
          {(['USD', 'EUR', 'GBP', 'INR'] as Currency[]).map((curr) => (
            <button
              key={curr}
              type="button"
              onClick={() => setCurrency(curr)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                currency === curr
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {curr}
            </button>
          ))}
        </div>
      </div>

      {canceledFlag && (
        <div className="mt-6 p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
          Checkout was canceled before authorization. No charges were made.
        </div>
      )}

      <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Plan Selection Cards */}
        <div className="lg:col-span-7 space-y-4">
          {paidPlans.map((plan) => {
            const active = selectedPlan?.code === plan.code;
            const price = getPriceCents(plan, currency);
            return (
              <div
                key={plan.code}
                onClick={() => setSelectedCode(plan.code)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') setSelectedCode(plan.code);
                }}
                className={`p-6 rounded-2xl border transition-all cursor-pointer ${
                  active
                    ? 'border-blue-700 bg-blue-50/30 ring-1 ring-blue-700'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="text-xs font-semibold text-blue-700">
                      {plan.billingInterval === 'one_time'
                        ? 'One-Time Payment · No Renewal'
                        : plan.billingInterval === 'year'
                          ? 'Annual Recurring Membership'
                          : 'Monthly Recurring Membership'}
                    </div>
                    <h2 className="mt-1 font-display font-bold text-xl text-slate-900">
                      {plan.name}
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">{plan.description}</p>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {fmtMoney(price, currency)}
                    </div>
                    <div className="text-xs text-slate-500">
                      {plan.billingInterval === 'one_time'
                        ? 'single payment'
                        : `per ${plan.billingInterval}`}
                    </div>
                  </div>
                </div>

                {plan.trialDays > 0 && (
                  <div className="mt-3 text-xs text-slate-700 bg-white border border-slate-200 rounded-lg px-3 py-2">
                    Includes a {plan.trialDays}-day introductory trial (
                    {currency === 'USD' && plan.trialPriceUsdCents > 0
                      ? `${fmtMoney(plan.trialPriceUsdCents, 'USD')} today`
                      : fmtMoney(price, currency)}
                    ), automatically renewing at {fmtMoney(price, currency)}/{plan.billingInterval}{' '}
                    unless canceled online before the trial ends.
                  </div>
                )}

                <ul className="mt-4 pt-4 border-t border-slate-200/70 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
                  {plan.features.map((f, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <Check className="w-3.5 h-3.5 text-blue-700 mt-0.5 shrink-0" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        {/* Right: Transparent Order Summary & Payment Authorization */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 shadow-sm sticky top-20">
          <h3 className="font-display font-bold text-lg text-slate-900">Order & Billing Summary</h3>

          {selectedPlan && (
            <div className="mt-4 space-y-3 text-sm pb-5 border-b border-slate-200">
              <div className="flex justify-between">
                <span className="text-slate-600">{selectedPlan.name}</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {fmtMoney(dueTodayBase, currency)}
                </span>
              </div>
              {couponApplied && (
                <div className="flex justify-between text-emerald-700">
                  <span>Coupon ({couponApplied.code})</span>
                  <span className="font-mono font-semibold tabular-nums">
                    -{fmtMoney(couponApplied.discountCents, currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between pt-3 border-t border-slate-100 text-base font-bold text-slate-900">
                <span>Due Today</span>
                <span className="font-mono text-blue-700 tabular-nums">
                  {fmtMoney(dueTodayFinal, currency)}
                </span>
              </div>
              {isRecurring && (
                <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                  <strong>Recurring Renewal Disclosure:</strong>{' '}
                  {selectedPlan.trialDays > 0
                    ? `After your ${selectedPlan.trialDays}-day introductory trial, your subscription renews automatically at ${fmtMoney(basePriceCents, currency)} every ${selectedPlan.billingInterval} until canceled.`
                    : `Automatically renews at ${fmtMoney(basePriceCents, currency)} every ${selectedPlan.billingInterval} until canceled.`}{' '}
                  Cancel anytime online in one click from your Dashboard.
                </div>
              )}
            </div>
          )}

          {/* Coupon Box */}
          <div className="mt-5">
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Promotional Coupon Code (Optional — e.g. WELCOME20)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value)}
                placeholder="Enter code"
                className="flex-1 px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                onClick={applyCoupon}
                className="px-4 py-2 text-xs font-semibold text-slate-800 border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Apply
              </button>
            </div>
            {couponMsg && <p className="mt-1.5 text-xs text-blue-700">{couponMsg}</p>}
          </div>

          {/* Payment Gateway Selector */}
          <div className="mt-5">
            <label className="block text-xs font-medium text-slate-700 mb-2">
              Payment Gateway
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['stripe', 'paypal', 'razorpay'] as Provider[]).map((gw) => {
                const disabledForCurrency =
                  (gw === 'razorpay' && currency !== 'INR') ||
                  (gw === 'paypal' && currency === 'INR');
                const isConfigured = providers?.[gw]?.configured;
                return (
                  <button
                    key={gw}
                    type="button"
                    disabled={disabledForCurrency}
                    onClick={() => setProvider(gw)}
                    className={`p-2.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      provider === gw
                        ? 'border-blue-700 bg-blue-50 text-blue-800'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="capitalize">{gw}</div>
                    <div className="text-[10px] font-normal text-slate-500 mt-0.5">
                      {isConfigured ? 'Live Ready' : 'Setup Needed'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mandatory Explicit Consent Checkbox */}
          <label className="mt-5 flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={consentAccepted}
              onChange={(e) => setConsentAccepted(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-blue-700 shrink-0"
            />
            <span className="text-xs text-slate-700 leading-relaxed">
              I explicitly authorize CogniMetric Assessment Services Ltd. to charge{' '}
              <strong>{fmtMoney(dueTodayFinal, currency)}</strong> today
              {isRecurring && selectedPlan
                ? ` and automatically renew at ${fmtMoney(basePriceCents, currency)}/${selectedPlan.billingInterval} unless canceled`
                : ' as a one-time payment'}
              . I have reviewed the{' '}
              <Link href="/legal/subscription" className="underline text-blue-700">
                Subscription Terms
              </Link>
              ,{' '}
              <Link href="/legal/cancellation" className="underline text-blue-700">
                Cancellation Policy
              </Link>
              , and{' '}
              <Link href="/legal/refund" className="underline text-blue-700">
                Refund Policy
              </Link>
              .
            </span>
          </label>

          {error && (
            <div className="mt-4 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            disabled={submitting}
            onClick={handleCheckout}
            className="mt-5 w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
          >
            <CreditCard className="w-4 h-4" />
            <span>
              {submitting
                ? 'Connecting to Gateway...'
                : !user
                  ? 'Sign In to Authorize Checkout'
                  : `Authorize & Proceed (${fmtMoney(dueTodayFinal, currency)})`}
            </span>
          </button>

          <div className="mt-4 flex items-center justify-center gap-4 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Lock className="w-3.5 h-3.5" /> TLS Encrypted
            </span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" /> Zero Hidden Charges
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
