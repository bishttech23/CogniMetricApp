import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  answerOptions,
  assessments,
  assessmentVersions,
  cmsContent,
  coupons,
  normTables,
  questions,
  subscriptionPlans,
} from '../db/schema.ts';
import { EXECUTIVE_12_QUESTIONS, PRIMARY_42_QUESTIONS, type SeedQuestion } from './questionBank.ts';

let seedPromise: Promise<void> | null = null;

async function insertQuestionsForVersion(versionId: number, bank: SeedQuestion[]) {
  const existing = await db
    .select({ id: questions.id })
    .from(questions)
    .where(eq(questions.assessmentVersionId, versionId))
    .limit(1);
  if (existing.length > 0) return;

  for (const q of bank) {
    const [insertedQ] = await db
      .insert(questions)
      .values({
        assessmentVersionId: versionId,
        category: q.category,
        orderIndex: q.orderIndex,
        difficulty: q.difficulty,
        weight: q.weight,
        promptText: q.promptText,
        stimulusText: q.stimulusText ?? null,
        visualSpecJson: q.visualSpec ? JSON.stringify(q.visualSpec) : null,
        explanation: q.explanation,
        timeRecommendedSec: q.timeRecommendedSec,
        isActive: true,
      })
      .returning();

    await db.insert(answerOptions).values(
      q.options.map((opt) => ({
        questionId: insertedQ.id,
        optionKey: opt.optionKey,
        optionText: opt.optionText,
        visualSpecJson: opt.visualSpec ? JSON.stringify(opt.visualSpec) : null,
        isCorrect: opt.isCorrect,
      }))
    );
  }
}

