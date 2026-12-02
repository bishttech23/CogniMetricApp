import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import {
  Award,
  Brain,
  CreditCard,
  Download,
  FileText,
  LogOut,
  Settings,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../lib/authContext';

interface DashboardData {
  isPremium: boolean;
  profile: {
    fullName: string;
    birthYear: number | null;
    country: string | null;
    preferredCurrency: 'USD' | 'EUR' | 'GBP' | 'INR';
    privacyCertificateDisplay: 'full' | 'initials' | 'anonymous';
    marketingConsent: boolean;
    analyticsConsent: boolean;
  } | null;
  sessions: Array<{
    id: number;
    sessionToken: string;
    status: string;
    startedAt: string;
    completedAt: string | null;
    isUnlocked: boolean;
    rawScore: {
      correctCount: number | null;
      totalQuestions: number;
      answeredCount?: number;
      accuracyPct: number | null;
    } | null;
    standardizedScore: {
      estimatedIndexScore: number;
      scoreLabel: string;
      percentile: number;
      interpretationBand: string;
    } | null;
  }>;
  certificates: Array<{
    id: number;
    certificateNumber: string;
    recipientName: string;
    reportedScore: number;
    scoreLabel: string;
    assessmentDate: string;
    issuedAt: string;
    status: string;
  }>;
  subscriptions: Array<{
    id: number;
    planName: string;
    planCode: string;
    billingInterval: string;
    status: string;
    currency: string;
    amountCents: number;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  }>;
  payments: Array<{
    id: number;
    provider: string;
    amountCents: number;
    currency: string;
    status: string;
    createdAt: string;
  }>;
  invoices: Array<{
    id: number;
    invoiceNumber: string;
    amountCents: number;
    currency: string;
    status: string;
    issuedAt: string;
  }>;
  brainTraining: Array<{
    id: number;
    exerciseType: string;
    score: number;
    accuracyPct: number;
    completedAt: string;
  }>;
}

type DashTab = 'overview' | 'certificates' | 'billing' | 'settings';

export function DashboardPage() {
  const { user, loading: authLoading, apiFetch, getToken, logout, refreshSession } = useAuth();
  const [, navigate] = useLocation();
  const [tab, setTab] = useState<DashTab>('overview');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Settings state
  const [fullName, setFullName] = useState('');
  const [birthYear, setBirthYear] = useState('');
  const [country, setCountry] = useState('US');
  const [currency, setCurrency] = useState<'USD' | 'EUR' | 'GBP' | 'INR'>('USD');
  const [privacyMode, setPrivacyMode] = useState<'full' | 'initials' | 'anonymous'>('full');
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [analyticsConsent, setAnalyticsConsent] = useState(true);
  const [deleteConfirm, setDeleteConfirm] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<DashboardData>('/api/dashboard');
      setData(res);
      if (res.profile) {
        setFullName(res.profile.fullName || '');
        setBirthYear(res.profile.birthYear ? String(res.profile.birthYear) : '');
        setCountry(res.profile.country || 'US');
        setCurrency(res.profile.preferredCurrency || 'USD');
        setPrivacyMode(res.profile.privacyCertificateDisplay || 'full');
        setMarketingConsent(Boolean(res.profile.marketingConsent));
        setAnalyticsConsent(Boolean(res.profile.analyticsConsent));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate('/login?next=/dashboard');
      return;
    }
    if (user) {
      loadDashboard();
    }
  }, [authLoading, user, navigate, loadDashboard]);

  const downloadPdf = async (url: string, filename: string) => {
    try {
      const token = await getToken();
      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Download failed.');
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch {
      setError('Could not download file.');
    }
  };

  const handleCancelSub = async (subId: number) => {
    setMessage(null);
    setError(null);
    try {
      await apiFetch(`/api/subscriptions/${subId}/cancel`, { method: 'POST' });
      setMessage('Subscription canceled. You will not be billed again, and purchased certificates remain accessible.');
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancellation failed.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      await apiFetch('/api/account/profile', {
        method: 'PUT',
        body: JSON.stringify({
          fullName,
          birthYear: birthYear ? Number(birthYear) : null,
          country,
          preferredCurrency: currency,
          privacyCertificateDisplay: privacyMode,
          marketingConsent,
          analyticsConsent,
        }),
      });
      setMessage('Account and privacy settings saved.');
      await refreshSession();
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save settings.');
    }
  };

  const handleExportData = () => {
    downloadPdf('/api/account/export', 'cognimetric-personal-data-export.json');
  };

  const handleDeleteAccount = async () => {
    try {
      await apiFetch('/api/account', { method: 'DELETE' });
      await logout();
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete account.');
    }
  };

  if (authLoading || loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-12">
        <div className="h-12 w-64 bg-slate-100 rounded-lg animate-pulse" />
        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="h-32 bg-slate-100 rounded-xl animate-pulse" />
          <div className="h-32 bg-slate-100 rounded-xl animate-pulse" />
          <div className="h-32 bg-slate-100 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (!user || !data) return null;

  const completedSessions = data.sessions.filter((s) => s.status === 'completed');
  const unlockedCompletedSessions = completedSessions.filter((s) => s.isUnlocked && s.standardizedScore);
  const latestScore = unlockedCompletedSessions[0]?.standardizedScore || null;
  const trendData = [...unlockedCompletedSessions]
    .reverse()
    .map((s, idx) => ({
      attempt: `#${idx + 1}`,
      date: s.completedAt ? new Date(s.completedAt).toLocaleDateString() : '',
      score: s.standardizedScore!.estimatedIndexScore,
    }));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-slate-900 tracking-tight">
            Welcome back, {data.profile?.fullName || user.fullName}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {user.email} · {data.isPremium ? 'Premium Member' : 'Standard Account'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/brain-training"
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-slate-800 border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
          >
            <Brain className="w-4 h-4 text-blue-700" />
            <span>Brain Training</span>
          </Link>
          <Link
            href="/test"
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
          >
            <span>New Assessment</span>
          </Link>
          <button
            type="button"
            onClick={() => logout().then(() => navigate('/'))}
            aria-label="Sign out"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Segmented Navigation Tabs */}
      <div className="mt-6 flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {(
          [
            { key: 'overview', label: 'Overview', icon: FileText },
            { key: 'certificates', label: `Certificates (${data.certificates.length})`, icon: Award },
            { key: 'billing', label: 'Subscription & Billing', icon: CreditCard },
            { key: 'settings', label: 'Account & Privacy', icon: Settings },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setTab(item.key);
                setMessage(null);
                setError(null);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                tab === item.key
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {message && (
        <div className="mt-6 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {message}
        </div>
      )}
      {error && (
        <div className="mt-6 p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div className="mt-8 space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <div className="text-xs text-slate-500">Latest Cognitive Index</div>
              <div className="mt-2 font-mono text-4xl font-bold text-blue-700 tabular-nums">
                {latestScore ? latestScore.estimatedIndexScore : completedSessions.length > 0 ? 'Locked' : '—'}
              </div>
              <div className="mt-1 text-xs text-slate-600">
                {latestScore
                  ? latestScore.interpretationBand
                  : completedSessions.length > 0
                    ? 'Unlock a completed assessment below to view your score'
                    : 'No completed assessments yet'}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <div className="text-xs text-slate-500">Completed Assessments</div>
              <div className="mt-2 font-mono text-4xl font-bold text-slate-900 tabular-nums">
                {completedSessions.length}
              </div>
              <div className="mt-1 text-xs text-slate-600">
                {data.certificates.length} issued digital certificate(s)
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <div className="text-xs text-slate-500">Brain Training Sessions</div>
              <div className="mt-2 font-mono text-4xl font-bold text-slate-900 tabular-nums">
                {data.brainTraining.length}
              </div>
              <div className="mt-1 text-xs text-slate-600">
                {data.isPremium ? 'Premium suite active' : 'Upgrade to unlock daily drills'}
              </div>
            </div>
          </div>

          {trendData.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="font-display font-bold text-lg text-slate-900">
                Historical Score Progress
              </h2>
              <div className="mt-4 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trendData} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis
                      domain={[65, 145]}
                      tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                    />
                    <Tooltip />
                    <Line
                      type="monotone"
                      dataKey="score"
                      stroke="#1D4ED8"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: '#1D4ED8' }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display font-bold text-base text-slate-900">
                Assessment History
              </h2>
              <Link href="/test" className="text-xs font-semibold text-blue-700 hover:underline">
                Take Another Assessment
              </Link>
            </div>
            {data.sessions.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm text-slate-600">You have not started any assessments yet.</p>
                <Link
                  href="/test"
                  className="mt-4 inline-flex px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg"
                >
                  Start Your First IQ Assessment
                </Link>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                    <tr>
                      <th className="px-6 py-3 font-semibold">Date</th>
                      <th className="px-6 py-3 font-semibold">Status</th>
                      <th className="px-6 py-3 font-semibold text-right">Score</th>
                      <th className="px-6 py-3 font-semibold text-right">Accuracy</th>
                      <th className="px-6 py-3 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.sessions.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="px-6 py-3.5 text-slate-700 tabular-nums">
                          {new Date(s.completedAt || s.startedAt).toLocaleDateString()}
                        </td>
                        <td className="px-6 py-3.5 text-slate-700 capitalize">
                          {s.status.replace('_', ' ')}{' '}
                          {s.status === 'completed'
                            ? s.isUnlocked
                              ? '· Unlocked'
                              : '· Score Locked'
                            : ''}
                        </td>
                        <td className="px-6 py-3.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {s.isUnlocked && s.standardizedScore
                            ? s.standardizedScore.estimatedIndexScore
                            : s.status === 'completed'
                              ? 'Locked'
                              : '—'}
                        </td>
                        <td className="px-6 py-3.5 text-right font-mono text-slate-600 tabular-nums">
                          {s.isUnlocked && s.rawScore && s.rawScore.correctCount !== null
                            ? `${s.rawScore.correctCount}/${s.rawScore.totalQuestions}`
                            : s.status === 'completed'
                              ? 'Locked'
                              : '—'}
                        </td>
                        <td className="px-6 py-3.5 text-right space-x-3">
                          {s.status === 'completed' ? (
                            <>
                              <Link
                                href={`/results/${s.sessionToken}`}
                                className="text-xs font-semibold text-blue-700 hover:underline"
                              >
                                {s.isUnlocked ? 'View Results' : 'Unlock Score'}
                              </Link>
                              {s.isUnlocked && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    downloadPdf(
                                      `/api/reports/${encodeURIComponent(s.sessionToken)}/pdf`,
                                      `CogniMetric-Report-${s.id}.pdf`
                                    )
                                  }
                                  className="text-xs font-semibold text-slate-700 hover:underline cursor-pointer"
                                >
                                  PDF Report
                                </button>
                              )}
                            </>
                          ) : (
                            <Link
                              href="/test"
                              className="text-xs font-semibold text-blue-700 hover:underline"
                            >
                              Resume
                            </Link>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CERTIFICATE LIBRARY */}
      {tab === 'certificates' && (
        <div className="mt-8">
          {data.certificates.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <h2 className="font-display font-bold text-lg text-slate-900">
                No Digital Certificates Issued Yet
              </h2>
              <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto">
                Complete an assessment and unlock the Certificate Plan or Premium Membership to
                generate your verifiable PDF certificate.
              </p>
              <Link
                href="/test"
                className="mt-5 inline-flex px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg"
              >
                Take Assessment
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {data.certificates.map((cert) => (
                <div key={cert.id} className="bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="font-mono text-xs font-semibold text-blue-700">
                        {cert.certificateNumber}
                      </div>
                      <h3 className="mt-1 font-display font-bold text-lg text-slate-900">
                        {cert.recipientName}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Issued {new Date(cert.issuedAt).toLocaleDateString()} · Status: {cert.status}
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-3xl font-bold text-slate-900 tabular-nums">
                        {cert.reportedScore}
                      </div>
                      <div className="text-[11px] text-slate-500">{cert.scoreLabel}</div>
                    </div>
                  </div>

                  <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-3">
                    {cert.status === 'valid' && (
                      <button
                        type="button"
                        onClick={() =>
                          downloadPdf(
                            `/api/certificates/${encodeURIComponent(cert.certificateNumber)}/pdf`,
                            `CogniMetric-Certificate-${cert.certificateNumber}.pdf`
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download PDF</span>
                      </button>
                    )}
                    <Link
                      href={`/verify/${cert.certificateNumber}`}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-blue-700" />
                      <span>Verify Publicly</span>
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SUBSCRIPTION & BILLING */}
      {tab === 'billing' && (
        <div className="mt-8 space-y-8">
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display font-bold text-lg text-slate-900">
                  Subscription Status
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Manage recurring renewals online anytime. Previously purchased certificates remain
                  accessible after cancellation.
                </p>
              </div>
              <Link
                href="/pricing"
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
              >
                View Plans
              </Link>
            </div>

            {data.subscriptions.length === 0 ? (
              <p className="mt-5 text-sm text-slate-500">No active recurring subscriptions.</p>
            ) : (
              <div className="mt-5 divide-y divide-slate-200 border-t border-slate-200">
                {data.subscriptions.map((sub) => (
                  <div
                    key={sub.id}
                    className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">{sub.planName}</div>
                      <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        Status: <strong className="uppercase">{sub.status}</strong> ·{' '}
                        {(sub.amountCents / 100).toFixed(2)} {sub.currency}/{sub.billingInterval}
                        {sub.currentPeriodEnd &&
                          ` · Current period ends ${new Date(sub.currentPeriodEnd).toLocaleDateString()}`}
                      </div>
                      {sub.cancelAtPeriodEnd && (
                        <div className="text-xs text-amber-700 mt-1">
                          Scheduled to cancel at period end — no further renewals will be billed.
                        </div>
                      )}
                    </div>
                    {(sub.status === 'active' || sub.status === 'trialing') && !sub.cancelAtPeriodEnd && (
                      <button
                        type="button"
                        onClick={() => handleCancelSub(sub.id)}
                        className="px-4 py-2 text-xs font-semibold text-red-700 border border-red-200 hover:bg-red-50 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        Cancel Subscription
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="font-display font-bold text-base text-slate-900">
                Invoices & Payment Receipts
              </h2>
            </div>
            {data.invoices.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No payment receipts yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                    <tr>
                      <th className="px-6 py-3 font-semibold">Invoice #</th>
                      <th className="px-6 py-3 font-semibold">Date</th>
                      <th className="px-6 py-3 font-semibold">Status</th>
                      <th className="px-6 py-3 font-semibold text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="px-6 py-3.5 font-mono text-xs text-slate-900">
                          {inv.invoiceNumber}
                        </td>
                        <td className="px-6 py-3.5 text-slate-600 tabular-nums">
                          {new Date(inv.issuedAt).toLocaleDateString()}
                        </td>
                        <td className="px-6 py-3.5 capitalize text-slate-700">{inv.status}</td>
                        <td className="px-6 py-3.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {(inv.amountCents / 100).toFixed(2)} {inv.currency}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: ACCOUNT & PRIVACY SETTINGS */}
      {tab === 'settings' && (
        <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
          <form
            onSubmit={handleSaveProfile}
            className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <h2 className="font-display font-bold text-lg text-slate-900">
              Profile & Certificate Privacy
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Birth Year (Age-Banded Scoring)
                </label>
                <input
                  type="number"
                  min={1920}
                  max={new Date().getFullYear() - 18}
                  value={birthYear}
                  onChange={(e) => setBirthYear(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Country</label>
                <input
                  type="text"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Preferred Currency
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as 'USD' | 'EUR' | 'GBP' | 'INR')}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="INR">INR (₹)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Public Certificate Verification Privacy Mode
              </label>
              <select
                value={privacyMode}
                onChange={(e) => setPrivacyMode(e.target.value as 'full' | 'initials' | 'anonymous')}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="full">Display Full Name on Public Verify Portal</option>
                <option value="initials">Display Initials Only (e.g. E. R.)</option>
                <option value="anonymous">Anonymous Verification (Withhold Name Publicly)</option>
              </select>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-slate-100 text-sm">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={analyticsConsent}
                  onChange={(e) => setAnalyticsConsent(e.target.checked)}
                  className="h-4 w-4 accent-blue-700"
                />
                <span className="text-slate-700">Allow anonymized psychometric item calibration analytics</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={marketingConsent}
                  onChange={(e) => setMarketingConsent(e.target.checked)}
                  className="h-4 w-4 accent-blue-700"
                />
                <span className="text-slate-700">Receive occasional cognitive assessment updates via email</span>
              </label>
            </div>

            <button
              type="submit"
              className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              Save Profile & Privacy Settings
            </button>
          </form>

          {/* GDPR / DPDP Data Rights */}
          <div className="lg:col-span-4 space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="font-display font-bold text-base text-slate-900">
                Your Data Rights (GDPR / DPDP)
              </h3>
              <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                Download a complete portable JSON archive of your account profile, assessments,
                certificates, and billing history at any time.
              </p>
              <button
                type="button"
                onClick={handleExportData}
                className="mt-4 w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export My Personal Data (JSON)</span>
              </button>
            </div>

            <div className="bg-white border border-red-200 rounded-xl p-6">
              <h3 className="font-display font-bold text-base text-red-800">Delete Account</h3>
              <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                Permanently erase your account, assessment sessions, and personal data. This action
                cannot be undone.
              </p>
              {!deleteConfirm ? (
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(true)}
                  className="mt-4 w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-red-700 border border-red-200 hover:bg-red-50 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Request Permanent Deletion</span>
                </button>
              ) : (
                <div className="mt-4 space-y-2">
                  <button
                    type="button"
                    onClick={handleDeleteAccount}
                    className="w-full px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer"
                  >
                    Confirm Permanent Account Deletion
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteConfirm(false)}
                    className="w-full px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
