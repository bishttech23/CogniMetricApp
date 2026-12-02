import nodemailer from 'nodemailer';
import { db } from '../db/index.ts';
import { emailLogs } from '../db/schema.ts';

export type EmailTemplateKey =
  | 'welcome'
  | 'email_verification'
  | 'password_reset'
  | 'assessment_completed'
  | 'report_unlocked'
  | 'certificate_issued'
  | 'certificate_downloaded'
  | 'payment_confirmed'
  | 'subscription_activated'
  | 'upcoming_renewal'
  | 'payment_failed'
  | 'subscription_canceled'
  | 'refund_confirmed';

interface SendEmailParams {
  userId?: number | null;
  to: string;
  templateKey: EmailTemplateKey;
  subject: string;
  headline: string;
  bodyLines: string[];
  ctaLabel?: string;
  ctaUrl?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderBrandedEmailHtml(params: SendEmailParams): string {
  const paragraphs = params.bodyLines
    .map(
      (line) =>
        `<p style="margin:0 0 14px;color:#334155;font-size:15px;line-height:1.65;">${escapeHtml(line)}</p>`
    )
    .join('');

  const ctaHtml =
    params.ctaLabel && params.ctaUrl
      ? `<div style="margin:28px 0 18px;">
           <a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;background:#1D4ED8;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:8px;">
             ${escapeHtml(params.ctaLabel)}
           </a>
         </div>`
      : '';

  return `<!doctype html>
<html lang="en">
<body style="margin:0;padding:32px 16px;background:#F8FAFC;font-family:'DM Sans',-apple-system,BlinkMacSystemFont,sans-serif;">
  <div style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;overflow:hidden;">
    <div style="padding:24px 32px;border-bottom:1px solid #E2E8F0;">
      <span style="font-size:18px;font-weight:700;color:#0F172A;letter-spacing:-0.02em;">CogniMetric</span>
    </div>
    <div style="padding:32px;">
      <h1 style="margin:0 0 18px;font-size:22px;font-weight:700;color:#0F172A;line-height:1.3;">${escapeHtml(params.headline)}</h1>
      ${paragraphs}
      ${ctaHtml}
    </div>
    <div style="padding:20px 32px;background:#F8FAFC;border-top:1px solid #E2E8F0;font-size:12px;color:#64748B;line-height:1.5;">
      CogniMetric Assessment Services Ltd. · International Cognitive Assessments<br/>
      Online assessments are informational and do not replace professionally administered clinical psychological evaluations.
    </div>
  </div>
</body>
</html>`;
}

export async function sendTransactionalEmail(params: SendEmailParams) {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM || 'CogniMetric <no-reply@cognimetric.org>';

  const html = renderBrandedEmailHtml(params);
  const plainPreview = params.bodyLines.join(' ').slice(0, 500);

  let deliveryStatus: 'sent' | 'logged_no_smtp' | 'failed' = 'logged_no_smtp';
  let providerMessageId: string | null = null;
  let errorMessage: string | null = null;

  if (host && user && pass) {
    try {
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
      });
      const info = await transporter.sendMail({
        from,
        to: params.to,
        subject: params.subject,
        text: `${params.headline}\n\n${params.bodyLines.join('\n\n')}${params.ctaUrl ? `\n\n${params.ctaLabel}: ${params.ctaUrl}` : ''}`,
        html,
      });
      deliveryStatus = 'sent';
      providerMessageId = info.messageId || null;
    } catch (err) {
      deliveryStatus = 'failed';
      errorMessage = err instanceof Error ? err.message : 'SMTP delivery error';
      console.error('SMTP email failed:', errorMessage);
    }
  }

  try {
    await db.insert(emailLogs).values({
      userId: params.userId ?? null,
      recipientEmail: params.to,
      templateKey: params.templateKey,
      subject: params.subject,
      bodyPreview: plainPreview,
      deliveryStatus,
      providerMessageId,
      errorMessage,
    });
  } catch (err) {
    console.error('Failed logging transactional email:', err);
  }

  return { deliveryStatus, providerMessageId, errorMessage };
}
