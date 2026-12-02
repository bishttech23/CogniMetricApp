import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import {
  ArrowRight,
  Award,
  BookOpen,
  Box,
  Brain,
  Calculator,
  Check,
  ChevronDown,
  ClipboardCheck,
  GitBranch,
  LayoutGrid,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { BellCurveChart } from '../components/BellCurveChart';
import { CertificateCard } from '../components/CertificateCard';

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

interface BootstrapData {
  homepage: Record<string, string>;
  faqs: Array<{ key: string; question: string; answer: string }>;
  plans: PlanItem[];
  reviews: Array<{
    id: number;
    displayName: string;
    roleOrLocation: string;
    rating: number;
    comment: string;
    createdAt: string;
  }>;
}

const DOMAINS = [
  {
    key: 'pattern',
    icon: LayoutGrid,
    title: 'Pattern Recognition',
    desc: 'Progressive 3×3 geometric matrices and multi-rule visual sequences measuring abstract fluid reasoning without cultural or language bias.',
  },
  {
    key: 'logical',
    icon: GitBranch,
    title: 'Logical Reasoning',
    desc: 'Syllogistic deduction, contrapositive inference, constraint ordering, and analytical truth evaluation under structured premises.',
  },
  {
    key: 'numerical',
    icon: Calculator,
    title: 'Numerical Reasoning',
    desc: 'Quantitative series, proportional rate problems, and multi-step arithmetic relationships testing mathematical fluency.',
  },
  {
    key: 'spatial',
    icon: Box,
    title: 'Spatial Reasoning',
    desc: 'Mental rotation, reflection transformations, 3D cube slicing, and geometric net folding evaluating visual-spatial manipulation.',
  },
  {
    key: 'verbal',
    icon: BookOpen,
    title: 'Verbal Reasoning',
    desc: 'Conceptual analogies, semantic precision, logical equivalence, and lexical classification measuring structured verbal comprehension.',
  },
  {
    key: 'memory',
    icon: Brain,
    title: 'Working Memory',
    desc: 'Sequential mental transformations, symbolic cipher tracking, and multi-variable state updates gauging active cognitive retention.',
  },
];

const SAMPLE_DOMAINS = [
  { name: 'Pattern Recognition', index: 128, pct: 86 },
  { name: 'Logical Reasoning', index: 124, pct: 81 },
  { name: 'Spatial Reasoning', index: 121, pct: 77 },
  { name: 'Numerical Reasoning', index: 118, pct: 72 },
  { name: 'Verbal Reasoning', index: 116, pct: 70 },
  { name: 'Working Memory', index: 112, pct: 64 },
];

type Currency = 'USD' | 'EUR' | 'GBP' | 'INR';

function formatPlanPrice(plan: PlanItem, currency: Currency): string {
  const cents =
    currency === 'EUR'
      ? plan.priceEurCents
      : currency === 'GBP'
        ? plan.priceGbpCents
        : currency === 'INR'
          ? plan.priceInrPaise
          : plan.priceUsdCents;
  if (cents === 0) return 'Free';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

export function HomePage() {
  const [, navigate] = useLocation();
  const [data, setData] = useState<BootstrapData | null>(null);
  const [currency, setCurrency] = useState<Currency>('USD');
  const [openFaq, setOpenFaq] = useState<string | null>('faq_1');

  useEffect(() => {
    fetch('/api/bootstrap')
      .then((r) => r.json())
      .then((d: BootstrapData) => setData(d))
      .catch(() => {});
  }, []);

  const heroHeadline =
    data?.homepage?.homepage_hero_headline || 'Discover Your Intelligence. Understand Your Mind.';
  const heroSub =
    data?.homepage?.homepage_hero_subheadline ||
    'Complete a structured 42-item cognitive reasoning assessment spanning six analytical domains. Review transparent, difficulty-weighted scoring and earn a QR-verifiable digital certificate.';

  return (
    <div className="bg-white">
      {/* 1. HERO SECTION */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 pb-20 lg:pt-20 lg:pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
          <div className="lg:col-span-6">
            <p className="text-sm font-medium text-blue-700">
              International Online Cognitive Assessment · Adults 18+
            </p>
            <h1 className="mt-4 font-display font-extrabold tracking-tight text-slate-900 text-4xl sm:text-5xl lg:text-[3.35rem] leading-[1.08]">
              {heroHeadline}
            </h1>
            <p className="mt-6 text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
              {heroSub}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                href="/test"
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <span>Take the IQ Test</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="#certificate-preview"
                className="inline-flex items-center justify-center px-6 py-3.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:border-slate-400 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
              >
                Explore Your Certificate
              </a>
            </div>

            <div className="mt-8 pt-6 border-t border-slate-200 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-500">
              <span>42 Original Items</span>
              <span aria-hidden="true">·</span>
              <span>6 Cognitive Domains</span>
              <span aria-hidden="true">·</span>
              <span>35-Minute Pacing</span>
              <span aria-hidden="true">·</span>
              <span>QR-Verified PDF Certificates</span>
            </div>
          </div>

          {/* Right Hero Focal Anchor: Illustrative Live Score & Certificate Preview */}
          <div className="lg:col-span-6">
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 sm:p-6">
              <div className="flex items-center justify-between text-xs text-slate-500 pb-4 mb-4 border-b border-slate-200">
                <span className="font-medium text-slate-900">Sample Assessment Profile</span>
                <span>Illustrative Preview · Not a Live User Score</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
                <div className="sm:col-span-5">
                  <div className="text-xs text-slate-500">Estimated Cognitive Index</div>
                  <div className="mt-1 font-mono text-5xl font-bold text-blue-700 tabular-nums">
                    124
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    High Performance Band
                  </div>
                  <div className="mt-2 text-xs text-slate-500 leading-relaxed tabular-nums">
                    94.5th percentile on 100-mean / 15-SD calibration model
                  </div>
                </div>
                <div className="sm:col-span-7">
                  <BellCurveChart score={124} height={145} />
                </div>
              </div>

              <div className="mt-5 pt-5 border-t border-slate-200 grid grid-cols-3 gap-3 text-xs">
                <div>
                  <div className="text-slate-500">Pattern Matrix</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">128</div>
                </div>
                <div>
                  <div className="text-slate-500">Logical Deduction</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">124</div>
                </div>
                <div>
                  <div className="text-slate-500">Spatial Rotation</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">121</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. HOW IT WORKS */}
      <section id="how-it-works" className="bg-slate-50 border-y border-slate-200 py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <h2 className="font-display font-bold text-3xl text-slate-900 tracking-tight">
              How It Works
            </h2>
            <p className="mt-3 text-base text-slate-600">
              A clear, uninterrupted testing experience designed for scientific transparency from
              first question to verified certificate.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="bg-white border border-slate-200 rounded-xl p-7">
              <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-700">
                <ClipboardCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 font-display font-bold text-lg text-slate-900">
                Complete the IQ Assessment
              </h3>
              <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
                Answer 42 original, progressive-difficulty items across six reasoning domains,
                delivered in a unique difficulty-tiered sequence per session with automatic resume.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-7">
              <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-700">
                <SlidersHorizontal className="w-5 h-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 font-display font-bold text-lg text-slate-900">
                Difficulty-Weighted Scoring
              </h3>
              <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
                Upon submission, our scoring engine immediately computes your exact cognitive index,
                reference distribution percentile, and six-domain strengths profile.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-7">
              <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-700">
                <Award className="w-5 h-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 font-display font-bold text-lg text-slate-900">
                Unlock Your Score & Certificate
              </h3>
              <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
                Choose a one-time Certificate Plan or Premium Membership to reveal your exact IQ
                score, full six-domain report, answer explanations, and QR-verifiable PDF
                certificate.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 3. ASSESSMENT OVERVIEW (6 COGNITIVE DOMAINS) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="max-w-2xl">
            <h2 className="font-display font-bold text-3xl text-slate-900 tracking-tight">
              Six Structured Cognitive Domains
            </h2>
            <p className="mt-3 text-base text-slate-600">
              Every CogniMetric assessment balances non-verbal fluid reasoning, analytical deduction,
              quantitative logic, and active memory capacity.
            </p>
          </div>
          <Link
            href="/test"
            className="text-sm font-semibold text-blue-700 hover:text-blue-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <span>Begin 42-Item Assessment</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="mt-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10">
          {DOMAINS.map((d) => {
            const Icon = d.icon;
            return (
              <div key={d.key} className="pt-5 border-t border-slate-200">
                <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-700">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </div>
                <h3 className="mt-3.5 font-display font-bold text-lg text-slate-900">{d.title}</h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">{d.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. SAMPLE IQ RESULTS PREVIEW */}
      <section className="bg-slate-50 border-y border-slate-200 py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <h2 className="font-display font-bold text-3xl text-slate-900 tracking-tight">
              Transparent, Multi-Domain Results
            </h2>
            <p className="mt-3 text-base text-slate-600">
              Below is an illustrative preview of how your completed results page presents your
              score distribution, percentile band, and domain strengths.
            </p>
          </div>

          <div className="mt-10 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-6">
              <div className="flex items-baseline justify-between pb-4 border-b border-slate-100">
                <div>
                  <div className="text-xs text-slate-500">Illustrative Sample Score</div>
                  <div className="mt-1 flex items-baseline gap-3">
                    <span className="font-mono text-4xl font-bold text-blue-700 tabular-nums">
                      124
                    </span>
                    <span className="text-sm font-semibold text-slate-900">
                      94.5th Percentile (Calibration Model)
                    </span>
                  </div>
                </div>
                <span className="font-mono text-xs text-slate-500">Mean 100 · SD 15</span>
              </div>

              <div className="mt-4">
                <BellCurveChart score={124} height={210} />
              </div>

              <p className="mt-4 text-xs text-slate-500 leading-relaxed">
                Scientific honesty: Until a stratified general-population norming study is activated
                for a test version, CogniMetric clearly labels results as Experimental Cognitive
                Performance Indicators rather than clinically diagnosed IQ scores.
              </p>
            </div>

            <div className="lg:col-span-6 space-y-4">
              <div className="text-sm font-display font-bold text-slate-900">
                Sample Cognitive Domain Breakdown
              </div>
              {SAMPLE_DOMAINS.map((item) => (
                <div key={item.name} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">{item.name}</span>
                    <span className="font-mono text-slate-600 tabular-nums">
                      Index {item.index} · {item.pct}%
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-700 rounded-full"
                      style={{ width: `${item.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 5. CERTIFICATE PREVIEW */}
      <section id="certificate-preview" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-5">
            <h2 className="font-display font-bold text-3xl text-slate-900 tracking-tight">
              Verifiable Digital IQ Certificate
            </h2>
            <p className="mt-4 text-base text-slate-600 leading-relaxed">
              Every issued certificate is generated as a high-resolution vector PDF carrying a
              unique registry ID, cryptographic signature hash, and scannable QR verification code.
            </p>
            <ul className="mt-6 space-y-3 text-sm text-slate-700">
              <li className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
                <span>Public verification at <span className="font-mono text-xs">/verify/CERTIFICATE-ID</span></span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
                <span>Privacy-preserving display controls (Full Name, Initials, or Anonymous)</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
                <span>Tamper-evident registry with audit-logged verification and revocation status</span>
              </li>
            </ul>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link
                href="/verify"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-slate-800 border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors"
              >
                <ShieldCheck className="w-4 h-4 text-blue-700" />
                <span>Open Verification Portal</span>
              </Link>
              <Link
                href="/test"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
              >
                <span>Earn Your Certificate</span>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-7">
            <CertificateCard
              recipientName="Elena Rostova"
              reportedScore={124}
              scoreLabel="Estimated Cognitive Performance Index (Experimental)"
              percentile={94.5}
              assessmentDate="November 30, 2026"
              certificateNumber="CM-2026-SAMPLE01"
              isSample
            />
          </div>
        </div>
      </section>

      {/* 6. WHY CHOOSE US (WITH EDITORIAL PHOTOGRAPHY) */}
      <section className="bg-slate-50 border-y border-slate-200 py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between">
              <div>
                <h2 className="font-display font-bold text-3xl text-slate-900 tracking-tight">
                  Built on Psychometric Rigor and Honest Billing
                </h2>
                <p className="mt-4 text-base text-slate-600 leading-relaxed">
                  Online IQ platforms often hide scoring assumptions or bury recurring charges in
                  fine print. CogniMetric is engineered around full transparency.
                </p>
              </div>

              <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div className="pt-4 border-t border-slate-200">
                  <h3 className="font-display font-bold text-base text-slate-900">
                    Structured Assessments
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-600">
                    42 original items with progressive 1–5 difficulty weighting and versioned item
                    traceability.
                  </p>
                </div>
                <div className="pt-4 border-t border-slate-200">
                  <h3 className="font-display font-bold text-base text-slate-900">
                    Transparent Scoring
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-600">
                    Modular norm architecture that clearly distinguishes provisional calibration
                    from validated population norms.
                  </p>
                </div>
                <div className="pt-4 border-t border-slate-200">
                  <h3 className="font-display font-bold text-base text-slate-900">
                    Personalized Reports
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-600">
                    Downloadable PDF breakdowns with domain strengths, item explanations, and
                    growth areas.
                  </p>
                </div>
                <div className="pt-4 border-t border-slate-200">
                  <h3 className="font-display font-bold text-base text-slate-900">
                    Secure Verification
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-600">
                    Public QR verification registry with cryptographic signatures and user privacy
                    controls.
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[300px] rounded-2xl overflow-hidden border border-slate-200 bg-slate-100">
                <img
                  src="/src/assets/images/methodology_studio_architecture_1796057072418.jpg"
                  alt="Cognitive assessment research desk with wooden geometric puzzles and blueprints in sunlit studio"
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7. PRICING & SUBSCRIPTION PLANS */}
      <section id="pricing" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
          <div className="max-w-2xl">
            <h2 className="font-display font-bold text-3xl text-slate-900 tracking-tight">
              Clear International Pricing
            </h2>
            <p className="mt-3 text-base text-slate-600">
              Full price, trial duration, and renewal intervals are always disclosed upfront. No
              hidden subscriptions—cancel online in one click.
            </p>
          </div>

          <div
            className="inline-flex items-center p-1 bg-slate-100 rounded-lg self-start sm:self-auto"
            role="group"
            aria-label="Select currency"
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

        <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {(data?.plans || []).map((plan) => {
            const isHighlighted = plan.code === 'premium_monthly';
            return (
              <div
                key={plan.code}
                className={`flex flex-col justify-between rounded-xl p-6 border ${
                  isHighlighted
                    ? 'border-blue-700 bg-white shadow-sm'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div>
                  <div className="text-xs font-medium text-blue-700">
                    {plan.tier === 'free'
                      ? 'Assessment Preview'
                      : plan.billingInterval === 'one_time'
                        ? 'One-Time Purchase'
                        : plan.billingInterval === 'year'
                          ? 'Annual Membership'
                          : 'Most Flexible'}
                  </div>
                  <h3 className="mt-1.5 font-display font-bold text-lg text-slate-900">
                    {plan.name}
                  </h3>
                  <div className="mt-4 flex items-baseline gap-1.5">
                    <span className="font-mono text-3xl font-bold text-slate-900 tabular-nums">
                      {formatPlanPrice(plan, currency)}
                    </span>
                    {plan.billingInterval === 'month' && (
                      <span className="text-xs text-slate-500">/ month</span>
                    )}
                    {plan.billingInterval === 'year' && (
                      <span className="text-xs text-slate-500">/ year</span>
                    )}
                    {plan.billingInterval === 'one_time' && (
                      <span className="text-xs text-slate-500">one-time</span>
                    )}
                  </div>
                  {plan.trialDays > 0 && (
                    <p className="mt-1.5 text-xs text-slate-600">
                      {plan.trialDays}-day introductory trial, then renews at{' '}
                      {formatPlanPrice(plan, currency)}/{plan.billingInterval} unless canceled.
                    </p>
                  )}
                  <p className="mt-3 text-xs text-slate-600 leading-relaxed">{plan.description}</p>

                  <ul className="mt-5 pt-5 border-t border-slate-100 space-y-2.5 text-xs text-slate-700">
                    {plan.features.map((feat, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-blue-700 mt-0.5 shrink-0" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    plan.tier === 'free'
                      ? navigate('/test')
                      : navigate(`/checkout?plan=${plan.code}&currency=${currency}`)
                  }
                  className={`mt-7 w-full py-2.5 px-4 text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                    isHighlighted
                      ? 'bg-blue-700 text-white hover:bg-blue-800'
                      : 'bg-slate-900 text-white hover:bg-slate-800'
                  }`}
                >
                  {plan.tier === 'free' ? 'Start Free Assessment' : 'Select Plan'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* 8. GENUINE VERIFIED CUSTOMER FEEDBACK (NEVER FABRICATED) */}
      <section className="bg-slate-50 border-y border-slate-200 py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <h2 className="font-display font-bold text-3xl text-slate-900 tracking-tight">
              Verified Participant Feedback
            </h2>
            <p className="mt-3 text-base text-slate-600">
              CogniMetric never publishes fabricated testimonials or synthetic star ratings. Only
              feedback submitted by authenticated participants who completed an assessment appears
              here.
            </p>
          </div>

          {data?.reviews && data.reviews.length > 0 ? (
            <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-6">
              {data.reviews.map((rev) => (
                <div key={rev.id} className="bg-white border border-slate-200 rounded-xl p-6">
                  <div className="text-xs font-mono text-blue-700 tabular-nums">
                    Rating {rev.rating} / 5
                  </div>
                  <p className="mt-3 text-sm text-slate-700 leading-relaxed">“{rev.comment}”</p>
                  <div className="mt-5 pt-4 border-t border-slate-100 text-xs">
                    <div className="font-semibold text-slate-900">{rev.displayName}</div>
                    <div className="text-slate-500 mt-0.5">{rev.roleOrLocation}</div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-10 bg-white border border-slate-200 rounded-xl p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
              <div className="max-w-xl">
                <h3 className="font-display font-semibold text-base text-slate-900">
                  No verified participant reviews published yet
                </h3>
                <p className="mt-1.5 text-sm text-slate-600">
                  Complete an assessment to submit your own verified review from your results page.
                  Every published review is linked to a completed session record in our database.
                </p>
              </div>
              <Link
                href="/test"
                className="px-5 py-2.5 text-sm font-semibold text-blue-700 border border-blue-200 hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Take Assessment & Review
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* 9. FREQUENTLY ASKED QUESTIONS */}
      <section id="faq" className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <h2 className="font-display font-bold text-3xl text-slate-900 tracking-tight text-center">
          Frequently Asked Questions
        </h2>
        <div className="mt-10 divide-y divide-slate-200 border-y border-slate-200">
          {(data?.faqs || []).map((faq) => {
            const isOpen = openFaq === faq.key;
            return (
              <div key={faq.key} className="py-5">
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : faq.key)}
                  aria-expanded={isOpen}
                  className="w-full flex items-center justify-between gap-4 text-left cursor-pointer"
                >
                  <span className="font-display font-semibold text-base text-slate-900">
                    {faq.question}
                  </span>
                  <ChevronDown
                    className={`w-5 h-5 text-slate-500 shrink-0 transition-transform ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <p className="mt-3 text-sm text-slate-600 leading-relaxed pr-8">{faq.answer}</p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 10. FINAL CTA */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-8">
        <div className="bg-blue-700 rounded-2xl p-8 sm:p-12 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
          <div className="max-w-2xl">
            <h2 className="font-display font-bold text-2xl sm:text-3xl text-white tracking-tight">
              Ready to measure your cognitive profile?
            </h2>
            <p className="mt-3 text-sm sm:text-base text-blue-100 leading-relaxed">
              Start the 42-item multi-domain assessment now. Your answers save automatically, and
              you can preview your score before choosing any certificate or membership plan.
            </p>
          </div>
          <Link
            href="/test"
            className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-semibold text-blue-900 bg-white hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <span>Start IQ Assessment</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>
    </div>
  );
}
