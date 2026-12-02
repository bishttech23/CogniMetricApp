import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useParams } from 'wouter';
import { AlertTriangle, CheckCircle2, Search, ShieldCheck, XCircle } from 'lucide-react';

interface VerifyResult {
  status: 'valid' | 'revoked' | 'invalid';
  certificateNumber: string;
  recipientDisplay?: string;
  privacyMode?: string;
  reportedScore?: number;
  scoreLabel?: string;
  percentile?: number | null;
  referencePopulation?: string;
  assessmentDate?: string;
  issuedAt?: string;
  issuerLegalName?: string;
  signatureHash?: string;
  revokedAt?: string | null;
  revokedReason?: string | null;
  verifiedAt: string;
  message?: string;
  disclaimer?: string;
}

export function VerifyPage() {
  const params = useParams<{ certId?: string }>();
  const [, navigate] = useLocation();
  const [inputId, setInputId] = useState(params.certId || '');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const performLookup = useCallback(async (certId: string) => {
    const cleaned = certId.trim().toUpperCase();
    if (!cleaned) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/verify/${encodeURIComponent(cleaned)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Verification failed.');
      setResult(data as VerifyResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach verification registry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (params.certId) {
      setInputId(params.certId);
      performLookup(params.certId);
    }
  }, [params.certId, performLookup]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inputId.trim().toUpperCase();
    if (!cleaned) return;
    navigate(`/verify/${encodeURIComponent(cleaned)}`);
    performLookup(cleaned);
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 lg:py-16">
      <div className="text-center">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700">
          <ShieldCheck className="w-4 h-4" />
          <span>Public Certificate Verification Registry</span>
        </div>
        <h1 className="mt-2 font-display font-bold text-3xl sm:text-4xl text-slate-900 tracking-tight">
          Verify a CogniMetric Certificate
        </h1>
        <p className="mt-3 text-sm sm:text-base text-slate-600 max-w-xl mx-auto">
          Enter the unique certificate ID printed on the digital PDF or scan its QR code to confirm
          authenticity and validity status.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="mt-8 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={inputId}
            onChange={(e) => setInputId(e.target.value)}
            placeholder="Enter Certificate ID (e.g. CM-2026-A1B2C3D4)"
            className="w-full pl-10 pr-4 py-3 text-sm font-mono border border-slate-300 rounded-lg focus:border-blue-600 focus:outline-none uppercase"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="px-6 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          {loading ? 'Verifying...' : 'Verify Record'}
        </button>
      </form>

      {error && (
        <div className="mt-6 p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {result && (
        <div className="mt-8 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm">
          {/* Status Banner — paired icon + explicit label (never color alone) */}
          <div
            className={`p-4 rounded-xl border flex items-start gap-3 ${
              result.status === 'valid'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : result.status === 'revoked'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {result.status === 'valid' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
            ) : result.status === 'revoked' ? (
              <AlertTriangle className="w-5 h-5 text-amber-700 mt-0.5 shrink-0" />
            ) : (
              <XCircle className="w-5 h-5 text-red-700 mt-0.5 shrink-0" />
            )}
            <div>
              <div className="font-display font-bold text-base">
                {result.status === 'valid'
                  ? 'Status: Valid Certificate'
                  : result.status === 'revoked'
                    ? 'Status: Revoked Certificate'
                    : 'Status: Invalid / Record Not Found'}
              </div>
              <p className="mt-0.5 text-xs opacity-90">
                {result.status === 'valid'
                  ? 'This certificate ID matches an authentic, active record issued by CogniMetric Assessment Services Ltd.'
                  : result.status === 'revoked'
                    ? `This certificate was revoked on ${result.revokedAt ? new Date(result.revokedAt).toLocaleDateString() : 'record'}. Reason: ${result.revokedReason || 'Administrative revocation'}.`
                    : result.message}
              </p>
            </div>
          </div>

          {result.status !== 'invalid' && (
            <dl className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5 text-sm">
              <div className="pb-4 border-b border-slate-100">
                <dt className="text-xs text-slate-500">Certificate ID</dt>
                <dd className="mt-1 font-mono font-semibold text-slate-900">
                  {result.certificateNumber}
                </dd>
              </div>
              <div className="pb-4 border-b border-slate-100">
                <dt className="text-xs text-slate-500">Recipient</dt>
                <dd className="mt-1 font-semibold text-slate-900">{result.recipientDisplay}</dd>
              </div>
              <div className="pb-4 border-b border-slate-100">
                <dt className="text-xs text-slate-500">Reported Assessment Result</dt>
                <dd className="mt-1 font-mono font-bold text-blue-700 text-lg tabular-nums">
                  {result.reportedScore}{' '}
                  <span className="font-sans text-xs font-normal text-slate-600">
                    ({result.scoreLabel})
                  </span>
                </dd>
              </div>
              <div className="pb-4 border-b border-slate-100">
                <dt className="text-xs text-slate-500">Assessment Date</dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {result.assessmentDate
                    ? new Date(result.assessmentDate).toLocaleDateString('en-US', {
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric',
                      })
                    : '—'}
                </dd>
              </div>
              <div className="pb-4 border-b border-slate-100">
                <dt className="text-xs text-slate-500">Issuing Organization</dt>
                <dd className="mt-1 font-medium text-slate-900">{result.issuerLegalName}</dd>
              </div>
              <div className="pb-4 border-b border-slate-100">
                <dt className="text-xs text-slate-500">Digital Integrity Signature</dt>
                <dd className="mt-1 font-mono text-xs text-slate-700">{result.signatureHash}</dd>
              </div>
            </dl>
          )}

          <div className="mt-6 pt-4 border-t border-slate-100 flex flex-col sm:flex-row justify-between gap-3 text-xs text-slate-500">
            <span>Verified on {new Date(result.verifiedAt).toUTCString()}</span>
            <span>Privacy-preserving public lookup</span>
          </div>

          {result.disclaimer && (
            <p className="mt-4 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
              {result.disclaimer}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
