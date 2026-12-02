import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'wouter';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Lock,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../lib/authContext';
import { BellCurveChart } from '../components/BellCurveChart';
import { CertificateCard } from '../components/CertificateCard';

interface ResultsPayload {
  session: {
    id: number;
    sessionToken: string;
    completedAt: string;
    timeSpentSeconds: number;
    isUnlocked: boolean;
    unlockedVia: string | null;
    ownedByUser: boolean;
  };
  assessment: {
    title: string;
    slug: string;
    versionCode: string;
  };
  rawScore: {
    totalQuestions: number;
    answeredCount: number;
    correctCount: number | null;
    incorrectCount: number | null;
    unansweredCount: number;
    weightedRawScore: number | null;
    maxWeightedScore: number | null;
    accuracyPct: number | null;
  };
  standardizedScore: {
    scoreLabel: string;
    estimatedIndexScore: number;
    scaleMean: number;
    scaleSd: number;
    percentile: number;
    referencePopulation: string;
    interpretationBand: string;
    isClinicallyValidated: boolean;
    methodologySummary: string;
  } | null;
  cognitiveProfiles: Array<{
    domain: string;
    correctCount: number | null;
    totalCount: number;
    domainScorePct: number | null;
    domainIndex: number | null;
    strengthLevel: string | null;
    summaryText: string;
  }>;
  itemBreakdown: Array<{
    orderIndex: number;
    category: string;
    difficulty: number;
    promptText: string;
    isCorrect: boolean;
    selectedKey: string | null;
    correctKey: string;
    explanation: string;
  }>;
  certificate: {
    certificateNumber: string;
    recipientName: string;
    reportedScore: number;
    scoreLabel: string;
    percentile: number | null;
    assessmentDate: string;
    issuerLegalName: string;
    signatureHash: string;
    status: string;
  } | null;
}

const DOMAIN_TITLES: Record<string, string> = {
  pattern: 'Pattern Recognition',
  logical: 'Logical Reasoning',
  numerical: 'Numerical Reasoning',
  spatial: 'Spatial Reasoning',
  verbal: 'Verbal Reasoning',
  memory: 'Working Memory',
};

