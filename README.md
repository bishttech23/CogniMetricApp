# CogniMetric — International IQ Assessment & Digital Certificate SaaS Platform

CogniMetric is a full-stack international cognitive reasoning assessment, psychometric scoring, digital certificate issuance, and subscription SaaS platform built with React, TypeScript, Tailwind CSS, Express, Drizzle ORM, Cloud SQL (PostgreSQL), and Firebase Authentication.

---

## 1. Project Architecture

- **Frontend (`/src/`)**:
  - React 19 + TypeScript + Tailwind CSS v4 + Wouter SPA routing + Recharts visualizations.
  - Modular pages: `HomePage`, `TestPage` (42-item + 12-item assessment engine), `ResultsPage`, `VerifyPage` (`/verify/:certId`), `LoginPage`, `PricingCheckoutPage`, `DashboardPage`, `BrainTrainingPage`, `AdminPage`, `LegalPage`.
  - Vector geometric SVG matrix & spatial renderer (`src/components/VisualPuzzleSvg.tsx`).
- **Backend (`/server.ts` & `/src/server/`)**:
  - Express full-stack server with Vite dev middleware (`npm run dev`) and static production serving (`npm run build && npm start`).
  - `src/server/auth.ts`: Unified Firebase Google ID token verification + bcrypt email/password authentication with HMAC-SHA256 Bearer tokens and Admin RBAC.
  - `src/server/questionBank.ts`: 42 original progressive-difficulty primary items across 6 domains (Pattern, Logical, Numerical, Spatial, Verbal, Memory) + 12 Executive Sprint items.
  - `src/server/scoring.ts`: Modular difficulty-weighted scoring engine with normal CDF percentile computation and transparent experimental vs. validated norm labeling.
  - `src/server/certificates.ts`: Tamper-evident digital certificate issuance, SHA-256 integrity signatures, QR verification code generation (`qrcode`), and print-grade vector PDF generation (`pdfkit`) for both Certificates and Full Cognitive Reports.
  - `src/server/payments.ts`: Live multi-currency Checkout & Webhook integrations for Stripe, Razorpay (INR), and PayPal, with idempotency protection, coupons, invoices, and online subscription cancellation.
  - `src/server/email.ts`: Branded HTML transactional email automation via Nodemailer SMTP with PostgreSQL `email_logs` audit history.
- **Database (`/src/db/`)**:
  - 26 normalized PostgreSQL tables managed with Drizzle ORM (`src/db/schema.ts`, `src/db/index.ts`, `src/db/drizzle.config.ts`).

---

## 2. Installation & Local Development

```bash
npm install
npm run dev
```

The server listens on port `3000` (`http://localhost:3000`).

---

## 3. Environment Variables

Configure secrets via your hosting platform's Secrets panel (never commit `.env` to source control). See `.env.example`:

- **Cloud SQL Runtime (auto-injected in AI Studio)**: `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`
- **Application**: `APP_URL`, `AUTH_TOKEN_SECRET`, `ADMIN_BOOTSTRAP_EMAIL`
- **Stripe**: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
- **Razorpay (INR)**: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- **PayPal**: `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_API_BASE`
- **Transactional Email (SMTP)**: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`

---

## 4. Database Setup & Seeding

1. Provision Cloud SQL PostgreSQL and apply the Drizzle schema (`src/db/schema.ts`).
2. On first request to `/api/bootstrap` or `/api/assessments/start`, `ensureSeeded()` idempotently seeds:
   - Primary 42-item assessment (`CM-CORE-2026-V1`) and Premium 12-item sprint (`CM-EXEC-2026-V1`).
   - Provisional norm tables (`isValidated: false`).
   - Multi-currency pricing plans (`free`, `certificate_one_time`, `premium_monthly`, `premium_annual`).
   - Default promotional coupon (`WELCOME20`).
   - Homepage CMS copy, FAQs, and all 7 legal/compliance documents.
   - `customer_reviews` intentionally starts empty; only verified participants who complete an assessment can submit reviews.

---

## 5. Payment Gateway Configuration

- **Stripe**: Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. Point your Stripe webhook endpoint to `https://<your-domain>/api/webhooks/stripe` listening for `checkout.session.completed`, `invoice.payment_failed`, and `customer.subscription.deleted`.
- **Razorpay**: Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` for INR transactions.
- **PayPal**: Set `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, and `PAYPAL_API_BASE` (`https://api-m.sandbox.paypal.com` or live `https://api-m.paypal.com`).

Checkout strictly enforces explicit billing and automatic renewal consent before initiating any gateway session and never fabricates payment confirmations when credentials are unconfigured.

---

## 6. Admin Account Setup

- The platform owner email configured during provisioning (or `ADMIN_BOOTSTRAP_EMAIL`) is automatically assigned `super_admin` access in `admin_users` upon signing in via Google or Email.
- Access the role-protected console at `/admin` to manage users, question banks, validated norm tables, certificate revocations, pricing, coupons, CMS/FAQs/legal documents, review moderation, support tickets, and email delivery logs.

---

## 7. Deployment

```bash
npm run build
NODE_ENV=production npm start
```

---

## 8. Acceptance Testing Checklist

1. **Auth**: Sign in with Google or register/login via Email at `/login`; verify email and test password recovery dispatch.
2. **Assessment Engine**: Complete `/test` (flag questions, refresh to test session resume, submit).
3. **Psychometric Scoring**: Confirm honest `Experimental Cognitive Performance Index` labeling, bell curve position, and accuracy counts on `/results/:sessionToken`.
4. **Certificates & QR Verification**: Unlock via real checkout (or Super Admin audited test unlock), download both Certificate PDF and Full Report PDF, and scan/visit `/verify/:certId`.
5. **Admin Governance**: Revoke a certificate in `/admin` with an audit reason and confirm `/verify/:certId` immediately reflects `Revoked`.
6. **Privacy & Compliance**: Test GDPR JSON data export, certificate privacy modes (`full`/`initials`/`anonymous`), subscription cancellation, and permanent account deletion in `/dashboard`.
