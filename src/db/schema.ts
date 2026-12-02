import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. users
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  authProvider: text('auth_provider').notNull().default('email'), // 'google' | 'email'
  emailVerified: boolean('email_verified').notNull().default(false),
  emailVerificationToken: text('email_verification_token'),
  passwordResetToken: text('password_reset_token'),
  passwordResetExpires: timestamp('password_reset_expires'),
  status: text('status').notNull().default('active'), // 'active' | 'suspended' | 'deleted'
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 2. user_profiles
export const userProfiles = pgTable('user_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  fullName: text('full_name').notNull().default(''),
  birthYear: integer('birth_year'),
  country: text('country').default('US'),
  preferredCurrency: text('preferred_currency').notNull().default('USD'),
  privacyCertificateDisplay: text('privacy_certificate_display').notNull().default('full'), // 'full' | 'initials' | 'anonymous'
  marketingConsent: boolean('marketing_consent').notNull().default(false),
  analyticsConsent: boolean('analytics_consent').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 3. assessments
export const assessments = pgTable('assessments', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  category: text('category').notNull().default('comprehensive_iq'),
  timeLimitMinutes: integer('time_limit_minutes').notNull().default(35),
  isPrimary: boolean('is_primary').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 4. assessment_versions
export const assessmentVersions = pgTable('assessment_versions', {
  id: serial('id').primaryKey(),
  assessmentId: integer('assessment_id')
    .references(() => assessments.id, { onDelete: 'cascade' })
    .notNull(),
  versionCode: text('version_code').notNull().unique(),
  scoringModel: text('scoring_model').notNull().default('weighted_irt_provisional_v1'),
  normStatus: text('norm_status').notNull().default('experimental'), // 'experimental' | 'validated'
  questionCount: integer('question_count').notNull().default(42),
  isPublished: boolean('is_published').notNull().default(true),
  publishedAt: timestamp('published_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 5. questions
export const questions = pgTable('questions', {
  id: serial('id').primaryKey(),
  assessmentVersionId: integer('assessment_version_id')
    .references(() => assessmentVersions.id, { onDelete: 'cascade' })
    .notNull(),
  category: text('category').notNull(), // 'pattern' | 'logical' | 'numerical' | 'spatial' | 'verbal' | 'memory'
  orderIndex: integer('order_index').notNull(),
  difficulty: integer('difficulty').notNull().default(2), // 1..5
  weight: doublePrecision('weight').notNull().default(1.0),
  promptText: text('prompt_text').notNull(),
  stimulusText: text('stimulus_text'), // Optional secondary stimulus (e.g., memory prompt or sequence)
  visualSpecJson: text('visual_spec_json'), // JSON spec for vector SVG matrices / spatial nets
  explanation: text('explanation').notNull(),
  timeRecommendedSec: integer('time_recommended_sec').notNull().default(45),
  isActive: boolean('is_active').notNull().default(true),
});

// 6. answer_options
export const answerOptions = pgTable('answer_options', {
  id: serial('id').primaryKey(),
  questionId: integer('question_id')
    .references(() => questions.id, { onDelete: 'cascade' })
    .notNull(),
  optionKey: text('option_key').notNull(), // 'A' | 'B' | 'C' | 'D'
  optionText: text('option_text').notNull(),
  visualSpecJson: text('visual_spec_json'),
  isCorrect: boolean('is_correct').notNull().default(false),
});

// 7. assessment_sessions
export const assessmentSessions = pgTable('assessment_sessions', {
  id: serial('id').primaryKey(),
  sessionToken: text('session_token').notNull().unique(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  guestEmail: text('guest_email'),
  assessmentVersionId: integer('assessment_version_id')
    .references(() => assessmentVersions.id)
    .notNull(),
  status: text('status').notNull().default('in_progress'), // 'in_progress' | 'completed' | 'abandoned'
  startedAt: timestamp('started_at').defaultNow().notNull(),
  completedAt: timestamp('completed_at'),
  lastActivityAt: timestamp('last_activity_at').defaultNow().notNull(),
  timeSpentSeconds: integer('time_spent_seconds').notNull().default(0),
  currentQuestionIndex: integer('current_question_index').notNull().default(0),
  flaggedQuestionIdsJson: text('flagged_question_ids_json').notNull().default('[]'),
  isUnlocked: boolean('is_unlocked').notNull().default(false),
  unlockedVia: text('unlocked_via'), // 'certificate_plan' | 'premium_membership' | 'admin'
});

// 8. user_answers
export const userAnswers = pgTable(
  'user_answers',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .references(() => assessmentSessions.id, { onDelete: 'cascade' })
      .notNull(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    selectedOptionId: integer('selected_option_id').references(() => answerOptions.id, {
      onDelete: 'set null',
    }),
    isCorrect: boolean('is_correct').notNull().default(false),
    responseTimeMs: integer('response_time_ms').notNull().default(0),
    answeredAt: timestamp('answered_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('user_answers_session_question_idx').on(table.sessionId, table.questionId)]
);

// 9. norm_tables
export const normTables = pgTable('norm_tables', {
  id: serial('id').primaryKey(),
  assessmentVersionId: integer('assessment_version_id')
    .references(() => assessmentVersions.id, { onDelete: 'cascade' })
    .notNull(),
  versionName: text('version_name').notNull(),
  ageGroupMin: integer('age_group_min').notNull().default(18),
  ageGroupMax: integer('age_group_max').notNull().default(99),
  referencePopulation: text('reference_population').notNull(),
  sampleSize: integer('sample_size').notNull().default(0),
  meanRaw: doublePrecision('mean_raw').notNull(),
  sdRaw: doublePrecision('sd_raw').notNull(),
  isValidated: boolean('is_validated').notNull().default(false),
  notes: text('notes').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 10. raw_scores
export const rawScores = pgTable('raw_scores', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .references(() => assessmentSessions.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  totalQuestions: integer('total_questions').notNull(),
  correctCount: integer('correct_count').notNull(),
  incorrectCount: integer('incorrect_count').notNull(),
  unansweredCount: integer('unanswered_count').notNull(),
  weightedRawScore: doublePrecision('weighted_raw_score').notNull(),
  maxWeightedScore: doublePrecision('max_weighted_score').notNull(),
  accuracyPct: doublePrecision('accuracy_pct').notNull(),
  calculatedAt: timestamp('calculated_at').defaultNow().notNull(),
});

// 11. standardized_scores
export const standardizedScores = pgTable('standardized_scores', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .references(() => assessmentSessions.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  normTableId: integer('norm_table_id').references(() => normTables.id),
  scoreLabel: text('score_label').notNull(), // 'Estimated Cognitive Performance Index (Experimental)' or 'Standardized IQ Score'
  estimatedIndexScore: integer('estimated_index_score').notNull(),
  scaleMean: integer('scale_mean').notNull().default(100),
  scaleSd: integer('scale_sd').notNull().default(15),
  percentile: doublePrecision('percentile').notNull(),
  referencePopulation: text('reference_population').notNull(),
  interpretationBand: text('interpretation_band').notNull(),
  isClinicallyValidated: boolean('is_clinically_validated').notNull().default(false),
  methodologySummary: text('methodology_summary').notNull(),
  calculatedAt: timestamp('calculated_at').defaultNow().notNull(),
});

// 12. cognitive_profiles
export const cognitiveProfiles = pgTable('cognitive_profiles', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .references(() => assessmentSessions.id, { onDelete: 'cascade' })
    .notNull(),
  domain: text('domain').notNull(), // 'logical' | 'pattern' | 'numerical' | 'spatial' | 'verbal' | 'memory'
  correctCount: integer('correct_count').notNull(),
  totalCount: integer('total_count').notNull(),
  weightedScore: doublePrecision('weighted_score').notNull(),
  maxWeightedScore: doublePrecision('max_weighted_score').notNull(),
  domainScorePct: doublePrecision('domain_score_pct').notNull(),
  domainIndex: integer('domain_index').notNull(),
  strengthLevel: text('strength_level').notNull(), // 'Strong' | 'Above Average' | 'Balanced' | 'Developing'
  summaryText: text('summary_text').notNull(),
});

// 13. certificates
export const certificates = pgTable('certificates', {
  id: serial('id').primaryKey(),
  certificateNumber: text('certificate_number').notNull().unique(),
  sessionId: integer('session_id')
    .references(() => assessmentSessions.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  recipientName: text('recipient_name').notNull(),
  reportedScore: integer('reported_score').notNull(),
  scoreLabel: text('score_label').notNull(),
  percentile: doublePrecision('percentile'),
  referencePopulation: text('reference_population').notNull(),
  assessmentDate: timestamp('assessment_date').notNull(),
  issuedAt: timestamp('issued_at').defaultNow().notNull(),
  status: text('status').notNull().default('valid'), // 'valid' | 'revoked'
  revokedAt: timestamp('revoked_at'),
  revokedReason: text('revoked_reason'),
  revokedByAdminId: integer('revoked_by_admin_id').references(() => users.id),
  issuerLegalName: text('issuer_legal_name')
    .notNull()
    .default('CogniMetric Assessment Services Ltd.'),
  signatureHash: text('signature_hash').notNull(),
  privacyMode: text('privacy_mode').notNull().default('full'), // 'full' | 'initials' | 'anonymous'
});

// 14. certificate_verification_logs
export const certificateVerificationLogs = pgTable('certificate_verification_logs', {
  id: serial('id').primaryKey(),
  certificateNumber: text('certificate_number').notNull(),
  certificateId: integer('certificate_id').references(() => certificates.id, {
    onDelete: 'set null',
  }),
  resultStatus: text('result_status').notNull(), // 'valid' | 'revoked' | 'invalid'
  verifiedAt: timestamp('verified_at').defaultNow().notNull(),
  requesterIpHash: text('requester_ip_hash'),
  userAgent: text('user_agent'),
});

// 15. subscription_plans
export const subscriptionPlans = pgTable('subscription_plans', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // 'free' | 'certificate_one_time' | 'premium_monthly' | 'premium_annual'
  name: text('name').notNull(),
  tier: text('tier').notNull(), // 'free' | 'certificate' | 'premium'
  billingInterval: text('billing_interval').notNull(), // 'none' | 'one_time' | 'month' | 'year'
  priceUsdCents: integer('price_usd_cents').notNull().default(0),
  priceEurCents: integer('price_eur_cents').notNull().default(0),
  priceGbpCents: integer('price_gbp_cents').notNull().default(0),
  priceInrPaise: integer('price_inr_paise').notNull().default(0),
  trialDays: integer('trial_days').notNull().default(0),
  trialPriceUsdCents: integer('trial_price_usd_cents').notNull().default(0),
  featuresJson: text('features_json').notNull().default('[]'),
  description: text('description').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 16. subscriptions
export const subscriptions = pgTable('subscriptions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  planId: integer('plan_id')
    .references(() => subscriptionPlans.id)
    .notNull(),
  provider: text('provider').notNull(), // 'stripe' | 'razorpay' | 'paypal'
  providerSubscriptionId: text('provider_subscription_id'),
  providerCustomerId: text('provider_customer_id'),
  status: text('status').notNull().default('pending'), // 'pending' | 'active' | 'trialing' | 'past_due' | 'canceled' | 'expired'
  currency: text('currency').notNull().default('USD'),
  amountCents: integer('amount_cents').notNull(),
  currentPeriodStart: timestamp('current_period_start'),
  currentPeriodEnd: timestamp('current_period_end'),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
  canceledAt: timestamp('canceled_at'),
  consentTimestamp: timestamp('consent_timestamp').notNull(),
  consentTermsVersion: text('consent_terms_version').notNull().default('2026-01'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 17. coupons
export const coupons = pgTable('coupons', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  discountType: text('discount_type').notNull(), // 'percent' | 'fixed'
  discountValue: integer('discount_value').notNull(), // percent (1-100) or cents
  currency: text('currency').default('USD'),
  maxRedemptions: integer('max_redemptions'),
  redemptionCount: integer('redemption_count').notNull().default(0),
  validUntil: timestamp('valid_until'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 18. payments
export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  subscriptionId: integer('subscription_id').references(() => subscriptions.id, {
    onDelete: 'set null',
  }),
  sessionId: integer('session_id').references(() => assessmentSessions.id, {
    onDelete: 'set null',
  }),
  planId: integer('plan_id').references(() => subscriptionPlans.id),
  provider: text('provider').notNull(), // 'stripe' | 'razorpay' | 'paypal'
  providerPaymentId: text('provider_payment_id'),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  amountCents: integer('amount_cents').notNull(),
  currency: text('currency').notNull().default('USD'),
  status: text('status').notNull().default('pending'), // 'pending' | 'succeeded' | 'failed' | 'refunded'
  failureReason: text('failure_reason'),
  couponId: integer('coupon_id').references(() => coupons.id),
  discountCents: integer('discount_cents').notNull().default(0),
  metadataJson: text('metadata_json').default('{}'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 19. invoices
export const invoices = pgTable('invoices', {
  id: serial('id').primaryKey(),
  invoiceNumber: text('invoice_number').notNull().unique(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  paymentId: integer('payment_id').references(() => payments.id, { onDelete: 'set null' }),
  subscriptionId: integer('subscription_id').references(() => subscriptions.id, {
    onDelete: 'set null',
  }),
  amountCents: integer('amount_cents').notNull(),
  currency: text('currency').notNull().default('USD'),
  status: text('status').notNull().default('paid'), // 'paid' | 'open' | 'refunded' | 'void'
  lineItemsJson: text('line_items_json').notNull().default('[]'),
  issuedAt: timestamp('issued_at').defaultNow().notNull(),
});

// 20. email_logs
export const emailLogs = pgTable('email_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  recipientEmail: text('recipient_email').notNull(),
  templateKey: text('template_key').notNull(),
  subject: text('subject').notNull(),
  bodyPreview: text('body_preview').notNull(),
  deliveryStatus: text('delivery_status').notNull(), // 'sent' | 'logged_no_smtp' | 'failed'
  providerMessageId: text('provider_message_id'),
  errorMessage: text('error_message'),
  sentAt: timestamp('sent_at').defaultNow().notNull(),
});

// 21. admin_users
export const adminUsers = pgTable('admin_users', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  role: text('role').notNull().default('super_admin'), // 'super_admin' | 'content_admin' | 'support_admin'
  permissionsJson: text('permissions_json').notNull().default('["*"]'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 22. audit_logs
export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id'),
  detailsJson: text('details_json').default('{}'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 23. support_tickets
export const supportTickets = pgTable('support_tickets', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  email: text('email').notNull(),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  status: text('status').notNull().default('open'), // 'open' | 'in_progress' | 'resolved'
  adminNotes: text('admin_notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 24. cms_content (Editable homepage sections, FAQs, legal policies, email templates)
export const cmsContent = pgTable('cms_content', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  category: text('category').notNull(), // 'homepage' | 'faq' | 'legal' | 'email_template'
  title: text('title').notNull(),
  content: text('content').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  updatedByUserId: integer('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
});

// 25. customer_reviews (Strictly genuine user-submitted feedback; starts empty)
export const customerReviews = pgTable('customer_reviews', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: integer('session_id').references(() => assessmentSessions.id, { onDelete: 'set null' }),
  displayName: text('display_name').notNull(),
  roleOrLocation: text('role_or_location').notNull(),
  rating: integer('rating').notNull(), // 1..5
  comment: text('comment').notNull(),
  isApproved: boolean('is_approved').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 26. brain_training_sessions (Premium interactive cognitive exercises)
export const brainTrainingSessions = pgTable('brain_training_sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  exerciseType: text('exercise_type').notNull(), // 'n_back_memory' | 'matrix_speed' | 'mental_arithmetic' | 'spatial_rotation'
  difficulty: integer('difficulty').notNull().default(1),
  score: integer('score').notNull(),
  accuracyPct: doublePrecision('accuracy_pct').notNull(),
  durationSec: integer('duration_sec').notNull(),
  completedAt: timestamp('completed_at').defaultNow().notNull(),
});

// Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  profile: one(userProfiles, { fields: [users.id], references: [userProfiles.userId] }),
  adminRole: one(adminUsers, { fields: [users.id], references: [adminUsers.userId] }),
  sessions: many(assessmentSessions),
  certificates: many(certificates),
  subscriptions: many(subscriptions),
  payments: many(payments),
  invoices: many(invoices),
}));

export const questionsRelations = relations(questions, ({ one, many }) => ({
  version: one(assessmentVersions, {
    fields: [questions.assessmentVersionId],
    references: [assessmentVersions.id],
  }),
  options: many(answerOptions),
}));

export const answerOptionsRelations = relations(answerOptions, ({ one }) => ({
  question: one(questions, {
    fields: [answerOptions.questionId],
    references: [questions.id],
  }),
}));