async function runSeedInternal() {
  // 1. Primary 42-Question Comprehensive Assessment
  let [primaryAssessment] = await db
    .select()
    .from(assessments)
    .where(eq(assessments.slug, 'comprehensive-cognitive-iq'))
    .limit(1);

  if (!primaryAssessment) {
    [primaryAssessment] = await db
      .insert(assessments)
      .values({
        slug: 'comprehensive-cognitive-iq',
        title: 'Comprehensive Cognitive Reasoning Assessment',
        description:
          'A structured 42-item multi-domain evaluation spanning pattern recognition, logical deduction, numerical reasoning, spatial transformation, verbal precision, and working memory.',
        category: 'comprehensive_iq',
        timeLimitMinutes: 35,
        isPrimary: true,
        isActive: true,
      })
      .returning();
  }

  let [primaryVersion] = await db
    .select()
    .from(assessmentVersions)
    .where(eq(assessmentVersions.versionCode, 'CM-CORE-2026-V1'))
    .limit(1);

  if (!primaryVersion) {
    [primaryVersion] = await db
      .insert(assessmentVersions)
      .values({
        assessmentId: primaryAssessment.id,
        versionCode: 'CM-CORE-2026-V1',
        scoringModel: 'difficulty_weighted_provisional_v1',
        normStatus: 'experimental',
        questionCount: PRIMARY_42_QUESTIONS.length,
        isPublished: true,
      })
      .returning();
  }

  await insertQuestionsForVersion(primaryVersion.id, PRIMARY_42_QUESTIONS);

  const existingPrimaryNorms = await db
    .select({ id: normTables.id })
    .from(normTables)
    .where(eq(normTables.assessmentVersionId, primaryVersion.id))
    .limit(1);

  if (existingPrimaryNorms.length === 0) {
    const maxWeight = PRIMARY_42_QUESTIONS.reduce((sum, q) => sum + q.weight, 0);
    await db.insert(normTables).values({
      assessmentVersionId: primaryVersion.id,
      versionName: 'Provisional Calibration v1.0 (Adults 18+)',
      ageGroupMin: 18,
      ageGroupMax: 99,
      referencePopulation: 'Provisional Calibration Model (Not Yet Clinically Normed to General Population)',
      sampleSize: 0,
      meanRaw: Number((maxWeight * 0.54).toFixed(2)),
      sdRaw: Number((maxWeight * 0.17).toFixed(2)),
      isValidated: false,
      notes:
        'Experimental difficulty-weighted reference curve (mean 100, SD 15). Administrators may upload a stratified, empirically validated norm table to activate standardized IQ reporting.',
    });
  }

  // 2. Secondary Premium Assessment (Executive Fluid & Quantitative Sprint)
  let [execAssessment] = await db
    .select()
    .from(assessments)
    .where(eq(assessments.slug, 'executive-fluid-sprint'))
    .limit(1);

  if (!execAssessment) {
    [execAssessment] = await db
      .insert(assessments)
      .values({
        slug: 'executive-fluid-sprint',
        title: 'Executive Fluid & Quantitative Reasoning Sprint',
        description:
          'A focused 12-item high-difficulty assessment built for Premium members looking to benchmark rapid analytical reasoning under time constraints.',
        category: 'executive_sprint',
        timeLimitMinutes: 15,
        isPrimary: false,
        isActive: true,
      })
      .returning();
  }

  let [execVersion] = await db
    .select()
    .from(assessmentVersions)
    .where(eq(assessmentVersions.versionCode, 'CM-EXEC-2026-V1'))
    .limit(1);

  if (!execVersion) {
    [execVersion] = await db
      .insert(assessmentVersions)
      .values({
        assessmentId: execAssessment.id,
        versionCode: 'CM-EXEC-2026-V1',
        scoringModel: 'difficulty_weighted_provisional_v1',
        normStatus: 'experimental',
        questionCount: EXECUTIVE_12_QUESTIONS.length,
        isPublished: true,
      })
      .returning();
  }

  await insertQuestionsForVersion(execVersion.id, EXECUTIVE_12_QUESTIONS);

  const existingExecNorms = await db
    .select({ id: normTables.id })
    .from(normTables)
    .where(eq(normTables.assessmentVersionId, execVersion.id))
    .limit(1);

  if (existingExecNorms.length === 0) {
    const maxW = EXECUTIVE_12_QUESTIONS.reduce((sum, q) => sum + q.weight, 0);
    await db.insert(normTables).values({
      assessmentVersionId: execVersion.id,
      versionName: 'Executive Sprint Calibration v1.0 (Adults 18+)',
      ageGroupMin: 18,
      ageGroupMax: 99,
      referencePopulation: 'Provisional Calibration Model (Executive Sprint Benchmark)',
      sampleSize: 0,
      meanRaw: Number((maxW * 0.52).toFixed(2)),
      sdRaw: Number((maxW * 0.18).toFixed(2)),
      isValidated: false,
      notes: 'Provisional difficulty-weighted calibration for the 12-item Executive Fluid Sprint.',
    });
  }

  // 3. Pricing & Subscription Plans
  const plansData = [
    {
      code: 'free',
      name: 'Free Assessment',
      tier: 'free',
      billingInterval: 'none',
      priceUsdCents: 0,
      priceEurCents: 0,
      priceGbpCents: 0,
      priceInrPaise: 0,
      trialDays: 0,
      trialPriceUsdCents: 0,
      description: 'Take the full 42-item multi-domain assessment and save your completed session before unlocking your score.',
      featuresJson: JSON.stringify([
        'Full 42-item progressive cognitive assessment',
        'Unique difficulty-tiered question order per session',
        'Automatic progress saving and resume support',
        'Instant server-side difficulty-weighted score calculation',
        'Upgrade anytime to reveal exact IQ score & PDF certificate',
      ]),
    },
    {
      code: 'certificate_one_time',
      name: 'Certificate Plan',
      tier: 'certificate',
      billingInterval: 'one_time',
      priceUsdCents: 1900,
      priceEurCents: 1800,
      priceGbpCents: 1500,
      priceInrPaise: 149900,
      trialDays: 0,
      trialPriceUsdCents: 0,
      description: 'One-time purchase to reveal your exact IQ score, full 6-domain report, and verifiable PDF certificate.',
      featuresJson: JSON.stringify([
        'Exact Estimated Cognitive Index score & bell-curve percentile',
        'Complete 6-domain cognitive profile & strengths analysis',
        'Item-by-item answer explanations for all 42 questions',
        'Downloadable print-grade PDF IQ Certificate',
        'Unique Certificate ID with permanent QR verification portal',
        'One-time payment — no recurring charges',
      ]),
    },
    {
      code: 'premium_monthly',
      name: 'Premium Membership (Monthly)',
      tier: 'premium',
      billingInterval: 'month',
      priceUsdCents: 1499,
      priceEurCents: 1399,
      priceGbpCents: 1199,
      priceInrPaise: 99900,
      trialDays: 7,
      trialPriceUsdCents: 199,
      description: 'Full score & certificate access plus ongoing assessments, brain training, and longitudinal tracking.',
      featuresJson: JSON.stringify([
        'Everything included in the Certificate Plan',
        'Unlimited retakes & Executive Fluid Sprint assessments',
        'Interactive Brain-Training suite (N-Back, Arithmetic, Spatial)',
        'Historical cognitive progress & score tracking',
        'Downloadable certificates retained after cancellation',
        'Cancel online anytime in one click',
      ]),
    },
    {
      code: 'premium_annual',
      name: 'Premium Membership (Annual)',
      tier: 'premium',
      billingInterval: 'year',
      priceUsdCents: 9900,
      priceEurCents: 8900,
      priceGbpCents: 7900,
      priceInrPaise: 699900,
      trialDays: 0,
      trialPriceUsdCents: 0,
      description: 'Best value for year-round cognitive benchmarking, full certificates, and training exercises.',
      featuresJson: JSON.stringify([
        'Everything included in Premium Monthly (save 45%)',
        'Unlimited assessments, reports, and verifiable certificates',
        'Full access to all cognitive training drills & analytics',
        'Priority email support and early access to new norm versions',
        'Cancel online anytime before annual renewal',
      ]),
    },
  ];

  for (const plan of plansData) {
    await db
      .insert(subscriptionPlans)
      .values(plan)
      .onConflictDoUpdate({
        target: subscriptionPlans.code,
        set: {
          name: plan.name,
          description: plan.description,
          featuresJson: plan.featuresJson,
        },
      });
  }

  // 4. Default promotional coupon
  await db
    .insert(coupons)
    .values({
      code: 'WELCOME20',
      discountType: 'percent',
      discountValue: 20,
      currency: 'USD',
      maxRedemptions: 1000,
      isActive: true,
    })
    .onConflictDoNothing({ target: coupons.code });

  // 5. CMS Content (Homepage, FAQs, Legal Policies)
  const cmsEntries = [
    {
      key: 'homepage_hero_headline',
      category: 'homepage',
      title: 'Hero Headline',
      content: 'Discover Your Intelligence. Understand Your Mind.',
    },
    {
      key: 'homepage_hero_subheadline',
      category: 'homepage',
      title: 'Hero Subheadline',
      content:
        'Complete a structured 42-item cognitive reasoning assessment spanning six analytical domains. Review transparent, difficulty-weighted scoring and earn a QR-verifiable digital certificate.',
    },
    {
      key: 'faq_1',
      category: 'faq',
      title: 'Is CogniMetric a clinical psychological IQ diagnosis?',
      content:
        'No. CogniMetric provides a structured, timed online cognitive reasoning assessment for personal insight, benchmarking, and skill development. Unless explicitly marked as calibrated against a validated stratified norm study, scores are transparently labeled as Experimental Cognitive Performance Indicators and do not replace a proctored psychological evaluation administered by a licensed clinician.',
    },
    {
      key: 'faq_2',
      category: 'faq',
      title: 'How long does the assessment take and can I resume if interrupted?',
      content:
        'The primary comprehensive assessment consists of 42 original progressive-difficulty items across six domains and has a 35-minute pacing guide. Every answer is saved automatically to your session so you can resume without losing progress if your connection drops.',
    },
    {
      key: 'faq_3',
      category: 'faq',
      title: 'How does certificate QR verification work?',
      content:
        'Every issued digital certificate carries a unique ID (such as CM-2026-XXXXXXXX), a cryptographic integrity signature, and an embedded QR code linking to our public verification portal (/verify/CERTIFICATE-ID). Verifiers can confirm authenticity and validity status while respecting your privacy display preferences.',
    },
    {
      key: 'faq_4',
      category: 'faq',
      title: 'How are subscriptions billed and can I cancel anytime?',
      content:
        'We display the full price, any introductory trial duration, and the exact recurring renewal amount and billing interval before you authorize checkout. You can cancel recurring subscriptions online in one click from your Dashboard Billing tab. Any certificates already purchased remain accessible per our purchase terms.',
    },
    {
      key: 'faq_5',
      category: 'faq',
      title: 'What payment methods and currencies are supported?',
      content:
        'We support international cards via Stripe (USD, EUR, GBP, INR), PayPal where available, and Razorpay for supported Indian transactions (INR/UPI/cards). All payments are processed securely by certified payment gateways—we never store raw card numbers.',
    },
    {
      key: 'faq_6',
      category: 'faq',
      title: 'How do you protect my privacy and assessment data?',
      content:
        'We adhere to GDPR principles and applicable Indian DPDP data protection standards. From your Dashboard Privacy settings, you can control whether your certificate verification shows your full name, initials only, or an anonymized identifier, export all personal data in JSON format, or permanently delete your account.',
    },
    {
      key: 'legal_privacy',
      category: 'legal',
      title: 'Privacy Policy',
      content:
        'CogniMetric Assessment Services Ltd. collects only the information necessary to deliver cognitive assessments, generate digital certificates, process authorized payments, and provide customer support. Data collected includes account email, optional profile details (display name, birth year for age-banded scoring, country), assessment responses, and billing metadata from payment providers. Under GDPR and India DPDP Act principles, you have the right to access, rectify, export, restrict, or permanently delete your personal data at any time via Dashboard > Account & Privacy Settings. Public certificate verification exposes only the fields permitted by your privacy setting (full name, initials, or anonymous verification). We do not sell personal data to third parties.',
    },
    {
      key: 'legal_terms',
      category: 'legal',
      title: 'Terms and Conditions',
      content:
        'By creating an account or taking an assessment on CogniMetric, you confirm you are at least 18 years of age. All assessment questions, geometric matrices, explanations, and report designs are original intellectual property of CogniMetric Assessment Services Ltd. You agree not to reproduce, scrape, or redistribute test items. Certificates issued by CogniMetric document completion of our online cognitive assessment and must never be misrepresented as a government qualification, university degree, professional license, or clinical psychological credential.',
    },
    {
      key: 'legal_subscription',
      category: 'legal',
      title: 'Subscription Terms',
      content:
        'CogniMetric offers a Free Preview tier, a one-time Certificate Plan, and recurring Premium Memberships (Monthly or Annual). Prior to checkout authorization, the exact introductory fee (if any), trial length, recurring renewal price, currency, and billing cadence are clearly presented and require explicit checkbox consent. Subscriptions renew automatically at the end of each billing cycle unless canceled beforehand. Upon expiration after cancellation, premium training modules and additional assessments lock automatically, while previously purchased certificates remain viewable and verifiable.',
    },
    {
      key: 'legal_cancellation',
      category: 'legal',
      title: 'Cancellation Policy',
      content:
        'You may cancel any active recurring subscription at any time directly inside your Dashboard under Subscription & Billing—no phone call or support email is required. Cancellations take effect at the end of the current paid billing period, preventing all future automatic renewals. You receive an immediate email confirmation documenting the cancellation timestamp and period end date.',
    },
    {
      key: 'legal_refund',
      category: 'legal',
      title: 'Refund Policy',
      content:
        'We offer a transparent 14-day refund window for first-time subscription renewals billed within the past 14 days if premium features have not been extensively used, and immediate refunds for verified duplicate or unauthorized transactions. One-time digital certificate purchases where a personalized PDF has already been downloaded are generally non-refundable unless a technical defect prevented delivery, consistent with EU/UK digital content regulations and applicable consumer law. Contact support via your Dashboard or Support form to request review.',
    },
    {
      key: 'legal_cookies',
      category: 'legal',
      title: 'Cookie Policy',
      content:
        'CogniMetric uses strictly necessary browser storage for essential functionality (such as preserving your consent choices and guest assessment resume token) and optional analytics cookies only with your consent. Authentication tokens are held strictly in volatile memory rather than insecure persistent storage. You may update cookie and analytics preferences at any time from the footer Cookie Settings control or your Account Privacy panel.',
    },
    {
      key: 'legal_disclaimer',
      category: 'legal',
      title: 'Assessment Disclaimer',
      content:
        'CogniMetric online assessments are designed for structured self-evaluation, educational engagement, and cognitive skill benchmarking. They are NOT clinically administered psychological tests and are NOT a substitute for a professionally supervised evaluation (such as WAIS or Stanford-Binet) conducted by a licensed psychologist. Scores generated prior to large-scale stratified population norming are explicitly labeled as Experimental Cognitive Performance Indicators.',
    },
  ];

  for (const item of cmsEntries) {
    await db
      .insert(cmsContent)
      .values(item)
      .onConflictDoNothing({ target: cmsContent.key });
  }
}

export async function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeedInternal().catch((err) => {
      seedPromise = null;
      console.error('Database seed error:', err);
      throw err;
    });
  }
  return seedPromise;
}
