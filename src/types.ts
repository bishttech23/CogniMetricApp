export interface AuthUser {
  id: number;
  uid: string;
  email: string;
  emailVerified: boolean;
  status: string;
  authProvider: string;
  fullName: string;
  isAdmin: boolean;
  adminRole: string | null;
}

export interface UserProfile {
  id: number;
  userId: number;
  fullName: string;
  birthYear: number | null;
  country: string | null;
  preferredCurrency: 'USD' | 'EUR' | 'GBP' | 'INR';
  privacyCertificateDisplay: 'full' | 'initials' | 'anonymous';
  marketingConsent: boolean;
  analyticsConsent: boolean;
}

export interface SubscriptionPlan {
  id: number;
  code: string;
  name: string;
  tier: 'free' | 'certificate' | 'premium';
  billingInterval: 'none' | 'one_time' | 'month' | 'year';
  priceUsdCents: number;
  priceEurCents: number;
  priceGbpCents: number;
  priceInrPaise: number;
  trialDays: number;
  trialPriceUsdCents: number;
  description: string;
  features: string[];
  isActive: boolean;
}

export interface VisualShapeCell {
  shape?: 'circle' | 'square' | 'triangle' | 'diamond' | 'hex' | 'cross' | 'bar' | 'ring' | 'grid3';
  fill?: 'solid' | 'outline' | 'striped' | 'half';
  color?: '#1D4ED8' | '#4338CA' | '#0F172A' | '#64748B';
  rotation?: number;
  count?: number;
  size?: 'sm' | 'md' | 'lg';
  dots?: number[];
  missing?: boolean;
  label?: string;
}

export interface VisualSpec {
  type: 'matrix3x3' | 'sequence4' | 'rotation_pair' | 'grid_cell' | 'option_cell';
  cells?: VisualShapeCell[];
  cell?: VisualShapeCell;
  caption?: string;
}

export interface AssessmentOption {
  id: number;
  optionKey: string;
  optionText: string;
  visualSpec: VisualSpec | null;
}

export interface AssessmentQuestion {
  id: number;
  category: string;
  orderIndex: number;
  difficulty: number;
  promptText: string;
  stimulusText: string | null;
  visualSpec: VisualSpec | null;
  timeRecommendedSec: number;
  options: AssessmentOption[];
}

export interface CognitiveDomainProfile {
  domain: string;
  correctCount: number | null;
  totalCount: number;
  domainScorePct: number | null;
  domainIndex: number | null;
  strengthLevel: string;
  summaryText: string;
}

export interface CertificateRecord {
  id: number;
  certificateNumber: string;
  sessionId: number;
  userId: number;
  recipientName: string;
  reportedScore: number;
  scoreLabel: string;
  percentile: number | null;
  referencePopulation: string;
  assessmentDate: string;
  issuedAt: string;
  status: 'valid' | 'revoked';
  revokedAt?: string | null;
  revokedReason?: string | null;
  issuerLegalName: string;
  signatureHash: string;
  privacyMode: 'full' | 'initials' | 'anonymous';
}

export interface BootstrapData {
  homepage: Record<string, string>;
  faqs: Array<{ key: string; question: string; answer: string }>;
  plans: SubscriptionPlan[];
  assessments: Array<{
    id: number;
    slug: string;
    title: string;
    description: string;
    category: string;
    timeLimitMinutes: number;
    isPrimary: boolean;
  }>;
  reviews: Array<{
    id: number;
    displayName: string;
    roleOrLocation: string;
    rating: number;
    comment: string;
    createdAt: string;
  }>;
  providers: {
    stripe: { configured: boolean; webhookConfigured: boolean; supportedCurrencies: string[] };
    razorpay: { configured: boolean; keyId: string | null; supportedCurrencies: string[] };
    paypal: { configured: boolean; supportedCurrencies: string[] };
  };
}

export const DOMAIN_LABELS: Record<string, string> = {
  pattern: 'Pattern Recognition',
  logical: 'Logical Reasoning',
  numerical: 'Numerical Reasoning',
  spatial: 'Spatial Reasoning',
  verbal: 'Verbal Reasoning',
  memory: 'Working Memory',
};

export function formatCurrency(amountCents: number, currency: string): string {
  const value = amountCents / 100;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency.toUpperCase(),
      minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    }).format(value);
  } catch {
    return `${currency.toUpperCase()} ${value.toFixed(2)}`;
  }
}

export function getPlanAmountForCurrency(plan: SubscriptionPlan, currency: 'USD' | 'EUR' | 'GBP' | 'INR'): number {
  if (currency === 'EUR') return plan.priceEurCents;
  if (currency === 'GBP') return plan.priceGbpCents;
  if (currency === 'INR') return plan.priceInrPaise;
  return plan.priceUsdCents;
}
