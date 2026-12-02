import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import express, { type Request, type Response, type NextFunction } from 'express';
import { and, desc, eq, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';

import { db } from './src/db/index.ts';
import {
  adminUsers,
  answerOptions,
  assessments,
  assessmentSessions,
  assessmentVersions,
  auditLogs,
  brainTrainingSessions,
  certificates,
  certificateVerificationLogs,
  cmsContent,
  cognitiveProfiles,
  coupons,
  customerReviews,
  emailLogs,
  invoices,
  normTables,
  payments,
  questions,
  rawScores,
  standardizedScores,
  subscriptionPlans,
  subscriptions,
  supportTickets,
  userAnswers,
  userProfiles,
  users,
} from './src/db/schema.ts';
import {
  buildAuthenticatedUser,
  ensureAdminForBootstrapEmail,
  hashPassword,
  optionalAuth,
  requireAdmin,
  requireAuth,
  signSessionToken,
  verifyPassword,
  type AuthRequest,
} from './src/server/auth.ts';
import {
  formatRecipientForPrivacy,
  generateCertificatePdfBuffer,
  generateFullReportPdfBuffer,
  issueCertificateForSession,
} from './src/server/certificates.ts';
import { sendTransactionalEmail } from './src/server/email.ts';
import {
  createPayPalOrder,
  createRazorpayOrder,
  formatMoney,
  fulfillConfirmedPayment,
  getPlanPriceCents,
  getProviderAvailability,
  getStripeClient,
  hasActivePremiumAccess,
  recordFailedPayment,
  validateCoupon,
  verifyRazorpaySignature,
  type PaymentProvider,
  type SupportedCurrency,
} from './src/server/payments.ts';
import { scoreAssessmentSession } from './src/server/scoring.ts';
import { ensureSeeded } from './src/server/seed.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Lightweight in-memory sliding-window rate limiter for sensitive endpoints
function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (entry.count >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
    }
    entry.count += 1;
    next();
  };
}

