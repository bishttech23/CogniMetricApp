import crypto from 'crypto';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  assessmentSessions,
  certificates,
  cognitiveProfiles,
  rawScores,
  standardizedScores,
  userProfiles,
} from '../db/schema.ts';
import { DOMAIN_LABELS, type CognitiveDomain } from './scoring.ts';

const ISSUER_LEGAL_NAME = 'CogniMetric Assessment Services Ltd.';

export function formatRecipientForPrivacy(fullName: string, privacyMode: string): string {
  const cleaned = fullName.trim() || 'Assessment Candidate';
  if (privacyMode === 'anonymous') {
    return 'Verified Candidate (Name Withheld by Privacy Setting)';
  }
  if (privacyMode === 'initials') {
    return cleaned
      .split(/\s+/)
      .map((part) => (part[0] ? `${part[0].toUpperCase()}.` : ''))
      .join(' ');
  }
  return cleaned;
}

export function generateCertificateNumber(): string {
  const year = new Date().getFullYear();
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `CM-${year}-${rand}`;
}

export function computeCertificateSignature(payload: {
  certificateNumber: string;
  sessionId: number;
  recipientName: string;
  reportedScore: number;
  assessmentDateIso: string;
}): string {
  const secret = process.env.AUTH_TOKEN_SECRET || 'cognimetric-cert-integrity-v1';
  return crypto
    .createHmac('sha256', secret)
    .update(
      `${payload.certificateNumber}|${payload.sessionId}|${payload.recipientName}|${payload.reportedScore}|${payload.assessmentDateIso}`
    )
    .digest('hex')
    .slice(0, 32)
    .toUpperCase();
}

export async function issueCertificateForSession(sessionId: number, userId: number, customName?: string) {
  try {
    const existing = await db
      .select()
      .from(certificates)
      .where(eq(certificates.sessionId, sessionId))
      .limit(1);
    if (existing.length > 0) {
      return existing[0];
    }

    const [session] = await db
      .select()
      .from(assessmentSessions)
      .where(eq(assessmentSessions.id, sessionId))
      .limit(1);
    if (!session || session.status !== 'completed') {
      throw new Error('Cannot issue certificate for an incomplete assessment session.');
    }

    const [stdScore] = await db
      .select()
      .from(standardizedScores)
      .where(eq(standardizedScores.sessionId, sessionId))
      .limit(1);
    if (!stdScore) {
      throw new Error('Assessment score not found.');
    }

    const [profile] = await db
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.userId, userId))
      .limit(1);

    const recipientName = (customName || profile?.fullName || 'Verified Candidate').trim();
    const privacyMode = profile?.privacyCertificateDisplay || 'full';
    const certificateNumber = generateCertificateNumber();
    const assessmentDate = session.completedAt || new Date();
    const signatureHash = computeCertificateSignature({
      certificateNumber,
      sessionId,
      recipientName,
      reportedScore: stdScore.estimatedIndexScore,
      assessmentDateIso: assessmentDate.toISOString(),
    });

    const [created] = await db
      .insert(certificates)
      .values({
        certificateNumber,
        sessionId,
        userId,
        recipientName,
        reportedScore: stdScore.estimatedIndexScore,
        scoreLabel: stdScore.scoreLabel,
        percentile: stdScore.isClinicallyValidated ? stdScore.percentile : stdScore.percentile,
        referencePopulation: stdScore.referencePopulation,
        assessmentDate,
        status: 'valid',
        issuerLegalName: ISSUER_LEGAL_NAME,
        signatureHash,
        privacyMode,
      })
      .returning();

    return created;
  } catch (error) {
    console.error('Certificate issuance failed:', error);
    throw new Error('Could not issue digital certificate.', { cause: error });
  }
}