export function ResultsPage() {
  const params = useParams<{ sessionToken: string }>();
  const { user, apiFetch, getToken } = useAuth();
  const [, navigate] = useLocation();

  const [data, setData] = useState<ResultsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [adminUnlocking, setAdminUnlocking] = useState(false);

  // Genuine participant review state
  const [revName, setRevName] = useState('');
  const [revRole, setRevRole] = useState('');
  const [revRating, setRevRating] = useState(5);
  const [revComment, setRevComment] = useState('');
  const [revStatus, setRevStatus] = useState<string | null>(null);

  const loadResults = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const payload = await apiFetch<ResultsPayload>(
        `/api/results/${encodeURIComponent(params.sessionToken)}`
      );
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load assessment results.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, params.sessionToken]);

  useEffect(() => {
    loadResults();
  }, [loadResults]);

  // Automatically claim guest session when user signs in
  useEffect(() => {
    if (user && data && !data.session.ownedByUser) {
      apiFetch(`/api/assessments/session/${encodeURIComponent(data.session.sessionToken)}/claim`, {
        method: 'POST',
      })
        .then(() => loadResults())
        .catch(() => {});
    }
  }, [user, data, apiFetch, loadResults]);

  const downloadProtectedFile = async (url: string, filename: string, key: string) => {
    setDownloading(key);
    try {
      const token = await getToken();
      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || 'Download failed.');
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download PDF.');
    } finally {
      setDownloading(null);
    }
  };

  const handleCopyVerifyUrl = () => {
    if (!data?.certificate) return;
    const url = `${window.location.origin}/verify/${data.certificate.certificateNumber}`;
    navigator.clipboard?.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleAdminCompUnlock = async () => {
    if (!data) return;
    setAdminUnlocking(true);
    try {
      await apiFetch(
        `/api/admin/sessions/${encodeURIComponent(data.session.sessionToken)}/grant-access`,
        { method: 'POST' }
      );
      await loadResults();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin unlock failed.');
    } finally {
      setAdminUnlocking(false);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setRevStatus(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          displayName: revName || user?.fullName || '',
          roleOrLocation: revRole,
          rating: revRating,
          comment: revComment,
          sessionId: data.session.id,
        }),
      });
      setRevStatus(res.message);
      setRevComment('');
    } catch (err) {
      setRevStatus(err instanceof Error ? err.message : 'Unable to submit review.');
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-16">
        <div className="h-44 rounded-2xl bg-slate-100 animate-pulse" />
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="h-64 rounded-2xl bg-slate-100 animate-pulse" />
          <div className="h-64 rounded-2xl bg-slate-100 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <h1 className="font-display font-bold text-2xl text-slate-900">Results Unavailable</h1>
        <p className="mt-2 text-sm text-slate-600">{error || 'Session not found.'}</p>
        <Link
          href="/test"
          className="mt-6 inline-flex px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg"
        >
          Start an Assessment
        </Link>
      </div>
    );
  }

  const { standardizedScore: std, rawScore: raw, session, cognitiveProfiles, certificate } = data;
  const completedDateStr = new Date(session.completedAt).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const elapsedMins = Math.floor((session.timeSpentSeconds || 0) / 60);
  const elapsedSecs = (session.timeSpentSeconds || 0) % 60;
  const durationLabel = `${elapsedMins}m ${String(elapsedSecs).padStart(2, '0')}s`;
  const isFullyUnlocked = Boolean(session.isUnlocked && std);

  const chartDomains = cognitiveProfiles.map((d) => ({
    domain: DOMAIN_TITLES[d.domain] || d.domain,
    scorePct: d.domainScorePct ?? 0,
    index: d.domainIndex ?? 0,
  }));

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-14 space-y-10">
      {/* Main Score Hero Panel */}
      {isFullyUnlocked && std ? (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-slate-100 text-xs text-slate-500">
            <span>
              {data.assessment.title} · Version {data.assessment.versionCode}
            </span>
            <span>Completed {completedDateStr}</span>
          </div>

          <div className="mt-7 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5">
              <div className="text-xs font-semibold text-blue-700">{std.scoreLabel}</div>
              <div className="mt-2 font-mono text-6xl font-bold text-slate-900 tabular-nums">
                {std.estimatedIndexScore}
              </div>
              <div className="mt-2 text-lg font-display font-bold text-slate-900">
                {std.interpretationBand}
              </div>
              <div className="mt-3 text-sm text-slate-600 tabular-nums">
                Estimated {std.percentile}th Percentile · {raw.correctCount} of {raw.totalQuestions}{' '}
                correct ({raw.accuracyPct}%)
              </div>

              <div className="mt-5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                <strong className="text-slate-800">Reference Population:</strong>{' '}
                {std.referencePopulation}. {std.methodologySummary}
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="text-xs font-medium text-slate-500 mb-2">
                Distribution Position (Scale Mean {std.scaleMean}, SD {std.scaleSd})
              </div>
              <BellCurveChart
                score={std.estimatedIndexScore}
                mean={std.scaleMean}
                sd={std.scaleSd}
                height={230}
              />
              <div className="mt-4 grid grid-cols-3 gap-4 pt-4 border-t border-slate-100 text-center">
                <div>
                  <div className="font-mono text-xl font-bold text-emerald-700 tabular-nums">
                    {raw.correctCount}
                  </div>
                  <div className="text-xs text-slate-500">Correct</div>
                </div>
                <div>
                  <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {raw.incorrectCount}
                  </div>
                  <div className="text-xs text-slate-500">Incorrect</div>
                </div>
                <div>
                  <div className="font-mono text-xl font-bold text-slate-500 tabular-nums">
                    {raw.unansweredCount}
                  </div>
                  <div className="text-xs text-slate-500">Unanswered</div>
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-slate-100 text-xs text-slate-500">
            <span>
              {data.assessment.title} · Version {data.assessment.versionCode}
            </span>
            <span>Completed {completedDateStr}</span>
          </div>

          <div className="mt-7 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700">
                <CheckCircle2 className="w-4 h-4" />
                <span>Assessment Scored & Ready to Unlock</span>
              </div>
              <div className="mt-3 flex items-baseline gap-4">
                <div
                  className="font-mono text-6xl font-bold text-slate-900 tracking-wider tabular-nums select-none"
                  aria-label="Score locked until payment"
                >
                  •••
                </div>
                <span className="text-sm font-medium text-slate-500">
                  Exact IQ Score Locked
                </span>
              </div>
              <h1 className="mt-3 font-display font-bold text-2xl sm:text-3xl text-slate-900 tracking-tight">
                Your Cognitive Assessment Has Been Scored
              </h1>
              <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                Our difficulty-weighted scoring engine has calculated your exact Estimated Cognitive
                Index, reference percentile, six-domain profile, and personalized certificate. Unlock
                your results below to view your score and download your verifiable PDF certificate.
              </p>

              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/checkout?plan=certificate_one_time&sessionToken=${encodeURIComponent(session.sessionToken)}`
                    )
                  }
                  className="px-5 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer transition-colors whitespace-nowrap"
                >
                  Unlock Score & Certificate ($19 One-Time)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/checkout?plan=premium_monthly&sessionToken=${encodeURIComponent(session.sessionToken)}`
                    )
                  }
                  className="px-5 py-3 text-sm font-semibold text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer transition-colors whitespace-nowrap"
                >
                  Start Premium Membership ($14.99/mo)
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-6">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-700 shrink-0">
                    <Lock className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      Score, Percentile & Bell Curve Locked
                    </div>
                    <div className="text-xs text-slate-500">
                      Reveals immediately after confirmed payment
                    </div>
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-3 gap-4 pt-5 border-t border-slate-200 text-center">
                  <div>
                    <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                      {raw.answeredCount}/{raw.totalQuestions}
                    </div>
                    <div className="text-xs text-slate-500">Items Submitted</div>
                  </div>
                  <div>
                    <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                      {cognitiveProfiles.length || 6}
                    </div>
                    <div className="text-xs text-slate-500">Domains Scored</div>
                  </div>
                  <div>
                    <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                      {durationLabel}
                    </div>
                    <div className="text-xs text-slate-500">Time Taken</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* LOCKED VS UNLOCKED PREMIUM CONTENT */}
      {!isFullyUnlocked ? (
        <section className="bg-slate-50 border border-slate-200 rounded-2xl p-6 sm:p-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-6">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700">
                <Lock className="w-4 h-4" />
                <span>Everything Included When You Unlock</span>
              </div>
              <h2 className="mt-2 font-display font-bold text-2xl sm:text-3xl text-slate-900">
                Reveal Your Exact IQ Score & Verifiable Certificate
              </h2>
              <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                Choose the one-time Certificate Plan or Premium Membership to immediately unlock your
                complete assessment package:
              </p>
              <ul className="mt-5 space-y-2.5 text-sm text-slate-700">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
                  <span>Exact Estimated Cognitive Index Score, Percentile Rank & Bell-Curve Position</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
                  <span>Personalized Print-Grade PDF IQ Certificate with Unique Registry ID & QR Code</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
                  <span>Full 6-Domain Cognitive Profile with Exact Domain Index Scores & Charts</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
                  <span>Item-by-Item Answer Review with Explanations for All {raw.totalQuestions} Questions</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
                  <span>Downloadable Multi-Page PDF Cognitive Report & Dashboard History</span>
                </li>
              </ul>

              {user?.isAdmin && (
                <div className="mt-6 pt-4 border-t border-slate-200">
                  <button
                    type="button"
                    disabled={adminUnlocking}
                    onClick={handleAdminCompUnlock}
                    className="text-xs font-semibold text-indigo-700 hover:underline cursor-pointer"
                  >
                    {adminUnlocking
                      ? 'Granting Admin Audit Unlock...'
                      : 'Admin Action: Grant Audited Complimentary Access & Issue Certificate'}
                  </button>
                </div>
              )}
            </div>

            <div className="lg:col-span-6">
              <div className="text-xs font-medium text-slate-500 mb-3">
                Preview of Your Personalized Certificate (Score Masked Until Payment)
              </div>
              <CertificateCard
                recipientName={user?.fullName || 'Your Full Name'}
                reportedScore="•••"
                scoreLabel="Exact Cognitive Index Unlocks After Payment"
                percentile={null}
                assessmentDate={completedDateStr}
                certificateNumber="CM-2026-PENDING"
                isSample
                compact
              />
            </div>
          </div>
        </section>
      ) : (
        <>
          {/* UNLOCKED: CERTIFICATE & DOWNLOADS */}
          {certificate && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display font-bold text-2xl text-slate-900">
                    Your Verifiable Digital Certificate
                  </h2>
                  <p className="text-sm text-slate-600">
                    Certificate ID:{' '}
                    <span className="font-mono font-semibold text-slate-900">
                      {certificate.certificateNumber}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={downloading === 'cert'}
                    onClick={() =>
                      downloadProtectedFile(
                        `/api/certificates/${encodeURIComponent(certificate.certificateNumber)}/pdf`,
                        `CogniMetric-Certificate-${certificate.certificateNumber}.pdf`,
                        'cert'
                      )
                    }
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-4 h-4" />
                    <span>{downloading === 'cert' ? 'Generating PDF...' : 'Download Certificate PDF'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={downloading === 'report'}
                    onClick={() =>
                      downloadProtectedFile(
                        `/api/reports/${encodeURIComponent(session.sessionToken)}/pdf`,
                        `CogniMetric-Cognitive-Report-${session.id}.pdf`,
                        'report'
                      )
                    }
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-4 h-4" />
                    <span>{downloading === 'report' ? 'Generating...' : 'Download Full Report PDF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyVerifyUrl}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                    <span>{copiedLink ? 'Verification Link Copied' : 'Share Verify URL'}</span>
                  </button>
                  <Link
                    href={`/verify/${certificate.certificateNumber}`}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:underline"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Public Verify Page</span>
                  </Link>
                </div>
              </div>

              <CertificateCard
                recipientName={certificate.recipientName}
                reportedScore={certificate.reportedScore}
                scoreLabel={certificate.scoreLabel}
                percentile={certificate.percentile}
                assessmentDate={completedDateStr}
                certificateNumber={certificate.certificateNumber}
                issuerLegalName={certificate.issuerLegalName}
                signatureHash={certificate.signatureHash}
              />
            </section>
          )}

          {/* UNLOCKED: SIX-DOMAIN COGNITIVE PROFILE */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
            <h2 className="font-display font-bold text-2xl text-slate-900">
              Six-Domain Cognitive Profile
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Detailed performance breakdown across every assessed reasoning category.
            </p>

            <div className="mt-6 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartDomains} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="domain"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                    axisLine={false}
                    tickLine={false}
                    unit="%"
                  />
                  <Tooltip
                    formatter={(val: unknown) => [`${val}%`, 'Weighted Accuracy']}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="scorePct" fill="#1D4ED8" radius={[6, 6, 0, 0]} maxBarSize={48} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
              {cognitiveProfiles.map((d) => (
                <div key={d.domain} className="pt-4 border-t border-slate-200">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display font-bold text-base text-slate-900">
                      {DOMAIN_TITLES[d.domain] || d.domain}
                    </h3>
                    <span className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                      Index {d.domainIndex} · {d.strengthLevel}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500 tabular-nums">
                    {d.correctCount}/{d.totalCount} correct · {d.domainScorePct}% weighted mastery
                  </div>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">{d.summaryText}</p>
                </div>
              ))}
            </div>
          </section>

          {/* UNLOCKED: ITEM-BY-ITEM REVIEW */}
          {data.itemBreakdown.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
              <h2 className="font-display font-bold text-2xl text-slate-900">
                Item-by-Item Answer Review
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Review each item, your selected choice, the verified answer, and its reasoning
                explanation.
              </p>

              <div className="mt-6 divide-y divide-slate-200">
                {data.itemBreakdown.map((item) => (
                  <div key={item.orderIndex} className="py-4 flex items-start gap-4">
                    <div className="mt-0.5 shrink-0">
                      {item.isCorrect ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600" aria-label="Correct" />
                      ) : (
                        <XCircle className="w-5 h-5 text-red-600" aria-label="Incorrect" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-slate-800">
                          Q{item.orderIndex}
                        </span>
                        <span>·</span>
                        <span>{DOMAIN_TITLES[item.category] || item.category}</span>
                        <span>·</span>
                        <span>Difficulty {item.difficulty}/5</span>
                        <span>·</span>
                        <span className="font-mono">
                          Your answer: {item.selectedKey || 'None'} / Correct: {item.correctKey}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-medium text-slate-900">{item.promptText}</p>
                      <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                        {item.explanation}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* GENUINE PARTICIPANT REVIEW SUBMISSION (LOGGED-IN USERS) */}
      {user && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
          <h3 className="font-display font-bold text-lg text-slate-900">
            Share Verified Participant Feedback
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            Because you completed this assessment, you can submit an authentic review for
            publication after moderation.
          </p>
          <form onSubmit={handleReviewSubmit} className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <input
              type="text"
              required
              value={revName || user.fullName}
              onChange={(e) => setRevName(e.target.value)}
              placeholder="Display Name"
              className="px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              required
              value={revRole}
              onChange={(e) => setRevRole(e.target.value)}
              placeholder="Role or City (e.g. Analyst, Berlin)"
              className="px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
            />
            <select
              value={revRating}
              onChange={(e) => setRevRating(Number(e.target.value))}
              className="px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value={5}>5 / 5 — Excellent</option>
              <option value={4}>4 / 5 — Very Good</option>
              <option value={3}>3 / 5 — Good</option>
              <option value={2}>2 / 5 — Fair</option>
              <option value={1}>1 / 5 — Needs Improvement</option>
            </select>
            <textarea
              required
              minLength={15}
              rows={3}
              value={revComment}
              onChange={(e) => setRevComment(e.target.value)}
              placeholder="Share your honest experience with the assessment and scoring..."
              className="sm:col-span-3 px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
            />
            <div className="sm:col-span-3 flex items-center justify-between gap-4">
              {revStatus ? (
                <p className="text-xs font-medium text-blue-700">{revStatus}</p>
              ) : (
                <span />
              )}
              <button
                type="submit"
                className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Submit Verified Feedback
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
