import React from 'react';

interface CertificateCardProps {
  recipientName: string;
  reportedScore: number | string;
  scoreLabel: string;
  percentile?: number | null;
  assessmentDate: string;
  certificateNumber: string;
  issuerLegalName?: string;
  signatureHash?: string;
  isSample?: boolean;
  compact?: boolean;
}

export function CertificateCard({
  recipientName,
  reportedScore,
  scoreLabel,
  percentile,
  assessmentDate,
  certificateNumber,
  issuerLegalName = 'CogniMetric Assessment Services Ltd.',
  signatureHash = 'A8F4D91E20B7C314',
  isSample = false,
  compact = false,
}: CertificateCardProps) {
  return (
    <div
      className={`relative bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden ${
        compact ? 'p-5' : 'p-7 sm:p-10'
      }`}
    >
      {/* Inner hairline certificate frame */}
      <div className="border border-blue-700/25 rounded-lg p-5 sm:p-8 bg-white">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
                <rect width="32" height="32" rx="7" fill="#1D4ED8" />
                <path
                  d="M9 16a7 7 0 0 1 12.1-4.8M23 16a7 7 0 0 1-12.1 4.8"
                  stroke="#FFFFFF"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  fill="none"
                />
                <circle cx="16" cy="16" r="2.5" fill="#FFFFFF" />
              </svg>
              <span className="font-display font-bold tracking-tight text-slate-900 text-sm">
                CogniMetric
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">International Cognitive Assessment Registry</p>
          </div>
          <div className="text-right font-mono text-[11px] text-slate-500 tabular-nums">
            <div>{certificateNumber}</div>
            {isSample && <div className="text-blue-700 font-medium mt-0.5">Illustrative Preview</div>}
          </div>
        </div>

        {/* Center credential content */}
        <div className="py-6 text-center">
          <h3
            className={`font-display font-bold tracking-tight text-slate-900 ${
              compact ? 'text-xl' : 'text-2xl sm:text-3xl'
            }`}
          >
            Certificate of IQ Assessment
          </h3>
          <p className="mt-2 text-xs text-slate-500">This certifies that</p>
          <p
            className={`mt-1.5 font-display font-bold text-slate-900 ${
              compact ? 'text-lg' : 'text-2xl'
            }`}
          >
            {recipientName}
          </p>
          <p className="mt-2 text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
            has completed the structured multi-domain cognitive reasoning assessment administered
            online by {issuerLegalName}.
          </p>

          <div className="mt-5 inline-flex flex-col items-center px-6 py-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="font-mono text-3xl sm:text-4xl font-bold text-blue-700 tabular-nums">
              {reportedScore}
            </span>
            <span className="mt-1 text-xs font-medium text-slate-800">{scoreLabel}</span>
            {percentile !== undefined && percentile !== null && (
              <span className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                Estimated {percentile}th Percentile (100 mean · 15 SD calibration)
              </span>
            )}
          </div>
        </div>

        {/* Bottom signature & QR verification */}
        <div className="pt-5 border-t border-slate-100 flex flex-col sm:flex-row items-start sm:items-end justify-between gap-4">
          <div className="text-xs text-slate-600 space-y-1">
            <div className="font-medium text-slate-900">{issuerLegalName}</div>
            <div>Assessment Date: {assessmentDate}</div>
            <div className="font-mono text-[11px] text-slate-500">
              Signature: {signatureHash.slice(0, 16)}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right text-[11px] text-slate-500">
              <div className="font-medium text-slate-800">QR Verification</div>
              <div className="font-mono">/verify/{certificateNumber}</div>
            </div>
            {isSample ? (
              <svg
                width="54"
                height="54"
                viewBox="0 0 25 25"
                className="border border-slate-200 rounded p-1 bg-white shrink-0"
                aria-label="Sample verification QR code"
              >
                <rect x="1" y="1" width="7" height="7" fill="#0F172A" />
                <rect x="2.5" y="2.5" width="4" height="4" fill="#FFFFFF" />
                <rect x="3.5" y="3.5" width="2" height="2" fill="#0F172A" />
                <rect x="17" y="1" width="7" height="7" fill="#0F172A" />
                <rect x="18.5" y="2.5" width="4" height="4" fill="#FFFFFF" />
                <rect x="19.5" y="3.5" width="2" height="2" fill="#0F172A" />
                <rect x="1" y="17" width="7" height="7" fill="#0F172A" />
                <rect x="2.5" y="18.5" width="4" height="4" fill="#FFFFFF" />
                <rect x="3.5" y="19.5" width="2" height="2" fill="#0F172A" />
                <rect x="10" y="3" width="2" height="2" fill="#0F172A" />
                <rect x="13" y="6" width="2" height="4" fill="#0F172A" />
                <rect x="10" y="10" width="5" height="5" fill="#1D4ED8" />
                <rect x="17" y="11" width="3" height="3" fill="#0F172A" />
                <rect x="11" y="18" width="4" height="2" fill="#0F172A" />
                <rect x="18" y="18" width="5" height="5" fill="#0F172A" />
                <rect x="19.5" y="19.5" width="2" height="2" fill="#FFFFFF" />
              </svg>
            ) : (
              <img
                src={`/api/certificates/${encodeURIComponent(certificateNumber)}/qr`}
                alt={`QR verification code for ${certificateNumber}`}
                referrerPolicy="no-referrer"
                className="w-14 h-14 border border-slate-200 rounded bg-white shrink-0"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