export async function generateCertificatePdfBuffer(
  certificate: typeof certificates.$inferSelect,
  baseUrl: string
): Promise<Buffer> {
  const verifyUrl = `${baseUrl.replace(/\/$/, '')}/verify/${certificate.certificateNumber}`;
  const qrBuffer = await QRCode.toBuffer(verifyUrl, {
    width: 140,
    margin: 1,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 40,
      info: {
        Title: `Certificate of IQ Assessment - ${certificate.certificateNumber}`,
        Author: certificate.issuerLegalName,
        Subject: 'Digital Cognitive Assessment Certificate',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width;
    const pageH = doc.page.height;

    // Background clean white
    doc.rect(0, 0, pageW, pageH).fill('#FFFFFF');

    // Outer subtle slate border
    doc
      .rect(24, 24, pageW - 48, pageH - 48)
      .lineWidth(1.5)
      .stroke('#CBD5E1');

    // Inner cobalt hairline accent border
    doc
      .rect(34, 34, pageW - 68, pageH - 68)
      .lineWidth(0.75)
      .stroke('#1D4ED8');

    // Top geometric brand mark & header
    doc.circle(pageW / 2, 74, 16).lineWidth(1.8).stroke('#1D4ED8');
    doc.circle(pageW / 2, 74, 4).fill('#1D4ED8');

    doc
      .font('Helvetica-Bold')
      .fontSize(13)
      .fillColor('#1D4ED8')
      .text('COGNIMETRIC', 0, 98, { align: 'center', characterSpacing: 3 });

    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor('#64748B')
      .text('INTERNATIONAL COGNITIVE ASSESSMENT REGISTRY', 0, 116, {
        align: 'center',
        characterSpacing: 1.5,
      });

    // Main title
    doc
      .font('Helvetica-Bold')
      .fontSize(28)
      .fillColor('#0F172A')
      .text('Certificate of IQ Assessment', 0, 144, { align: 'center' });

    // Divider line
    doc
      .moveTo(pageW / 2 - 90, 184)
      .lineTo(pageW / 2 + 90, 184)
      .lineWidth(1)
      .stroke('#CBD5E1');

    doc
      .font('Helvetica')
      .fontSize(11)
      .fillColor('#64748B')
      .text('This certifies that', 0, 198, { align: 'center' });

    // Recipient full name
    doc
      .font('Helvetica-Bold')
      .fontSize(26)
      .fillColor('#0F172A')
      .text(certificate.recipientName, 60, 218, { align: 'center', width: pageW - 120 });

    doc
      .font('Helvetica')
      .fontSize(11)
      .fillColor('#475569')
      .text(
        'has completed the structured multi-domain cognitive reasoning assessment administered online by CogniMetric Assessment Services Ltd.',
        110,
        256,
        { align: 'center', width: pageW - 220 }
      );

    // Score card block (subtle cool slate)
    const boxW = 360;
    const boxX = (pageW - boxW) / 2;
    doc.roundedRect(boxX, 294, boxW, 92, 8).fill('#F8FAFC').stroke('#E2E8F0');

    doc
      .font('Helvetica-Bold')
      .fontSize(38)
      .fillColor('#1D4ED8')
      .text(String(certificate.reportedScore), boxX, 306, { width: boxW, align: 'center' });

    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor('#0F172A')
      .text(certificate.scoreLabel, boxX + 12, 350, { width: boxW - 24, align: 'center' });

    const percentileLine =
      certificate.percentile !== null
        ? `Estimated ${certificate.percentile}th Percentile · ${certificate.referencePopulation}`
        : certificate.referencePopulation;
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#64748B')
      .text(percentileLine, boxX + 14, 366, { width: boxW - 28, align: 'center' });

    // Bottom metadata & QR verification section
    const bottomY = 420;
    const assessDateStr = new Date(certificate.assessmentDate).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    const issueDateStr = new Date(certificate.issuedAt).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

    // Left column: Issuer & Digital Signature
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor('#0F172A')
      .text(certificate.issuerLegalName, 64, bottomY);
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#475569')
      .text(`Assessment Completed: ${assessDateStr}`, 64, bottomY + 18);
    doc.text(`Certificate Issued: ${issueDateStr}`, 64, bottomY + 33);
    doc
      .font('Courier')
      .fontSize(8.5)
      .fillColor('#334155')
      .text(`Certificate ID: ${certificate.certificateNumber}`, 64, bottomY + 52);
    doc.text(`Digital Signature: ${certificate.signatureHash}`, 64, bottomY + 66);

    // Center: Authorized signatory line
    doc
      .moveTo(pageW / 2 - 75, bottomY + 42)
      .lineTo(pageW / 2 + 75, bottomY + 42)
      .lineWidth(0.75)
      .stroke('#94A3B8');
    doc
      .font('Helvetica-Oblique')
      .fontSize(13)
      .fillColor('#1E293B')
      .text('Office of Psychometrics', pageW / 2 - 85, bottomY + 20, {
        width: 170,
        align: 'center',
      });
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#64748B')
      .text('Authorized Digital Signatory', pageW / 2 - 85, bottomY + 48, {
        width: 170,
        align: 'center',
      });

    // Right column: QR Code + Verify URL
    doc.image(qrBuffer, pageW - 154, bottomY - 12, { width: 84, height: 84 });
    doc
      .font('Helvetica-Bold')
      .fontSize(8)
      .fillColor('#1D4ED8')
      .text('Scan to Verify Authenticity', pageW - 190, bottomY + 76, {
        width: 150,
        align: 'center',
      });
    doc
      .font('Courier')
      .fontSize(7)
      .fillColor('#475569')
      .text(verifyUrl, pageW - 230, bottomY + 89, { width: 190, align: 'center' });

    // Footer legal disclaimer
    doc
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor('#64748B')
      .text(
        'Disclaimer: This digital certificate documents completion of a CogniMetric online cognitive reasoning assessment. It is not a government qualification, university degree, professional license, or clinical psychological diagnosis.',
        56,
        pageH - 54,
        { width: pageW - 112, align: 'center' }
      );

    doc.end();
  });
}

export async function generateFullReportPdfBuffer(
  sessionId: number,
  recipientName: string
): Promise<Buffer> {
  const [raw] = await db.select().from(rawScores).where(eq(rawScores.sessionId, sessionId)).limit(1);
  const [std] = await db
    .select()
    .from(standardizedScores)
    .where(eq(standardizedScores.sessionId, sessionId))
    .limit(1);
  const domains = await db
    .select()
    .from(cognitiveProfiles)
    .where(eq(cognitiveProfiles.sessionId, sessionId));

  if (!raw || !std) {
    throw new Error('Score records unavailable for report generation.');
  }

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      info: {
        Title: `CogniMetric Cognitive Assessment Report - ${recipientName}`,
        Author: ISSUER_LEGAL_NAME,
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.font('Helvetica-Bold').fontSize(11).fillColor('#1D4ED8').text('COGNIMETRIC');
    doc
      .font('Helvetica-Bold')
      .fontSize(22)
      .fillColor('#0F172A')
      .text('Detailed Cognitive Performance Report', 48, 72);
    doc
      .font('Helvetica')
      .fontSize(10.5)
      .fillColor('#475569')
      .text(`Prepared for: ${recipientName}`, 48, 102);
    doc.text(
      `Generated on: ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`,
      48,
      118
    );

    doc.moveTo(48, 140).lineTo(547, 140).lineWidth(0.75).stroke('#E2E8F0');

    // Summary KPI Box
    doc.roundedRect(48, 156, 499, 102, 8).fill('#F8FAFC').stroke('#E2E8F0');
    doc
      .font('Helvetica-Bold')
      .fontSize(32)
      .fillColor('#1D4ED8')
      .text(String(std.estimatedIndexScore), 68, 174);
    doc
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor('#0F172A')
      .text(std.scoreLabel, 148, 176, { width: 380 });
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#475569')
      .text(
        `Band: ${std.interpretationBand} · Estimated Percentile: ${std.percentile}th · Accuracy: ${raw.correctCount}/${raw.totalQuestions} (${raw.accuracyPct}%)`,
        148,
        196,
        { width: 380 }
      );
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#64748B')
      .text(`Reference: ${std.referencePopulation}`, 148, 218, { width: 380 });

    // Methodology
    doc
      .font('Helvetica-Bold')
      .fontSize(13)
      .fillColor('#0F172A')
      .text('Scoring Methodology & Scientific Transparency', 48, 280);
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#334155')
      .text(std.methodologySummary, 48, 300, { width: 499, lineGap: 3 });

    // Cognitive Domain Breakdown
    let y = 368;
    doc
      .font('Helvetica-Bold')
      .fontSize(13)
      .fillColor('#0F172A')
      .text('Six-Domain Cognitive Profile', 48, y);
    y += 24;

    for (const d of domains) {
      if (y > 700) {
        doc.addPage();
        y = 56;
      }
      const label = DOMAIN_LABELS[d.domain as CognitiveDomain] || d.domain;
      doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#0F172A').text(label, 48, y);
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor('#1D4ED8')
        .text(
          `Index ${d.domainIndex} · ${d.correctCount}/${d.totalCount} correct (${d.domainScorePct}%) · ${d.strengthLevel}`,
          220,
          y,
          { width: 327, align: 'right' }
        );
      y += 16;
      // Progress bar
      doc.roundedRect(48, y, 499, 6, 3).fill('#E2E8F0');
      const fillW = Math.max(8, Math.round((499 * Math.min(100, d.domainScorePct)) / 100));
      doc.roundedRect(48, y, fillW, 6, 3).fill('#1D4ED8');
      y += 12;
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#475569')
        .text(d.summaryText, 48, y, { width: 499, lineGap: 2 });
      y += 38;
    }

    // Disclaimer
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#64748B')
      .text(
        'Important Assessment Notice: CogniMetric reports provide structured insight into timed reasoning performance across six cognitive dimensions. Online self-administered assessments do not constitute a clinical psychological diagnosis or substitute for a proctored evaluation administered by a licensed psychologist.',
        48,
        752,
        { width: 499 }
      );

    doc.end();
  });
}