function getBaseUrl(req: Request): string {
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    return process.env.APP_URL.replace(/\/$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

async function logAudit(
  actorUserId: number | null,
  action: string,
  targetType: string,
  targetId: string | number | null,
  details: Record<string, unknown> = {}
) {
  try {
    await db.insert(auditLogs).values({
      actorUserId,
      action,
      targetType,
      targetId: targetId !== null ? String(targetId) : null,
      detailsJson: JSON.stringify(details),
    });
  } catch (err) {
    console.error('Audit log error:', err);
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers (iframe-compatible)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Stripe webhook requires raw body BEFORE express.json()
  app.post('/api/webhooks/stripe', express.raw({ type: 'application/json' }), async (req, res) => {
    const stripe = getStripeClient();
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!stripe || !webhookSecret) {
      return res.status(503).json({ error: 'Stripe webhook is not configured.' });
    }
    const sig = req.headers['stripe-signature'];
    if (!sig || typeof sig !== 'string') {
      return res.status(400).json({ error: 'Missing Stripe signature header.' });
    }

    let event;
    try {
      event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
    } catch (err) {
      console.error('Stripe webhook signature verification failed:', err);
      return res.status(400).json({ error: 'Invalid webhook signature.' });
    }

    try {
      const baseUrl = getBaseUrl(req);
      if (event.type === 'checkout.session.completed') {
        const sessionObj = event.data.object;
        const paymentId = Number(sessionObj.metadata?.paymentId);
        if (paymentId) {
          await fulfillConfirmedPayment({
            paymentId,
            providerPaymentId: String(sessionObj.payment_intent || sessionObj.id),
            providerSubscriptionId: sessionObj.subscription ? String(sessionObj.subscription) : null,
            providerCustomerId: sessionObj.customer ? String(sessionObj.customer) : null,
            baseUrl,
          });
        }
      } else if (event.type === 'invoice.payment_failed') {
        const invObj = event.data.object;
        const subId = (invObj as unknown as { subscription?: string }).subscription;
        if (subId) {
          const [sub] = await db
            .select()
            .from(subscriptions)
            .where(eq(subscriptions.providerSubscriptionId, String(subId)))
            .limit(1);
          if (sub) {
            await db
              .update(subscriptions)
              .set({ status: 'past_due', updatedAt: new Date() })
              .where(eq(subscriptions.id, sub.id));
            const [u] = await db.select().from(users).where(eq(users.id, sub.userId)).limit(1);
            if (u) {
              await sendTransactionalEmail({
                userId: u.id,
                to: u.email,
                templateKey: 'payment_failed',
                subject: 'Subscription Renewal Payment Failed — CogniMetric',
                headline: 'Action Needed for Your Subscription Renewal',
                bodyLines: [
                  'Your most recent recurring subscription payment could not be completed by your payment provider.',
                  'Please update your billing method in your Dashboard to avoid interruption of Premium Membership features.',
                ],
                ctaLabel: 'Update Billing',
                ctaUrl: `${baseUrl}/dashboard`,
              });
            }
          }
        }
      } else if (event.type === 'customer.subscription.deleted') {
        const subObj = event.data.object;
        await db
          .update(subscriptions)
          .set({ status: 'expired', canceledAt: new Date(), updatedAt: new Date() })
          .where(eq(subscriptions.providerSubscriptionId, subObj.id));
      }
      return res.json({ received: true });
    } catch (err) {
      console.error('Stripe webhook handling error:', err);
      return res.status(500).json({ error: 'Webhook processing failed.' });
    }
  });

  app.use(express.json({ limit: '1mb' }));

  const authRateLimit = createRateLimiter(30, 15 * 60 * 1000);
  const verifyRateLimit = createRateLimiter(60, 5 * 60 * 1000);

  // SEO endpoints: robots.txt & sitemap.xml
  app.get('/robots.txt', (req, res) => {
    const base = getBaseUrl(req);
    res.type('text/plain').send(
      `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nSitemap: ${base}/sitemap.xml\n`
    );
  });

  app.get('/sitemap.xml', (req, res) => {
    const base = getBaseUrl(req);
    const urls = [
      '/',
      '/test',
      '/verify',
      '/pricing',
      '/legal/privacy',
      '/legal/terms',
      '/legal/subscription',
      '/legal/cancellation',
      '/legal/refund',
      '/legal/cookies',
      '/legal/disclaimer',
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) => `  <url>
    <loc>${base}${u}</loc>
    <changefreq>weekly</changefreq>
  </url>`
  )
  .join('\n')}
</urlset>`;
    res.type('application/xml').send(xml);
  });

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'cognimetric' });
  });

  // =========================================================================
  // PUBLIC BOOTSTRAP, CMS, LEGAL & SUPPORT
  // =========================================================================
  app.get('/api/bootstrap', async (_req, res) => {
    try {
      await ensureSeeded();
      const [plans, cmsRows, activeAssessments, approvedReviews] = await Promise.all([
        db.select().from(subscriptionPlans).where(eq(subscriptionPlans.isActive, true)),
        db.select().from(cmsContent),
        db.select().from(assessments).where(eq(assessments.isActive, true)),
        db
          .select({
            id: customerReviews.id,
            displayName: customerReviews.displayName,
            roleOrLocation: customerReviews.roleOrLocation,
            rating: customerReviews.rating,
            comment: customerReviews.comment,
            createdAt: customerReviews.createdAt,
          })
          .from(customerReviews)
          .where(eq(customerReviews.isApproved, true))
          .orderBy(desc(customerReviews.createdAt))
          .limit(12),
      ]);

      const homepageCms: Record<string, string> = {};
      const faqs: Array<{ key: string; question: string; answer: string }> = [];
      for (const row of cmsRows) {
        if (row.category === 'homepage') homepageCms[row.key] = row.content;
        if (row.category === 'faq') {
          faqs.push({ key: row.key, question: row.title, answer: row.content });
        }
      }

      res.json({
        homepage: homepageCms,
        faqs,
        plans: plans.map((p) => ({
          ...p,
          features: JSON.parse(p.featuresJson || '[]') as string[],
        })),
        assessments: activeAssessments,
        reviews: approvedReviews,
        providers: getProviderAvailability(),
      });
    } catch (error) {
      console.error('Bootstrap error:', error);
      res.status(500).json({ error: 'Unable to load platform configuration.' });
    }
  });

  app.get('/api/legal/:slug', async (req, res) => {
    try {
      await ensureSeeded();
      const slug = req.params.slug.replace(/[^a-z_]/gi, '').toLowerCase();
      const [doc] = await db
        .select()
        .from(cmsContent)
        .where(eq(cmsContent.key, `legal_${slug}`))
        .limit(1);
      if (!doc) {
        return res.status(404).json({ error: 'Legal document not found.' });
      }
      res.json(doc);
    } catch {
      res.status(500).json({ error: 'Failed to load legal document.' });
    }
  });

  app.post('/api/support', optionalAuth, authRateLimit, async (req: AuthRequest, res) => {
    const schema = z.object({
      email: z.string().email(),
      subject: z.string().min(3).max(160),
      message: z.string().min(10).max(3000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please complete all support fields accurately.' });
    }
    try {
      const [ticket] = await db
        .insert(supportTickets)
        .values({
          userId: req.authUser?.id ?? null,
          email: parsed.data.email.trim().toLowerCase(),
          subject: parsed.data.subject.trim(),
          message: parsed.data.message.trim(),
        })
        .returning();
      res.status(201).json({ ticket });
    } catch {
      res.status(500).json({ error: 'Could not submit support request.' });
    }
  });

  // =========================================================================
  // AUTHENTICATION & ACCOUNT PRIVACY
  // =========================================================================
  app.post('/api/auth/register', authRateLimit, async (req, res) => {
    const schema = z.object({
      email: z.string().email(),
      password: z.string().min(8, 'Password must be at least 8 characters.'),
      fullName: z.string().min(2).max(100),
      birthYear: z.number().int().min(1920).max(new Date().getFullYear() - 18).optional(),
      country: z.string().max(60).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
    }

    try {
      await ensureSeeded();
      const email = parsed.data.email.trim().toLowerCase();
      const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (existing.length > 0) {
        return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      }

      const passwordHash = await hashPassword(parsed.data.password);
      const verificationToken = crypto.randomBytes(24).toString('hex');
      const uid = `email_${crypto.randomBytes(12).toString('hex')}`;

      const [newUser] = await db
        .insert(users)
        .values({
          uid,
          email,
          passwordHash,
          authProvider: 'email',
          emailVerified: false,
          emailVerificationToken: verificationToken,
          status: 'active',
        })
        .returning();

      await db.insert(userProfiles).values({
        userId: newUser.id,
        fullName: parsed.data.fullName.trim(),
        birthYear: parsed.data.birthYear ?? null,
        country: parsed.data.country || 'US',
      });

      await ensureAdminForBootstrapEmail(newUser.id, email);
      const authUser = await buildAuthenticatedUser(newUser.id);
      const token = signSessionToken({ uid: newUser.uid, userId: newUser.id, email: newUser.email });
      const baseUrl = getBaseUrl(req);

      await sendTransactionalEmail({
        userId: newUser.id,
        to: email,
        templateKey: 'welcome',
        subject: 'Welcome to CogniMetric',
        headline: `Welcome, ${parsed.data.fullName.trim()}`,
        bodyLines: [
          'Your CogniMetric account is ready. You can take the 42-item cognitive assessment, save progress automatically, and access your personal cognitive dashboard.',
          'Please verify your email address using the secure link sent separately to keep your account recovery active.',
        ],
        ctaLabel: 'Start Your Assessment',
        ctaUrl: `${baseUrl}/test`,
      });

      await sendTransactionalEmail({
        userId: newUser.id,
        to: email,
        templateKey: 'email_verification',
        subject: 'Verify Your Email Address — CogniMetric',
        headline: 'Verify Your CogniMetric Email',
        bodyLines: [
          'Confirm your email address to enable secure certificate notifications and account recovery.',
          `Verification Code: ${verificationToken}`,
        ],
        ctaLabel: 'Verify Email Address',
        ctaUrl: `${baseUrl}/login?verifyToken=${verificationToken}`,
      });

      res.status(201).json({ token, user: authUser });
    } catch (err) {
      console.error('Register error:', err);
      res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  });

  app.post('/api/auth/login', authRateLimit, async (req, res) => {
    const schema = z.object({
      email: z.string().email(),
      password: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please enter a valid email and password.' });
    }

    try {
      await ensureSeeded();
      const email = parsed.data.email.trim().toLowerCase();
      const [userRec] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (!userRec || !userRec.passwordHash) {
        return res.status(401).json({
          error: userRec?.authProvider === 'google'
            ? 'This account uses Google Sign-In. Please click Continue with Google.'
            : 'Invalid email or password.',
        });
      }
      if (userRec.status !== 'active') {
        return res.status(403).json({ error: 'Account is suspended or inactive.' });
      }
      const valid = await verifyPassword(parsed.data.password, userRec.passwordHash);
      if (!valid) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const authUser = await buildAuthenticatedUser(userRec.id);
      const token = signSessionToken({ uid: userRec.uid, userId: userRec.id, email: userRec.email });
      res.json({ token, user: authUser });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Sign-in failed. Please try again.' });
    }
  });

  app.post('/api/auth/verify-email', authRateLimit, async (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!token) return res.status(400).json({ error: 'Verification token is required.' });
    try {
      const [u] = await db
        .select()
        .from(users)
        .where(eq(users.emailVerificationToken, token))
        .limit(1);
      if (!u) return res.status(400).json({ error: 'Invalid or already used verification token.' });
      await db
        .update(users)
        .set({ emailVerified: true, emailVerificationToken: null, updatedAt: new Date() })
        .where(eq(users.id, u.id));
      res.json({ verified: true });
    } catch {
      res.status(500).json({ error: 'Email verification failed.' });
    }
  });

  app.post('/api/auth/request-password-reset', authRateLimit, async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email) return res.status(400).json({ error: 'Email address is required.' });
    try {
      const [u] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (u && u.status === 'active') {
        const resetToken = crypto.randomBytes(24).toString('hex');
        const expires = new Date(Date.now() + 60 * 60 * 1000);
        await db
          .update(users)
          .set({ passwordResetToken: resetToken, passwordResetExpires: expires, updatedAt: new Date() })
          .where(eq(users.id, u.id));
        const baseUrl = getBaseUrl(req);
        await sendTransactionalEmail({
          userId: u.id,
          to: u.email,
          templateKey: 'password_reset',
          subject: 'Password Recovery Request — CogniMetric',
          headline: 'Reset Your CogniMetric Password',
          bodyLines: [
            'We received a request to reset the password associated with your CogniMetric account. This link expires in 60 minutes.',
            'If you did not request a password reset, you can safely ignore this message.',
          ],
          ctaLabel: 'Reset Password',
          ctaUrl: `${baseUrl}/login?resetToken=${resetToken}`,
        });
      }
      // Always return uniform response to avoid account enumeration
      res.json({
        message: 'If an account matches that email address, password recovery instructions have been dispatched.',
      });
    } catch {
      res.status(500).json({ error: 'Could not process password recovery.' });
    }
  });

  app.post('/api/auth/reset-password', authRateLimit, async (req, res) => {
    const schema = z.object({
      token: z.string().min(10),
      newPassword: z.string().min(8),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Valid reset token and password (8+ chars) required.' });
    }
    try {
      const [u] = await db
        .select()
        .from(users)
        .where(eq(users.passwordResetToken, parsed.data.token))
        .limit(1);
      if (!u || !u.passwordResetExpires || new Date(u.passwordResetExpires) < new Date()) {
        return res.status(400).json({ error: 'Password reset link is invalid or expired.' });
      }
      const passwordHash = await hashPassword(parsed.data.newPassword);
      await db
        .update(users)
        .set({
          passwordHash,
          passwordResetToken: null,
          passwordResetExpires: null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, u.id));
      res.json({ reset: true });
    } catch {
      res.status(500).json({ error: 'Failed to reset password.' });
    }
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const [profile] = await db
        .select()
        .from(userProfiles)
        .where(eq(userProfiles.userId, userId))
        .limit(1);
      const isPremium = await hasActivePremiumAccess(userId);
      res.json({
        user: req.authUser,
        profile: profile || null,
        isPremium,
      });
    } catch {
      res.status(500).json({ error: 'Failed to load session profile.' });
    }
  });

  app.put('/api/account/profile', requireAuth, async (req: AuthRequest, res) => {
    const schema = z.object({
      fullName: z.string().min(1).max(120).optional(),
      birthYear: z.number().int().min(1920).max(new Date().getFullYear() - 18).nullable().optional(),
      country: z.string().max(60).optional(),
      preferredCurrency: z.enum(['USD', 'EUR', 'GBP', 'INR']).optional(),
      privacyCertificateDisplay: z.enum(['full', 'initials', 'anonymous']).optional(),
      marketingConsent: z.boolean().optional(),
      analyticsConsent: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid profile settings.' });
    }
    try {
      const userId = req.authUser!.id;
      const updateData = { ...parsed.data, updatedAt: new Date() };
      const [updated] = await db
        .insert(userProfiles)
        .values({
          userId,
          fullName: parsed.data.fullName || req.authUser!.fullName,
          birthYear: parsed.data.birthYear ?? null,
          country: parsed.data.country || 'US',
          preferredCurrency: parsed.data.preferredCurrency || 'USD',
          privacyCertificateDisplay: parsed.data.privacyCertificateDisplay || 'full',
          marketingConsent: parsed.data.marketingConsent ?? false,
          analyticsConsent: parsed.data.analyticsConsent ?? true,
        })
        .onConflictDoUpdate({
          target: userProfiles.userId,
          set: updateData,
        })
        .returning();

      if (parsed.data.privacyCertificateDisplay) {
        await db
          .update(certificates)
          .set({ privacyMode: parsed.data.privacyCertificateDisplay })
          .where(eq(certificates.userId, userId));
      }

      res.json({ profile: updated });
    } catch {
      res.status(500).json({ error: 'Failed to update profile.' });
    }
  });

  app.get('/api/account/export', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const [profile, userSessions, userCerts, userSubs, userPays, userInvs, training] =
        await Promise.all([
          db.select().from(userProfiles).where(eq(userProfiles.userId, userId)),
          db.select().from(assessmentSessions).where(eq(assessmentSessions.userId, userId)),
          db.select().from(certificates).where(eq(certificates.userId, userId)),
          db.select().from(subscriptions).where(eq(subscriptions.userId, userId)),
          db.select().from(payments).where(eq(payments.userId, userId)),
          db.select().from(invoices).where(eq(invoices.userId, userId)),
          db.select().from(brainTrainingSessions).where(eq(brainTrainingSessions.userId, userId)),
        ]);

      res.setHeader('Content-Disposition', 'attachment; filename="cognimetric-personal-data-export.json"');
      res.json({
        exportedAt: new Date().toISOString(),
        account: req.authUser,
        profile: profile[0] || null,
        assessmentSessions: userSessions,
        certificates: userCerts,
        subscriptions: userSubs,
        payments: userPays,
        invoices: userInvs,
        brainTrainingSessions: training,
      });
    } catch {
      res.status(500).json({ error: 'Could not export personal data.' });
    }
  });

  app.delete('/api/account', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      await logAudit(userId, 'account_self_deleted', 'user', userId, {
        emailDomain: req.authUser!.email.split('@')[1] || 'unknown',
      });
      await db.delete(users).where(eq(users.id, userId));
      res.json({ deleted: true });
    } catch {
      res.status(500).json({ error: 'Failed to delete account.' });
    }
  });

  // =========================================================================
  // IQ ASSESSMENT ENGINE
  // =========================================================================
  function orderQuestionsForSession<T extends { id: number; difficulty: number; orderIndex: number }>(
    qRows: T[],
    sessionToken: string
  ): T[] {
    const rankMap = new Map<number, string>();
    for (const q of qRows) {
      const hash = crypto
        .createHash('sha256')
        .update(`${sessionToken}:${q.id}`)
        .digest('hex');
      rankMap.set(q.id, hash);
    }
    return [...qRows].sort((a, b) => {
      if (a.difficulty !== b.difficulty) return a.difficulty - b.difficulty;
      const ha = rankMap.get(a.id) || '';
      const hb = rankMap.get(b.id) || '';
      if (ha !== hb) return ha.localeCompare(hb);
      return a.orderIndex - b.orderIndex;
    });
  }

  app.post('/api/assessments/start', optionalAuth, async (req: AuthRequest, res) => {
    try {
      await ensureSeeded();
      const slug =
        typeof req.body?.assessmentSlug === 'string' && req.body.assessmentSlug.trim()
          ? req.body.assessmentSlug.trim()
          : 'comprehensive-cognitive-iq';
      const guestEmail =
        typeof req.body?.guestEmail === 'string' && req.body.guestEmail.includes('@')
          ? req.body.guestEmail.trim().toLowerCase()
          : null;

      const [assessment] = await db
        .select()
        .from(assessments)
        .where(and(eq(assessments.slug, slug), eq(assessments.isActive, true)))
        .limit(1);

      if (!assessment) {
        return res.status(404).json({ error: 'Requested assessment is unavailable.' });
      }

      // Non-primary assessments require active Premium Membership (or Admin)
      if (!assessment.isPrimary) {
        if (!req.authUser) {
          return res.status(401).json({ error: 'Please sign in with a Premium Membership to take additional assessments.' });
        }
        const isPrem = req.authUser.isAdmin || (await hasActivePremiumAccess(req.authUser.id));
        if (!isPrem) {
          return res.status(403).json({ error: 'Premium Membership is required for additional cognitive assessments.' });
        }
      }

      const [version] = await db
        .select()
        .from(assessmentVersions)
        .where(
          and(
            eq(assessmentVersions.assessmentId, assessment.id),
            eq(assessmentVersions.isPublished, true)
          )
        )
        .orderBy(desc(assessmentVersions.publishedAt))
        .limit(1);

      if (!version) {
        return res.status(404).json({ error: 'No published version found for this assessment.' });
      }

      // Check for an existing in-progress session for logged-in user unless forceNew=true
      let sessionRec;
      if (req.authUser && !req.body?.forceNew) {
        const existing = await db
          .select()
          .from(assessmentSessions)
          .where(
            and(
              eq(assessmentSessions.userId, req.authUser.id),
              eq(assessmentSessions.assessmentVersionId, version.id),
              eq(assessmentSessions.status, 'in_progress')
            )
          )
          .orderBy(desc(assessmentSessions.lastActivityAt))
          .limit(1);
        if (existing.length > 0) {
          sessionRec = existing[0];
        }
      }

      if (!sessionRec) {
        const sessionToken = `sess_${crypto.randomBytes(16).toString('hex')}`;
        const [created] = await db
          .insert(assessmentSessions)
          .values({
            sessionToken,
            userId: req.authUser?.id ?? null,
            guestEmail,
            assessmentVersionId: version.id,
            status: 'in_progress',
          })
          .returning();
        sessionRec = created;
      }

      const qRows = await db
        .select()
        .from(questions)
        .where(
          and(
            eq(questions.assessmentVersionId, version.id),
            eq(questions.isActive, true)
          )
        )
        .orderBy(questions.orderIndex);

      const allOpts = await db.select().from(answerOptions);
      const optsByQ = new Map<number, Array<{ id: number; optionKey: string; optionText: string; visualSpec: unknown }>>();
      for (const opt of allOpts) {
        const arr = optsByQ.get(opt.questionId) || [];
        arr.push({
          id: opt.id,
          optionKey: opt.optionKey,
          optionText: opt.optionText,
          visualSpec: opt.visualSpecJson ? JSON.parse(opt.visualSpecJson) : null,
        });
        optsByQ.set(opt.questionId, arr);
      }

      const savedAnswers = await db
        .select()
        .from(userAnswers)
        .where(eq(userAnswers.sessionId, sessionRec.id));

      const orderedQuestions = orderQuestionsForSession(qRows, sessionRec.sessionToken);

      res.json({
        session: {
          id: sessionRec.id,
          sessionToken: sessionRec.sessionToken,
          status: sessionRec.status,
          startedAt: sessionRec.startedAt,
          timeSpentSeconds: sessionRec.timeSpentSeconds,
          currentQuestionIndex: sessionRec.currentQuestionIndex,
          flaggedQuestionIds: JSON.parse(sessionRec.flaggedQuestionIdsJson || '[]') as number[],
        },
        assessment: {
          slug: assessment.slug,
          title: assessment.title,
          description: assessment.description,
          timeLimitMinutes: assessment.timeLimitMinutes,
          versionCode: version.versionCode,
          normStatus: version.normStatus,
        },
        questions: orderedQuestions.map((q, idx) => ({
          id: q.id,
          category: q.category,
          orderIndex: idx + 1,
          difficulty: q.difficulty,
          promptText: q.promptText,
          stimulusText: q.stimulusText,
          visualSpec: q.visualSpecJson ? JSON.parse(q.visualSpecJson) : null,
          timeRecommendedSec: q.timeRecommendedSec,
          options: (optsByQ.get(q.id) || []).sort((a, b) => a.optionKey.localeCompare(b.optionKey)),
        })),
        answers: savedAnswers.map((a) => ({
          questionId: a.questionId,
          selectedOptionId: a.selectedOptionId,
        })),
      });
    } catch (err) {
      console.error('Start assessment error:', err);
      res.status(500).json({ error: 'Unable to start assessment session.' });
    }
  });

  app.get('/api/assessments/session/:sessionToken', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const [sessionRec] = await db
        .select()
        .from(assessmentSessions)
        .where(eq(assessmentSessions.sessionToken, req.params.sessionToken))
        .limit(1);
      if (!sessionRec) return res.status(404).json({ error: 'Session not found.' });

      const [version] = await db
        .select()
        .from(assessmentVersions)
        .where(eq(assessmentVersions.id, sessionRec.assessmentVersionId))
        .limit(1);
      const [assessment] = await db
        .select()
        .from(assessments)
        .where(eq(assessments.id, version.assessmentId))
        .limit(1);

      const qRows = await db
        .select()
        .from(questions)
        .where(
          and(
            eq(questions.assessmentVersionId, version.id),
            eq(questions.isActive, true)
          )
        )
        .orderBy(questions.orderIndex);

      const allOpts = await db.select().from(answerOptions);
      const optsByQ = new Map<number, Array<{ id: number; optionKey: string; optionText: string; visualSpec: unknown }>>();
      for (const opt of allOpts) {
        const arr = optsByQ.get(opt.questionId) || [];
        arr.push({
          id: opt.id,
          optionKey: opt.optionKey,
          optionText: opt.optionText,
          visualSpec: opt.visualSpecJson ? JSON.parse(opt.visualSpecJson) : null,
        });
        optsByQ.set(opt.questionId, arr);
      }

      const savedAnswers = await db
        .select()
        .from(userAnswers)
        .where(eq(userAnswers.sessionId, sessionRec.id));

      const orderedQuestions = orderQuestionsForSession(qRows, sessionRec.sessionToken);

      res.json({
        session: {
          id: sessionRec.id,
          sessionToken: sessionRec.sessionToken,
          status: sessionRec.status,
          startedAt: sessionRec.startedAt,
          timeSpentSeconds: sessionRec.timeSpentSeconds,
          currentQuestionIndex: sessionRec.currentQuestionIndex,
          flaggedQuestionIds: JSON.parse(sessionRec.flaggedQuestionIdsJson || '[]') as number[],
        },
        assessment: {
          slug: assessment.slug,
          title: assessment.title,
          description: assessment.description,
          timeLimitMinutes: assessment.timeLimitMinutes,
          versionCode: version.versionCode,
          normStatus: version.normStatus,
        },
        questions: orderedQuestions.map((q, idx) => ({
          id: q.id,
          category: q.category,
          orderIndex: idx + 1,
          difficulty: q.difficulty,
          promptText: q.promptText,
          stimulusText: q.stimulusText,
          visualSpec: q.visualSpecJson ? JSON.parse(q.visualSpecJson) : null,
          timeRecommendedSec: q.timeRecommendedSec,
          options: (optsByQ.get(q.id) || []).sort((a, b) => a.optionKey.localeCompare(b.optionKey)),
        })),
        answers: savedAnswers.map((a) => ({
          questionId: a.questionId,
          selectedOptionId: a.selectedOptionId,
        })),
      });
    } catch {
      res.status(500).json({ error: 'Unable to resume assessment session.' });
    }
  });

  app.put('/api/assessments/session/:sessionToken/answer', optionalAuth, async (req: AuthRequest, res) => {
    const schema = z.object({
      questionId: z.number().int().positive().optional(),
      selectedOptionId: z.number().int().positive().nullable().optional(),
      responseTimeMs: z.number().int().min(0).max(600000).optional(),
      currentQuestionIndex: z.number().int().min(0).optional(),
      timeSpentSeconds: z.number().int().min(0).optional(),
      flaggedQuestionIds: z.array(z.number().int().positive()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid answer payload.' });
    }

    try {
      const [sessionRec] = await db
        .select()
        .from(assessmentSessions)
        .where(eq(assessmentSessions.sessionToken, req.params.sessionToken))
        .limit(1);
      if (!sessionRec) return res.status(404).json({ error: 'Session not found.' });
      if (sessionRec.status === 'completed') {
        return res.status(409).json({ error: 'Assessment session is already completed.' });
      }

      if (parsed.data.questionId && parsed.data.selectedOptionId) {
        const [opt] = await db
          .select()
          .from(answerOptions)
          .where(
            and(
              eq(answerOptions.id, parsed.data.selectedOptionId),
              eq(answerOptions.questionId, parsed.data.questionId)
            )
          )
          .limit(1);

        if (!opt) {
          return res.status(400).json({ error: 'Selected option does not belong to this question.' });
        }

        await db
          .insert(userAnswers)
          .values({
            sessionId: sessionRec.id,
            questionId: parsed.data.questionId,
            selectedOptionId: opt.id,
            isCorrect: opt.isCorrect,
            responseTimeMs: parsed.data.responseTimeMs ?? 0,
            answeredAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [userAnswers.sessionId, userAnswers.questionId],
            set: {
              selectedOptionId: opt.id,
              isCorrect: opt.isCorrect,
              responseTimeMs: parsed.data.responseTimeMs ?? 0,
              answeredAt: new Date(),
            },
          });
      }

      await db
        .update(assessmentSessions)
        .set({
          userId: sessionRec.userId ?? req.authUser?.id ?? null,
          currentQuestionIndex: parsed.data.currentQuestionIndex ?? sessionRec.currentQuestionIndex,
          timeSpentSeconds: parsed.data.timeSpentSeconds ?? sessionRec.timeSpentSeconds,
          flaggedQuestionIdsJson: parsed.data.flaggedQuestionIds
            ? JSON.stringify(parsed.data.flaggedQuestionIds)
            : sessionRec.flaggedQuestionIdsJson,
          lastActivityAt: new Date(),
        })
        .where(eq(assessmentSessions.id, sessionRec.id));

      res.json({ saved: true });
    } catch (err) {
      console.error('Save answer error:', err);
      res.status(500).json({ error: 'Failed to save progress.' });
    }
  });

  app.post('/api/assessments/session/:sessionToken/claim', requireAuth, async (req: AuthRequest, res) => {
    try {
      const [sessionRec] = await db
        .select()
        .from(assessmentSessions)
        .where(eq(assessmentSessions.sessionToken, req.params.sessionToken))
        .limit(1);
      if (!sessionRec) return res.status(404).json({ error: 'Session not found.' });
      if (sessionRec.userId && sessionRec.userId !== req.authUser!.id) {
        return res.status(403).json({ error: 'This session belongs to another account.' });
      }
      await db
        .update(assessmentSessions)
        .set({ userId: req.authUser!.id })
        .where(eq(assessmentSessions.id, sessionRec.id));
      res.json({ claimed: true });
    } catch {
      res.status(500).json({ error: 'Could not link session to your account.' });
    }
  });

  app.post('/api/assessments/session/:sessionToken/complete', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const [sessionRec] = await db
        .select()
        .from(assessmentSessions)
        .where(eq(assessmentSessions.sessionToken, req.params.sessionToken))
        .limit(1);
      if (!sessionRec) return res.status(404).json({ error: 'Session not found.' });

      const userId = sessionRec.userId ?? req.authUser?.id ?? null;
      const timeSpentSeconds =
        typeof req.body?.timeSpentSeconds === 'number'
          ? Math.max(0, Math.round(req.body.timeSpentSeconds))
          : sessionRec.timeSpentSeconds;

      let shouldUnlock = sessionRec.isUnlocked;
      let unlockedVia = sessionRec.unlockedVia;
      if (userId && !shouldUnlock) {
        const isPrem = await hasActivePremiumAccess(userId);
        if (isPrem) {
          shouldUnlock = true;
          unlockedVia = 'premium_membership';
        }
      }

      await db
        .update(assessmentSessions)
        .set({
          userId,
          status: 'completed',
          completedAt: sessionRec.completedAt || new Date(),
          timeSpentSeconds,
          isUnlocked: shouldUnlock,
          unlockedVia,
          lastActivityAt: new Date(),
        })
        .where(eq(assessmentSessions.id, sessionRec.id));

      const scoring = await scoreAssessmentSession(sessionRec.id);

      let certificate = null;
      if (shouldUnlock && userId) {
        certificate = await issueCertificateForSession(sessionRec.id, userId);
      }

      const recipientEmail = req.authUser?.email || sessionRec.guestEmail;
      if (recipientEmail) {
        const baseUrl = getBaseUrl(req);
        const emailBodyLines = shouldUnlock
          ? [
              `You completed ${scoring.rawScore.totalQuestions} items with ${scoring.rawScore.correctCount} correct answers.`,
              `${scoring.standardizedScore.scoreLabel}: ${scoring.standardizedScore.estimatedIndexScore} (${scoring.standardizedScore.interpretationBand}).`,
              'Your full cognitive breakdown and QR-verifiable digital certificate are unlocked and ready in your results dashboard.',
            ]
          : [
              `You completed all ${scoring.rawScore.totalQuestions} items across six cognitive domains.`,
              'Your difficulty-weighted cognitive index score, percentile rank, and 6-domain profile have been calculated and are ready to unlock.',
              'Visit your results page to unlock your exact score, full cognitive report, and QR-verifiable PDF certificate.',
            ];
        await sendTransactionalEmail({
          userId,
          to: recipientEmail,
          templateKey: 'assessment_completed',
          subject: 'Your CogniMetric Assessment Results Are Ready',
          headline: shouldUnlock ? 'Assessment Completed & Unlocked' : 'Your Score Is Ready to Unlock',
          bodyLines: emailBodyLines,
          ctaLabel: shouldUnlock ? 'View Your Results' : 'Unlock Your Score & Certificate',
          ctaUrl: `${baseUrl}/results/${sessionRec.sessionToken}`,
        });
      }

      res.json({
        sessionToken: sessionRec.sessionToken,
        isUnlocked: shouldUnlock,
        certificateNumber: certificate?.certificateNumber ?? null,
      });
    } catch (err) {
      console.error('Complete assessment error:', err);
      res.status(500).json({ error: 'Could not finalize and score assessment.' });
    }
  });

  app.get('/api/results/:sessionToken', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const [sessionRec] = await db
        .select()
        .from(assessmentSessions)
        .where(eq(assessmentSessions.sessionToken, req.params.sessionToken))
        .limit(1);
      if (!sessionRec) return res.status(404).json({ error: 'Assessment result not found.' });
      if (sessionRec.status !== 'completed') {
        return res.status(400).json({ error: 'Assessment is still in progress.' });
      }

      // If owned by a user, ensure caller is owner or admin (guest sessions accessible via unguessable token)
      if (
        sessionRec.userId &&
        req.authUser &&
        sessionRec.userId !== req.authUser.id &&
        !req.authUser.isAdmin
      ) {
        return res.status(403).json({ error: 'You do not have access to this assessment result.' });
      }

      const [version] = await db
        .select()
        .from(assessmentVersions)
        .where(eq(assessmentVersions.id, sessionRec.assessmentVersionId))
        .limit(1);
      const [assessment] = await db
        .select()
        .from(assessments)
        .where(eq(assessments.id, version.assessmentId))
        .limit(1);
      const [raw] = await db.select().from(rawScores).where(eq(rawScores.sessionId, sessionRec.id)).limit(1);
      const [std] = await db
        .select()
        .from(standardizedScores)
        .where(eq(standardizedScores.sessionId, sessionRec.id))
        .limit(1);
      const domains = await db
        .select()
        .from(cognitiveProfiles)
        .where(eq(cognitiveProfiles.sessionId, sessionRec.id));
      const [cert] = await db
        .select()
        .from(certificates)
        .where(eq(certificates.sessionId, sessionRec.id))
        .limit(1);

      // Check if user currently has active premium access to unlock automatically
      let isUnlocked = sessionRec.isUnlocked;
      if (!isUnlocked && req.authUser && (!sessionRec.userId || sessionRec.userId === req.authUser.id)) {
        const isPrem = await hasActivePremiumAccess(req.authUser.id);
        if (isPrem) {
          isUnlocked = true;
          await db
            .update(assessmentSessions)
            .set({ userId: req.authUser.id, isUnlocked: true, unlockedVia: 'premium_membership' })
            .where(eq(assessmentSessions.id, sessionRec.id));
        }
      }

      // Only return detailed item-by-item breakdown when unlocked
      let itemBreakdown: Array<{
        orderIndex: number;
        category: string;
        difficulty: number;
        promptText: string;
        isCorrect: boolean;
        selectedKey: string | null;
        correctKey: string;
        explanation: string;
      }> = [];

      if (isUnlocked) {
        const qList = await db
          .select()
          .from(questions)
          .where(eq(questions.assessmentVersionId, sessionRec.assessmentVersionId))
          .orderBy(questions.orderIndex);
        const orderedQList = orderQuestionsForSession(qList, sessionRec.sessionToken);
        const ansList = await db
          .select()
          .from(userAnswers)
          .where(eq(userAnswers.sessionId, sessionRec.id));
        const allOpts = await db.select().from(answerOptions);
        const ansMap = new Map(ansList.map((a) => [a.questionId, a]));

        itemBreakdown = orderedQList.map((q, idx) => {
          const qOpts = allOpts.filter((o) => o.questionId === q.id);
          const correctOpt = qOpts.find((o) => o.isCorrect);
          const ans = ansMap.get(q.id);
          const selOpt = ans?.selectedOptionId ? qOpts.find((o) => o.id === ans.selectedOptionId) : null;
          return {
            orderIndex: idx + 1,
            category: q.category,
            difficulty: q.difficulty,
            promptText: q.promptText,
            isCorrect: Boolean(ans?.isCorrect),
            selectedKey: selOpt?.optionKey ?? null,
            correctKey: correctOpt?.optionKey ?? 'A',
            explanation: q.explanation,
          };
        });
      }

      // Issue certificate if unlocked and user is signed in and certificate doesn't exist yet
      let finalCert = cert || null;
      if (isUnlocked && !finalCert && req.authUser && sessionRec.userId === req.authUser.id) {
        finalCert = await issueCertificateForSession(sessionRec.id, req.authUser.id);
      }

      const answeredCount = raw ? Math.max(0, raw.totalQuestions - raw.unansweredCount) : 0;

      res.json({
        session: {
          id: sessionRec.id,
          sessionToken: sessionRec.sessionToken,
          completedAt: sessionRec.completedAt,
          timeSpentSeconds: sessionRec.timeSpentSeconds,
          isUnlocked,
          unlockedVia: sessionRec.unlockedVia,
          ownedByUser: Boolean(sessionRec.userId),
        },
        assessment: {
          title: assessment.title,
          slug: assessment.slug,
          versionCode: version.versionCode,
        },
        rawScore: isUnlocked
          ? {
              ...raw,
              answeredCount,
            }
          : {
              totalQuestions: raw?.totalQuestions ?? 0,
              answeredCount,
              unansweredCount: raw?.unansweredCount ?? 0,
              correctCount: null,
              incorrectCount: null,
              weightedRawScore: null,
              maxWeightedScore: null,
              accuracyPct: null,
            },
        standardizedScore: isUnlocked ? std : null,
        cognitiveProfiles: isUnlocked
          ? domains
          : domains.map((d) => ({
              domain: d.domain,
              strengthLevel: null,
              domainScorePct: null,
              domainIndex: null,
              correctCount: null,
              totalCount: d.totalCount,
              summaryText: 'Unlock your results to reveal exact domain scores and cognitive analysis.',
            })),
        itemBreakdown,
        certificate: isUnlocked ? finalCert : null,
      });
    } catch (err) {
      console.error('Results fetch error:', err);
      res.status(500).json({ error: 'Unable to load assessment results.' });
    }
  });

  // =========================================================================
  // DIGITAL CERTIFICATES, REPORTS & PUBLIC QR VERIFICATION
  // =========================================================================
  app.get('/api/verify/:certificateNumber', verifyRateLimit, async (req, res) => {
    const certNum = req.params.certificateNumber.trim().toUpperCase();
    const ipHash = crypto
      .createHash('sha256')
      .update(req.ip || 'unknown')
      .digest('hex')
      .slice(0, 16);
    const ua = String(req.headers['user-agent'] || '').slice(0, 200);

    try {
      const [cert] = await db
        .select()
        .from(certificates)
        .where(eq(certificates.certificateNumber, certNum))
        .limit(1);

      if (!cert) {
        await db.insert(certificateVerificationLogs).values({
          certificateNumber: certNum,
          certificateId: null,
          resultStatus: 'invalid',
          requesterIpHash: ipHash,
          userAgent: ua,
        });
        return res.json({
          status: 'invalid',
          certificateNumber: certNum,
          verifiedAt: new Date().toISOString(),
          message: 'No matching certificate record exists in the CogniMetric registry.',
        });
      }

      const status = cert.status === 'revoked' ? 'revoked' : 'valid';
      await db.insert(certificateVerificationLogs).values({
        certificateNumber: cert.certificateNumber,
        certificateId: cert.id,
        resultStatus: status,
        requesterIpHash: ipHash,
        userAgent: ua,
      });

      res.json({
        status,
        certificateNumber: cert.certificateNumber,
        recipientDisplay: formatRecipientForPrivacy(cert.recipientName, cert.privacyMode),
        privacyMode: cert.privacyMode,
        reportedScore: cert.reportedScore,
        scoreLabel: cert.scoreLabel,
        percentile: cert.percentile,
        referencePopulation: cert.referencePopulation,
        assessmentDate: cert.assessmentDate,
        issuedAt: cert.issuedAt,
        issuerLegalName: cert.issuerLegalName,
        signatureHash: cert.signatureHash,
        revokedAt: cert.revokedAt,
        revokedReason: cert.revokedReason,
        verifiedAt: new Date().toISOString(),
        disclaimer:
          'This certificate verifies completion of a CogniMetric online cognitive assessment. It is not a government qualification, university degree, professional license, or clinical psychological credential.',
      });
    } catch {
      res.status(500).json({ error: 'Verification registry temporarily unavailable.' });
    }
  });

  app.get('/api/certificates/:certificateNumber/qr', async (req, res) => {
    try {
      const certNum = req.params.certificateNumber.trim().toUpperCase();
      const verifyUrl = `${getBaseUrl(req)}/verify/${certNum}`;
      const pngBuffer = await QRCode.toBuffer(verifyUrl, {
        width: 240,
        margin: 1,
        color: { dark: '#0F172A', light: '#FFFFFF' },
      });
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(pngBuffer);
    } catch {
      res.status(500).json({ error: 'Could not render QR code.' });
    }
  });

  app.get('/api/certificates/:certificateNumber/pdf', requireAuth, async (req: AuthRequest, res) => {
    try {
      const certNum = req.params.certificateNumber.trim().toUpperCase();
      const [cert] = await db
        .select()
        .from(certificates)
        .where(eq(certificates.certificateNumber, certNum))
        .limit(1);
      if (!cert) return res.status(404).json({ error: 'Certificate not found.' });
      if (cert.userId !== req.authUser!.id && !req.authUser!.isAdmin) {
        return res.status(403).json({ error: 'Not authorized to download this certificate.' });
      }
      if (cert.status === 'revoked') {
        return res.status(410).json({ error: 'This certificate has been revoked and cannot be downloaded.' });
      }

      const baseUrl = getBaseUrl(req);
      const pdfBuffer = await generateCertificatePdfBuffer(cert, baseUrl);

      await sendTransactionalEmail({
        userId: req.authUser!.id,
        to: req.authUser!.email,
        templateKey: 'certificate_downloaded',
        subject: `Certificate Downloaded: ${cert.certificateNumber}`,
        headline: 'Digital Certificate Downloaded',
        bodyLines: [
          `Your PDF certificate (${cert.certificateNumber}) was downloaded from your CogniMetric account.`,
          `Anyone with your QR code or certificate ID can confirm authenticity at ${baseUrl}/verify/${cert.certificateNumber}.`,
        ],
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="CogniMetric-Certificate-${cert.certificateNumber}.pdf"`);
      res.send(pdfBuffer);
    } catch (err) {
      console.error('Certificate PDF error:', err);
      res.status(500).json({ error: 'Could not generate certificate PDF.' });
    }
  });

  app.get('/api/reports/:sessionToken/pdf', requireAuth, async (req: AuthRequest, res) => {
    try {
      const [sessionRec] = await db
        .select()
        .from(assessmentSessions)
        .where(eq(assessmentSessions.sessionToken, req.params.sessionToken))
        .limit(1);
      if (!sessionRec) return res.status(404).json({ error: 'Session not found.' });
      if (sessionRec.userId !== req.authUser!.id && !req.authUser!.isAdmin) {
        return res.status(403).json({ error: 'Not authorized to download this report.' });
      }
      if (!sessionRec.isUnlocked && !req.authUser!.isAdmin) {
        return res.status(402).json({ error: 'Purchase the Certificate Plan or Premium Membership to download the full PDF report.' });
      }

      const pdfBuffer = await generateFullReportPdfBuffer(sessionRec.id, req.authUser!.fullName);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="CogniMetric-Cognitive-Report-${sessionRec.id}.pdf"`);
      res.send(pdfBuffer);
    } catch (err) {
      console.error('Report PDF error:', err);
      res.status(500).json({ error: 'Could not generate cognitive report PDF.' });
    }
  });

  // =========================================================================
  // PAYMENTS, COUPONS, CHECKOUT & SUBSCRIPTION MANAGEMENT
  // =========================================================================
  app.post('/api/coupons/validate', async (req, res) => {
    const schema = z.object({
      code: z.string().min(1).max(40),
      planCode: z.string().min(1),
      currency: z.enum(['USD', 'EUR', 'GBP', 'INR']).default('USD'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid coupon validation request.' });

    try {
      const [plan] = await db
        .select()
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.code, parsed.data.planCode))
        .limit(1);
      if (!plan) return res.status(404).json({ error: 'Plan not found.' });

      const baseAmount = getPlanPriceCents(plan, parsed.data.currency);
      const result = await validateCoupon(parsed.data.code, baseAmount);
      if (!result.valid) {
        return res.status(400).json({ valid: false, error: result.error });
      }
      res.json({
        valid: true,
        code: result.coupon!.code,
        discountType: result.coupon!.discountType,
        discountValue: result.coupon!.discountValue,
        baseAmountCents: baseAmount,
        discountCents: result.discountCents,
        finalAmountCents: Math.max(0, baseAmount - result.discountCents),
      });
    } catch {
      res.status(500).json({ error: 'Coupon validation failed.' });
    }
  });

  app.post('/api/checkout/create', requireAuth, authRateLimit, async (req: AuthRequest, res) => {
    const schema = z.object({
      planCode: z.string().min(1),
      provider: z.enum(['stripe', 'razorpay', 'paypal']),
      currency: z.enum(['USD', 'EUR', 'GBP', 'INR']).default('USD'),
      sessionToken: z.string().optional(),
      couponCode: z.string().optional(),
      idempotencyKey: z.string().min(8).max(80),
      consentAccepted: z.literal(true, {
        message: 'Explicit billing and renewal authorization is required before checkout.',
      }),
      consentTermsVersion: z.string().default('2026-01'),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid checkout request.' });
    }

    try {
      const userId = req.authUser!.id;
      const { planCode, provider, currency, sessionToken, couponCode, idempotencyKey, consentTermsVersion } =
        parsed.data;

      // Duplicate transaction protection via idempotencyKey
      const existingPay = await db
        .select()
        .from(payments)
        .where(eq(payments.idempotencyKey, idempotencyKey))
        .limit(1);
      if (existingPay.length > 0 && existingPay[0].status === 'succeeded') {
        return res.status(409).json({ error: 'This payment has already been processed.' });
      }

      const [plan] = await db
        .select()
        .from(subscriptionPlans)
        .where(and(eq(subscriptionPlans.code, planCode), eq(subscriptionPlans.isActive, true)))
        .limit(1);
      if (!plan || plan.tier === 'free') {
        return res.status(400).json({ error: 'Please select a paid plan for checkout.' });
      }

      // Check real payment provider server configuration (never fake confirmations!)
      const availability = getProviderAvailability();
      if (!availability[provider as PaymentProvider].configured) {
        const missingEnv =
          provider === 'stripe'
            ? 'STRIPE_SECRET_KEY'
            : provider === 'razorpay'
              ? 'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET'
              : 'PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET';
        return res.status(503).json({
          error: `${provider.toUpperCase()} is not configured on this server yet. Add ${missingEnv} in environment secrets to enable live checkout.`,
          providerNotConfigured: true,
          missingEnv,
        });
      }

      let linkedSessionId: number | null = null;
      if (sessionToken) {
        const [sess] = await db
          .select()
          .from(assessmentSessions)
          .where(eq(assessmentSessions.sessionToken, sessionToken))
          .limit(1);
        if (sess) linkedSessionId = sess.id;
      }

      const basePrice = getPlanPriceCents(plan, currency as SupportedCurrency);
      const initialCharge =
        plan.trialDays > 0 && plan.trialPriceUsdCents > 0 && currency === 'USD'
          ? plan.trialPriceUsdCents
          : basePrice;

      let discountCents = 0;
      let couponId: number | null = null;
      if (couponCode) {
        const cRes = await validateCoupon(couponCode, initialCharge);
        if (cRes.valid && cRes.coupon) {
          discountCents = cRes.discountCents;
          couponId = cRes.coupon.id;
        }
      }

      const finalAmountCents = Math.max(100, initialCharge - discountCents);

      // Create pending subscription record if recurring
      let subId: number | null = null;
      if (plan.billingInterval === 'month' || plan.billingInterval === 'year') {
        const [sub] = await db
          .insert(subscriptions)
          .values({
            userId,
            planId: plan.id,
            provider,
            status: 'pending',
            currency,
            amountCents: basePrice,
            consentTimestamp: new Date(),
            consentTermsVersion,
          })
          .returning();
        subId = sub.id;
      }

      const [paymentRec] = await db
        .insert(payments)
        .values({
          userId,
          subscriptionId: subId,
          sessionId: linkedSessionId,
          planId: plan.id,
          provider,
          idempotencyKey,
          amountCents: finalAmountCents,
          currency,
          status: 'pending',
          couponId,
          discountCents,
          metadataJson: JSON.stringify({ planCode, sessionToken: sessionToken || null }),
        })
        .returning();

      const baseUrl = getBaseUrl(req);
      const successUrl = sessionToken
        ? `${baseUrl}/results/${sessionToken}?checkout=success`
        : `${baseUrl}/dashboard?checkout=success`;
      const cancelUrl = `${baseUrl}/pricing?checkout=canceled`;

      if (provider === 'stripe') {
        const stripe = getStripeClient()!;
        const isRecurring = plan.billingInterval === 'month' || plan.billingInterval === 'year';

        const checkoutSession = await stripe.checkout.sessions.create({
          mode: isRecurring ? 'subscription' : 'payment',
          customer_email: req.authUser!.email,
          success_url: successUrl,
          cancel_url: cancelUrl,
          metadata: {
            paymentId: String(paymentRec.id),
            userId: String(userId),
            planCode: plan.code,
            sessionToken: sessionToken || '',
          },
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: currency.toLowerCase(),
                unit_amount: isRecurring ? basePrice : finalAmountCents,
                product_data: {
                  name: plan.name,
                  description: plan.description,
                },
                ...(isRecurring
                  ? { recurring: { interval: plan.billingInterval as 'month' | 'year' } }
                  : {}),
              },
            },
          ],
          ...(isRecurring && plan.trialDays > 0
            ? { subscription_data: { trial_period_days: plan.trialDays } }
            : {}),
        });

        await db
          .update(payments)
          .set({ providerPaymentId: checkoutSession.id })
          .where(eq(payments.id, paymentRec.id));

        return res.json({
          provider: 'stripe',
          checkoutUrl: checkoutSession.url,
          paymentId: paymentRec.id,
        });
      }

      if (provider === 'razorpay') {
        if (currency !== 'INR') {
          return res.status(400).json({ error: 'Razorpay checkout requires INR currency.' });
        }
        const order = await createRazorpayOrder({
          amountPaise: finalAmountCents,
          currency: 'INR',
          receipt: `cm_pay_${paymentRec.id}`,
          notes: { paymentId: String(paymentRec.id), planCode: plan.code },
        });
        await db
          .update(payments)
          .set({ providerPaymentId: order.id })
          .where(eq(payments.id, paymentRec.id));

        return res.json({
          provider: 'razorpay',
          orderId: order.id,
          amountPaise: order.amount,
          currency: order.currency,
          keyId: process.env.RAZORPAY_KEY_ID,
          paymentId: paymentRec.id,
        });
      }

      // PayPal
      const ppOrder = await createPayPalOrder({
        amountCents: finalAmountCents,
        currency,
        description: plan.name,
        returnUrl: `${baseUrl}/checkout?paypalOrderId=${paymentRec.id}`,
        cancelUrl,
      });
      await db
        .update(payments)
        .set({ providerPaymentId: ppOrder.id })
        .where(eq(payments.id, paymentRec.id));
      const approveLink = ppOrder.links.find((l) => l.rel === 'approve')?.href;

      return res.json({
        provider: 'paypal',
        orderId: ppOrder.id,
        checkoutUrl: approveLink,
        paymentId: paymentRec.id,
      });
    } catch (err) {
      console.error('Checkout creation error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to initiate payment checkout.',
      });
    }
  });

  app.post('/api/checkout/razorpay/verify', requireAuth, async (req: AuthRequest, res) => {
    const schema = z.object({
      paymentId: z.number().int().positive(),
      razorpayOrderId: z.string(),
      razorpayPaymentId: z.string(),
      razorpaySignature: z.string(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid verification payload.' });

    const valid = verifyRazorpaySignature(
      parsed.data.razorpayOrderId,
      parsed.data.razorpayPaymentId,
      parsed.data.razorpaySignature
    );
    if (!valid) {
      await recordFailedPayment(parsed.data.paymentId, 'Invalid Razorpay signature', getBaseUrl(req));
      return res.status(400).json({ error: 'Payment signature verification failed.' });
    }

    try {
      const fulfilled = await fulfillConfirmedPayment({
        paymentId: parsed.data.paymentId,
        providerPaymentId: parsed.data.razorpayPaymentId,
        baseUrl: getBaseUrl(req),
      });
      res.json({ verified: true, ...fulfilled });
    } catch {
      res.status(500).json({ error: 'Could not fulfill verified Razorpay payment.' });
    }
  });

  app.post('/api/subscriptions/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
    const subId = Number(req.params.id);
    if (!Number.isInteger(subId) || subId <= 0) {
      return res.status(400).json({ error: 'Invalid subscription ID.' });
    }
    try {
      const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.id, subId)).limit(1);
      if (!sub) return res.status(404).json({ error: 'Subscription not found.' });
      if (sub.userId !== req.authUser!.id && !req.authUser!.isAdmin) {
        return res.status(403).json({ error: 'Not authorized to cancel this subscription.' });
      }

      if (sub.provider === 'stripe' && sub.providerSubscriptionId) {
        const stripe = getStripeClient();
        if (stripe) {
          await stripe.subscriptions.update(sub.providerSubscriptionId, {
            cancel_at_period_end: true,
          });
        }
      }

      const [updated] = await db
        .update(subscriptions)
        .set({
          cancelAtPeriodEnd: true,
          canceledAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.id, sub.id))
        .returning();

      await logAudit(req.authUser!.id, 'subscription_canceled', 'subscription', sub.id, {});

      await sendTransactionalEmail({
        userId: req.authUser!.id,
        to: req.authUser!.email,
        templateKey: 'subscription_canceled',
        subject: 'Subscription Cancellation Confirmed — CogniMetric',
        headline: 'Your Subscription Will Not Renew',
        bodyLines: [
          'We have confirmed your subscription cancellation. You will not be billed again.',
          updated.currentPeriodEnd
            ? `Your Premium Membership features remain active until ${new Date(updated.currentPeriodEnd).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}.`
            : 'No further automatic renewals will occur.',
          'Any digital certificates already issued remain accessible in your Dashboard.',
        ],
      });

      res.json({ subscription: updated });
    } catch (err) {
      console.error('Cancel subscription error:', err);
      res.status(500).json({ error: 'Unable to cancel subscription right now.' });
    }
  });

  // =========================================================================
  // USER DASHBOARD, GENUINE REVIEWS & BRAIN TRAINING
  // =========================================================================
  app.get('/api/dashboard', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const isPremium = await hasActivePremiumAccess(userId);

      const [profileRows, userSessions, userCerts, userSubs, userPays, userInvs, trainingRows] =
        await Promise.all([
          db.select().from(userProfiles).where(eq(userProfiles.userId, userId)).limit(1),
          db
            .select()
            .from(assessmentSessions)
            .where(eq(assessmentSessions.userId, userId))
            .orderBy(desc(assessmentSessions.startedAt)),
          db
            .select()
            .from(certificates)
            .where(eq(certificates.userId, userId))
            .orderBy(desc(certificates.issuedAt)),
          db
            .select({
              subscription: subscriptions,
              plan: subscriptionPlans,
            })
            .from(subscriptions)
            .innerJoin(subscriptionPlans, eq(subscriptions.planId, subscriptionPlans.id))
            .where(eq(subscriptions.userId, userId))
            .orderBy(desc(subscriptions.createdAt)),
          db
            .select()
            .from(payments)
            .where(eq(payments.userId, userId))
            .orderBy(desc(payments.createdAt)),
          db
            .select()
            .from(invoices)
            .where(eq(invoices.userId, userId))
            .orderBy(desc(invoices.issuedAt)),
          db
            .select()
            .from(brainTrainingSessions)
            .where(eq(brainTrainingSessions.userId, userId))
            .orderBy(desc(brainTrainingSessions.completedAt))
            .limit(30),
        ]);

      // Attach scores & cognitive profiles to sessions (strictly redacted while locked)
      const enrichedSessions = await Promise.all(
        userSessions.map(async (s) => {
          const [raw] = await db.select().from(rawScores).where(eq(rawScores.sessionId, s.id)).limit(1);
          if (!s.isUnlocked) {
            return {
              ...s,
              rawScore: raw
                ? {
                    totalQuestions: raw.totalQuestions,
                    answeredCount: Math.max(0, raw.totalQuestions - raw.unansweredCount),
                    unansweredCount: raw.unansweredCount,
                    correctCount: null,
                    accuracyPct: null,
                  }
                : null,
              standardizedScore: null,
              cognitiveProfiles: [],
            };
          }
          const [std] = await db
            .select()
            .from(standardizedScores)
            .where(eq(standardizedScores.sessionId, s.id))
            .limit(1);
          const domains = await db.select().from(cognitiveProfiles).where(eq(cognitiveProfiles.sessionId, s.id));
          return {
            ...s,
            rawScore: raw
              ? {
                  ...raw,
                  answeredCount: Math.max(0, raw.totalQuestions - raw.unansweredCount),
                }
              : null,
            standardizedScore: std || null,
            cognitiveProfiles: domains,
          };
        })
      );

      res.json({
        user: req.authUser,
        profile: profileRows[0] || null,
        isPremium,
        sessions: enrichedSessions,
        certificates: userCerts,
        subscriptions: userSubs.map((r) => ({ ...r.subscription, planName: r.plan.name, planCode: r.plan.code, billingInterval: r.plan.billingInterval })),
        payments: userPays,
        invoices: userInvs,
        brainTraining: trainingRows,
      });
    } catch (err) {
      console.error('Dashboard fetch error:', err);
      res.status(500).json({ error: 'Unable to load dashboard data.' });
    }
  });

  app.post('/api/reviews', requireAuth, async (req: AuthRequest, res) => {
    const schema = z.object({
      displayName: z.string().min(2).max(80),
      roleOrLocation: z.string().min(2).max(100),
      rating: z.number().int().min(1).max(5),
      comment: z.string().min(15).max(800),
      sessionId: z.number().int().positive().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please provide your display name, role/location, rating (1-5), and feedback (15+ chars).' });
    }
    try {
      const completed = await db
        .select({ id: assessmentSessions.id })
        .from(assessmentSessions)
        .where(
          and(
            eq(assessmentSessions.userId, req.authUser!.id),
            eq(assessmentSessions.status, 'completed')
          )
        )
        .limit(1);
      if (completed.length === 0) {
        return res.status(403).json({
          error: 'Only verified users who have completed an assessment can submit feedback.',
        });
      }

      const [review] = await db
        .insert(customerReviews)
        .values({
          userId: req.authUser!.id,
          sessionId: parsed.data.sessionId ?? completed[0].id,
          displayName: parsed.data.displayName.trim(),
          roleOrLocation: parsed.data.roleOrLocation.trim(),
          rating: parsed.data.rating,
          comment: parsed.data.comment.trim(),
          isApproved: false, // Requires moderation approval before appearing publicly
        })
        .returning();

      res.status(201).json({
        review,
        message: 'Thank you. Your verified feedback has been submitted for moderation.',
      });
    } catch {
      res.status(500).json({ error: 'Failed to submit feedback.' });
    }
  });

  app.post('/api/brain-training/sessions', requireAuth, async (req: AuthRequest, res) => {
    const schema = z.object({
      exerciseType: z.enum(['n_back_memory', 'mental_arithmetic', 'spatial_rotation', 'matrix_speed']),
      difficulty: z.number().int().min(1).max(5),
      score: z.number().int().min(0).max(10000),
      accuracyPct: z.number().min(0).max(100),
      durationSec: z.number().int().min(1).max(3600),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid training session payload.' });

    try {
      const isPrem = req.authUser!.isAdmin || (await hasActivePremiumAccess(req.authUser!.id));
      if (!isPrem) {
        return res.status(403).json({ error: 'Active Premium Membership is required to save brain-training progress.' });
      }
      const [rec] = await db
        .insert(brainTrainingSessions)
        .values({
          userId: req.authUser!.id,
          ...parsed.data,
        })
        .returning();
      res.status(201).json({ session: rec });
    } catch {
      res.status(500).json({ error: 'Failed to save training session.' });
    }
  });

  // =========================================================================
  // ADMIN PANEL API (STRICT RBAC)
  // =========================================================================
  app.get('/api/admin/overview', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
    try {
      const [
        allUsers,
        allSessions,
        allCerts,
        allSubs,
        allPays,
        recentAudits,
        recentEmails,
        openTickets,
      ] = await Promise.all([
        db.select().from(users),
        db.select().from(assessmentSessions),
        db.select().from(certificates),
        db.select().from(subscriptions),
        db.select().from(payments),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(25),
        db.select().from(emailLogs).orderBy(desc(emailLogs.sentAt)).limit(30),
        db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)).limit(20),
      ]);

      const completedSessions = allSessions.filter((s) => s.status === 'completed');
      const activeSubs = allSubs.filter((s) => s.status === 'active' || s.status === 'trialing');
      const canceledSubs = allSubs.filter((s) => s.cancelAtPeriodEnd || s.status === 'canceled');
      const succeededPays = allPays.filter((p) => p.status === 'succeeded');
      const failedPays = allPays.filter((p) => p.status === 'failed');

      const totalRevenueCents = succeededPays.reduce((acc, p) => acc + p.amountCents, 0);
      const mrrCents = activeSubs.reduce((acc, s) => acc + s.amountCents, 0);
      const completionRate =
        allSessions.length > 0
          ? Number(((completedSessions.length / allSessions.length) * 100).toFixed(1))
          : 0;
      const conversionRate =
        completedSessions.length > 0
          ? Number(((succeededPays.length / completedSessions.length) * 100).toFixed(1))
          : 0;
      const cancellationRate =
        allSubs.length > 0 ? Number(((canceledSubs.length / allSubs.length) * 100).toFixed(1)) : 0;

      res.json({
        kpis: {
          totalUsers: allUsers.length,
          totalSessions: allSessions.length,
          completedAssessments: completedSessions.length,
          certificatesIssued: allCerts.length,
          activeSubscriptions: activeSubs.length,
          mrrCents,
          totalRevenueCents,
          failedPayments: failedPays.length,
          subscriptionCancellations: canceledSubs.length,
          completionRate,
          conversionRate,
          cancellationRate,
          retentionRate: Number((100 - cancellationRate).toFixed(1)),
        },
        recentAudits,
        recentEmails,
        openTickets,
      });
    } catch (err) {
      console.error('Admin overview error:', err);
      res.status(500).json({ error: 'Unable to load admin metrics.' });
    }
  });

  app.get('/api/admin/users', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const rows = await db
        .select({
          id: users.id,
          email: users.email,
          authProvider: users.authProvider,
          emailVerified: users.emailVerified,
          status: users.status,
          createdAt: users.createdAt,
          fullName: userProfiles.fullName,
          country: userProfiles.country,
          adminRole: adminUsers.role,
        })
        .from(users)
        .leftJoin(userProfiles, eq(users.id, userProfiles.userId))
        .leftJoin(adminUsers, eq(users.id, adminUsers.userId))
        .orderBy(desc(users.createdAt))
        .limit(100);

      res.json({ users: rows });
    } catch {
      res.status(500).json({ error: 'Failed to load users.' });
    }
  });

  app.patch('/api/admin/users/:id/status', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    const targetId = Number(req.params.id);
    const status = req.body?.status;
    if (!['active', 'suspended'].includes(status)) {
      return res.status(400).json({ error: 'Status must be active or suspended.' });
    }
    try {
      const [updated] = await db
        .update(users)
        .set({ status, updatedAt: new Date() })
        .where(eq(users.id, targetId))
        .returning();
      await logAudit(req.authUser!.id, 'user_status_changed', 'user', targetId, { status });
      res.json({ user: updated });
    } catch {
      res.status(500).json({ error: 'Failed to update user status.' });
    }
  });

  // Admin: Assessment & Question Management
  app.get('/api/admin/questions', requireAuth, requireAdmin, async (_req, res) => {
    try {
      await ensureSeeded();
      const [allAssessments, versions, qList, optList] = await Promise.all([
        db.select().from(assessments),
        db.select().from(assessmentVersions),
        db.select().from(questions).orderBy(questions.assessmentVersionId, questions.orderIndex),
        db.select().from(answerOptions),
      ]);
      const optMap = new Map<number, typeof optList>();
      for (const o of optList) {
        const arr = optMap.get(o.questionId) || [];
        arr.push(o);
        optMap.set(o.questionId, arr);
      }
      res.json({
        assessments: allAssessments,
        versions,
        questions: qList.map((q) => ({ ...q, options: optMap.get(q.id) || [] })),
      });
    } catch {
      res.status(500).json({ error: 'Failed to load question bank.' });
    }
  });

  app.post('/api/admin/questions', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    const schema = z.object({
      assessmentVersionId: z.number().int().positive(),
      category: z.enum(['pattern', 'logical', 'numerical', 'spatial', 'verbal', 'memory']),
      difficulty: z.number().int().min(1).max(5),
      weight: z.number().min(0.5).max(5),
      promptText: z.string().min(5),
      stimulusText: z.string().nullable().optional(),
      explanation: z.string().min(5),
      timeRecommendedSec: z.number().int().min(10).max(300).default(45),
      options: z
        .array(
          z.object({
            optionKey: z.enum(['A', 'B', 'C', 'D']),
            optionText: z.string().min(1),
            isCorrect: z.boolean(),
          })
        )
        .length(4),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid question payload.' });
    }
    try {
      const existing = await db
        .select({ maxIdx: sql<number>`coalesce(max(${questions.orderIndex}), 0)` })
        .from(questions)
        .where(eq(questions.assessmentVersionId, parsed.data.assessmentVersionId));
      const nextOrder = Number(existing[0]?.maxIdx || 0) + 1;

      const [newQ] = await db
        .insert(questions)
        .values({
          assessmentVersionId: parsed.data.assessmentVersionId,
          category: parsed.data.category,
          orderIndex: nextOrder,
          difficulty: parsed.data.difficulty,
          weight: parsed.data.weight,
          promptText: parsed.data.promptText,
          stimulusText: parsed.data.stimulusText ?? null,
          explanation: parsed.data.explanation,
          timeRecommendedSec: parsed.data.timeRecommendedSec,
          isActive: true,
        })
        .returning();

      const insertedOpts = await db
        .insert(answerOptions)
        .values(parsed.data.options.map((o) => ({ ...o, questionId: newQ.id })))
        .returning();

      await logAudit(req.authUser!.id, 'question_created', 'question', newQ.id, {
        category: newQ.category,
      });
      res.status(201).json({ question: { ...newQ, options: insertedOpts } });
    } catch {
      res.status(500).json({ error: 'Could not create question.' });
    }
  });

  app.delete('/api/admin/questions/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    const qId = Number(req.params.id);
    try {
      await db.update(questions).set({ isActive: false }).where(eq(questions.id, qId));
      await logAudit(req.authUser!.id, 'question_archived', 'question', qId, {});
      res.json({ archived: true });
    } catch {
      res.status(500).json({ error: 'Failed to archive question.' });
    }
  });

  // Admin: Norm Tables
  app.get('/api/admin/norms', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const rows = await db.select().from(normTables).orderBy(desc(normTables.createdAt));
      res.json({ norms: rows });
    } catch {
      res.status(500).json({ error: 'Failed to load norm tables.' });
    }
  });

  app.post('/api/admin/norms', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    const schema = z.object({
      assessmentVersionId: z.number().int().positive(),
      versionName: z.string().min(3),
      ageGroupMin: z.number().int().min(18).max(99),
      ageGroupMax: z.number().int().min(18).max(99),
      referencePopulation: z.string().min(5),
      sampleSize: z.number().int().min(0),
      meanRaw: z.number().positive(),
      sdRaw: z.number().positive(),
      isValidated: z.boolean(),
      notes: z.string().min(5),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid norm table fields.' });

    try {
      const [created] = await db.insert(normTables).values(parsed.data).returning();
      await logAudit(req.authUser!.id, 'norm_table_created', 'norm_table', created.id, {
        isValidated: created.isValidated,
      });
      res.status(201).json({ norm: created });
    } catch {
      res.status(500).json({ error: 'Failed to create norm table.' });
    }
  });

  // Admin: Certificates Management (View, Revoke, Reissue)
  app.get('/api/admin/certificates', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const rows = await db.select().from(certificates).orderBy(desc(certificates.issuedAt)).limit(100);
      res.json({ certificates: rows });
    } catch {
      res.status(500).json({ error: 'Failed to load certificates.' });
    }
  });

  app.post('/api/admin/certificates/:id/revoke', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    const certId = Number(req.params.id);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (reason.length < 5) {
      return res.status(400).json({ error: 'A revocation reason (5+ characters) is required for audit compliance.' });
    }
    try {
      const [updated] = await db
        .update(certificates)
        .set({
          status: 'revoked',
          revokedAt: new Date(),
          revokedReason: reason,
          revokedByAdminId: req.authUser!.id,
        })
        .where(eq(certificates.id, certId))
        .returning();
      await logAudit(req.authUser!.id, 'certificate_revoked', 'certificate', certId, { reason });
      res.json({ certificate: updated });
    } catch {
      res.status(500).json({ error: 'Could not revoke certificate.' });
    }
  });

  app.post('/api/admin/certificates/:id/reinstate', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    const certId = Number(req.params.id);
    try {
      const [updated] = await db
        .update(certificates)
        .set({
          status: 'valid',
          revokedAt: null,
          revokedReason: null,
        })
        .where(eq(certificates.id, certId))
        .returning();
      await logAudit(req.authUser!.id, 'certificate_reinstated', 'certificate', certId, {});
      res.json({ certificate: updated });
    } catch {
      res.status(500).json({ error: 'Could not reinstate certificate.' });
    }
  });

  // Admin: Plans & Coupons Management
  app.get('/api/admin/plans', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const [plans, allCoupons] = await Promise.all([
        db.select().from(subscriptionPlans),
        db.select().from(coupons).orderBy(desc(coupons.createdAt)),
      ]);
      res.json({ plans, coupons: allCoupons });
    } catch {
      res.status(500).json({ error: 'Failed to load pricing configuration.' });
    }
  });

  app.put('/api/admin/plans/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    const planId = Number(req.params.id);
    const schema = z.object({
      priceUsdCents: z.number().int().min(0),
      priceEurCents: z.number().int().min(0),
      priceGbpCents: z.number().int().min(0),
      priceInrPaise: z.number().int().min(0),
      trialDays: z.number().int().min(0).max(90),
      trialPriceUsdCents: z.number().int().min(0),
      isActive: z.boolean(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid pricing values.' });

    try {
      const [updated] = await db
        .update(subscriptionPlans)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(subscriptionPlans.id, planId))
        .returning();
      await logAudit(req.authUser!.id, 'plan_updated', 'subscription_plan', planId, parsed.data);
      res.json({ plan: updated });
    } catch {
      res.status(500).json({ error: 'Failed to update plan.' });
    }
  });

  app.post('/api/admin/coupons', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    const schema = z.object({
      code: z.string().min(3).max(32),
      discountType: z.enum(['percent', 'fixed']),
      discountValue: z.number().int().min(1),
      maxRedemptions: z.number().int().min(1).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid coupon parameters.' });

    try {
      const [created] = await db
        .insert(coupons)
        .values({
          code: parsed.data.code.trim().toUpperCase(),
          discountType: parsed.data.discountType,
          discountValue: parsed.data.discountValue,
          maxRedemptions: parsed.data.maxRedemptions ?? null,
          isActive: true,
        })
        .returning();
      await logAudit(req.authUser!.id, 'coupon_created', 'coupon', created.id, { code: created.code });
      res.status(201).json({ coupon: created });
    } catch {
      res.status(500).json({ error: 'Coupon code already exists or failed to create.' });
    }
  });

  // Admin: CMS, FAQs, Legal, Reviews & Support Tickets
  app.get('/api/admin/cms', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const [rows, reviews, tickets] = await Promise.all([
        db.select().from(cmsContent),
        db.select().from(customerReviews).orderBy(desc(customerReviews.createdAt)),
        db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)),
      ]);
      res.json({ cms: rows, reviews, tickets });
    } catch {
      res.status(500).json({ error: 'Failed to load CMS content.' });
    }
  });

  app.put('/api/admin/cms/:key', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    const schema = z.object({ title: z.string().min(2), content: z.string().min(2) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Title and content are required.' });
    try {
      const [updated] = await db
        .update(cmsContent)
        .set({
          title: parsed.data.title,
          content: parsed.data.content,
          updatedAt: new Date(),
          updatedByUserId: req.authUser!.id,
        })
        .where(eq(cmsContent.key, req.params.key))
        .returning();
      await logAudit(req.authUser!.id, 'cms_updated', 'cms_content', req.params.key, {});
      res.json({ item: updated });
    } catch {
      res.status(500).json({ error: 'Failed to update CMS item.' });
    }
  });

  app.patch('/api/admin/reviews/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const isApproved = Boolean(req.body?.isApproved);
    try {
      const [updated] = await db
        .update(customerReviews)
        .set({ isApproved })
        .where(eq(customerReviews.id, id))
        .returning();
      await logAudit(req.authUser!.id, 'review_moderated', 'customer_review', id, { isApproved });
      res.json({ review: updated });
    } catch {
      res.status(500).json({ error: 'Failed to update review approval.' });
    }
  });

  app.patch('/api/admin/tickets/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const status = req.body?.status;
    const adminNotes = typeof req.body?.adminNotes === 'string' ? req.body.adminNotes : undefined;
    if (!['open', 'in_progress', 'resolved'].includes(status)) {
      return res.status(400).json({ error: 'Invalid ticket status.' });
    }
    try {
      const [updated] = await db
        .update(supportTickets)
        .set({ status, adminNotes, updatedAt: new Date() })
        .where(eq(supportTickets.id, id))
        .returning();
      await logAudit(req.authUser!.id, 'support_ticket_updated', 'support_ticket', id, { status });
      res.json({ ticket: updated });
    } catch {
      res.status(500).json({ error: 'Failed to update support ticket.' });
    }
  });

  // Admin: Grant authorized test/comp unlock for a session (explicitly audited, never a fake payment)
  app.post('/api/admin/sessions/:sessionToken/grant-access', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const [sess] = await db
        .select()
        .from(assessmentSessions)
        .where(eq(assessmentSessions.sessionToken, req.params.sessionToken))
        .limit(1);
      if (!sess) return res.status(404).json({ error: 'Session not found.' });
      const targetUserId = sess.userId || req.authUser!.id;
      await db
        .update(assessmentSessions)
        .set({ userId: targetUserId, isUnlocked: true, unlockedVia: 'admin' })
        .where(eq(assessmentSessions.id, sess.id));
      const cert = await issueCertificateForSession(sess.id, targetUserId);
      await logAudit(req.authUser!.id, 'admin_complimentary_unlock', 'assessment_session', sess.id, {
        certificateNumber: cert.certificateNumber,
      });
      res.json({ unlocked: true, certificate: cert });
    } catch {
      res.status(500).json({ error: 'Could not grant access to session.' });
    }
  });

  // =========================================================================
  // VITE DEV MIDDLEWARE / STATIC PRODUCTION SPA SERVING
  // =========================================================================
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CogniMetric server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
