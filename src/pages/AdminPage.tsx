import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'wouter';
import {
  Award,
  BarChart3,
  BookOpen,
  CreditCard,
  FileEdit,
  Mail,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';

type AdminTab = 'overview' | 'users' | 'questions' | 'certificates' | 'plans' | 'cms';

interface AdminOverview {
  kpis: {
    totalUsers: number;
    totalSessions: number;
    completedAssessments: number;
    certificatesIssued: number;
    activeSubscriptions: number;
    mrrCents: number;
    totalRevenueCents: number;
    failedPayments: number;
    subscriptionCancellations: number;
    completionRate: number;
    conversionRate: number;
    cancellationRate: number;
    retentionRate: number;
  };
  recentAudits: Array<{ id: number; action: string; targetType: string; targetId: string | null; createdAt: string }>;
  recentEmails: Array<{
    id: number;
    recipientEmail: string;
    templateKey: string;
    subject: string;
    deliveryStatus: string;
    sentAt: string;
  }>;
  openTickets: Array<{
    id: number;
    email: string;
    subject: string;
    message: string;
    status: string;
    createdAt: string;
  }>;
}

export function AdminPage() {
  const { user, loading: authLoading, apiFetch } = useAuth();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [usersList, setUsersList] = useState<Array<Record<string, unknown>>>([]);
  const [questionsData, setQuestionsData] = useState<{
    versions: Array<{ id: number; versionCode: string }>;
    questions: Array<{ id: number; category: string; orderIndex: number; difficulty: number; promptText: string; isActive: boolean }>;
  } | null>(null);
  const [norms, setNorms] = useState<Array<Record<string, unknown>>>([]);
  const [certs, setCerts] = useState<Array<Record<string, unknown>>>([]);
  const [plansData, setPlansData] = useState<{
    plans: Array<Record<string, unknown>>;
    coupons: Array<Record<string, unknown>>;
  } | null>(null);
  const [cmsData, setCmsData] = useState<{
    cms: Array<{ key: string; category: string; title: string; content: string }>;
    reviews: Array<{ id: number; displayName: string; roleOrLocation: string; rating: number; comment: string; isApproved: boolean }>;
    tickets: Array<{ id: number; email: string; subject: string; message: string; status: string }>;
  } | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Coupon creation state
  const [newCouponCode, setNewCouponCode] = useState('');
  const [newCouponValue, setNewCouponValue] = useState(15);

  // New Question state
  const [newQPrompt, setNewQPrompt] = useState('');
  const [newQCategory, setNewQCategory] = useState('logical');
  const [newQDiff, setNewQDiff] = useState(3);
  const [newQExplanation, setNewQExplanation] = useState('');
  const [newQOpts, setNewQOpts] = useState(['', '', '', '']);
  const [newQCorrectIdx, setNewQCorrectIdx] = useState(0);

  // CMS editing state
  const [editingCms, setEditingCms] = useState<{ key: string; title: string; content: string } | null>(null);

  const loadTab = useCallback(
    async (target: AdminTab) => {
      setError(null);
      try {
        if (target === 'overview') {
          setOverview(await apiFetch<AdminOverview>('/api/admin/overview'));
        } else if (target === 'users') {
          const d = await apiFetch<{ users: Array<Record<string, unknown>> }>('/api/admin/users');
          setUsersList(d.users);
        } else if (target === 'questions') {
          const [q, n] = await Promise.all([
            apiFetch<typeof questionsData>('/api/admin/questions'),
            apiFetch<{ norms: Array<Record<string, unknown>> }>('/api/admin/norms'),
          ]);
          setQuestionsData(q);
          setNorms(n.norms);
        } else if (target === 'certificates') {
          const d = await apiFetch<{ certificates: Array<Record<string, unknown>> }>('/api/admin/certificates');
          setCerts(d.certificates);
        } else if (target === 'plans') {
          setPlansData(await apiFetch('/api/admin/plans'));
        } else if (target === 'cms') {
          setCmsData(await apiFetch('/api/admin/cms'));
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load admin section.');
      }
    },
    [apiFetch]
  );

  useEffect(() => {
    if (user?.isAdmin) {
      loadTab(tab);
    }
  }, [user, tab, loadTab]);

  if (authLoading) {
    return <div className="max-w-6xl mx-auto px-4 py-16 text-sm text-slate-500">Checking permissions...</div>;
  }

  if (!user || !user.isAdmin) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <ShieldAlert className="w-10 h-10 text-red-600 mx-auto" />
        <h1 className="mt-4 font-display font-bold text-2xl text-slate-900">
          Administrator Access Required
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          This console is restricted to authorized CogniMetric administrators. Sign in with an
          administrator account to continue.
        </p>
        <Link
          href="/login?next=/admin"
          className="mt-6 inline-flex px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg"
        >
          Sign In as Administrator
        </Link>
      </div>
    );
  }

  const handleToggleUserStatus = async (id: number, currentStatus: string) => {
    const next = currentStatus === 'active' ? 'suspended' : 'active';
    await apiFetch(`/api/admin/users/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    setNotice(`User #${id} status changed to ${next}.`);
    loadTab('users');
  };

  const handleRevokeCert = async (id: number) => {
    const reason = 'Administrative compliance audit revocation';
    await apiFetch(`/api/admin/certificates/${id}/revoke`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    setNotice(`Certificate #${id} revoked with audit log.`);
    loadTab('certificates');
  };

  const handleReinstateCert = async (id: number) => {
    await apiFetch(`/api/admin/certificates/${id}/reinstate`, { method: 'POST' });
    setNotice(`Certificate #${id} reinstated.`);
    loadTab('certificates');
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/coupons', {
        method: 'POST',
        body: JSON.stringify({
          code: newCouponCode,
          discountType: 'percent',
          discountValue: Number(newCouponValue),
        }),
      });
      setNewCouponCode('');
      setNotice('Promotional coupon created.');
      loadTab('plans');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create coupon.');
    }
  };

  const handleCreateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!questionsData?.versions[0]) return;
    try {
      await apiFetch('/api/admin/questions', {
        method: 'POST',
        body: JSON.stringify({
          assessmentVersionId: questionsData.versions[0].id,
          category: newQCategory,
          difficulty: Number(newQDiff),
          weight: Number((0.8 + Number(newQDiff) * 0.25).toFixed(2)),
          promptText: newQPrompt,
          explanation: newQExplanation,
          options: (['A', 'B', 'C', 'D'] as const).map((k, idx) => ({
            optionKey: k,
            optionText: newQOpts[idx],
            isCorrect: idx === newQCorrectIdx,
          })),
        }),
      });
      setNewQPrompt('');
      setNewQExplanation('');
      setNewQOpts(['', '', '', '']);
      setNotice('Question added to active assessment version.');
      loadTab('questions');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create question.');
    }
  };

  const handleSaveCms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCms) return;
    await apiFetch(`/api/admin/cms/${encodeURIComponent(editingCms.key)}`, {
      method: 'PUT',
      body: JSON.stringify({ title: editingCms.title, content: editingCms.content }),
    });
    setEditingCms(null);
    setNotice('CMS content updated live.');
    loadTab('cms');
  };

  const handleModerateReview = async (id: number, isApproved: boolean) => {
    await apiFetch(`/api/admin/reviews/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isApproved }),
    });
    setNotice(isApproved ? 'Review approved for homepage publication.' : 'Review unpublished.');
    loadTab('cms');
  };

  const handleUpdateTicket = async (id: number, status: string) => {
    await apiFetch(`/api/admin/tickets/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    setNotice(`Support ticket #${id} marked ${status}.`);
    loadTab('cms');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="pb-6 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-blue-700">
            CogniMetric Governance · Role: {user.adminRole || 'super_admin'}
          </p>
          <h1 className="mt-1 font-display font-bold text-2xl sm:text-3xl text-slate-900">
            Administrator Console
          </h1>
        </div>
        <Link href="/dashboard" className="text-sm font-semibold text-slate-600 hover:text-slate-900">
          Return to User Dashboard
        </Link>
      </div>

      {/* Admin Tabs */}
      <div className="mt-6 flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {(
          [
            { key: 'overview', label: 'Overview & Analytics', icon: BarChart3 },
            { key: 'users', label: 'Users', icon: Users },
            { key: 'questions', label: 'Assessments & Norms', icon: BookOpen },
            { key: 'certificates', label: 'Certificates', icon: Award },
            { key: 'plans', label: 'Plans & Coupons', icon: CreditCard },
            { key: 'cms', label: 'CMS, Reviews & Support', icon: FileEdit },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setTab(t.key);
                setNotice(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                tab === t.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {notice && (
        <div className="mt-5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div className="mt-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* TAB: OVERVIEW */}
      {tab === 'overview' && overview && (
        <div className="mt-8 space-y-8">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label: 'Registered Users', val: overview.kpis.totalUsers },
              { label: 'Completed Assessments', val: overview.kpis.completedAssessments },
              { label: 'Certificates Issued', val: overview.kpis.certificatesIssued },
              { label: 'Active Subscriptions', val: overview.kpis.activeSubscriptions },
              { label: 'MRR (USD equiv.)', val: `$${(overview.kpis.mrrCents / 100).toFixed(2)}` },
              { label: 'Total Revenue', val: `$${(overview.kpis.totalRevenueCents / 100).toFixed(2)}` },
              { label: 'Completion Rate', val: `${overview.kpis.completionRate}%` },
              { label: 'Paid Conversion', val: `${overview.kpis.conversionRate}%` },
              { label: 'Failed Payments', val: overview.kpis.failedPayments },
              { label: 'Cancellations', val: overview.kpis.subscriptionCancellations },
              { label: 'Cancellation Rate', val: `${overview.kpis.cancellationRate}%` },
              { label: 'Retention Rate', val: `${overview.kpis.retentionRate}%` },
            ].map((k) => (
              <div key={k.label} className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">{k.label}</div>
                <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {k.val}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2 font-display font-bold text-sm text-slate-900">
                <Mail className="w-4 h-4 text-blue-700" />
                <span>Transactional Email Log</span>
              </div>
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto text-xs">
                {overview.recentEmails.length === 0 ? (
                  <p className="p-5 text-slate-500">No transactional emails dispatched yet.</p>
                ) : (
                  overview.recentEmails.map((em) => (
                    <div key={em.id} className="px-5 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{em.subject}</div>
                        <div className="text-slate-500 truncate">
                          {em.recipientEmail} · {em.templateKey}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {em.deliveryStatus}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 font-display font-bold text-sm text-slate-900">
                Audit Trail
              </div>
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto text-xs">
                {overview.recentAudits.length === 0 ? (
                  <p className="p-5 text-slate-500">No administrative actions recorded yet.</p>
                ) : (
                  overview.recentAudits.map((a) => (
                    <div key={a.id} className="px-5 py-3 flex items-center justify-between gap-3">
                      <div>
                        <span className="font-mono font-semibold text-slate-900">{a.action}</span>
                        <span className="text-slate-500">
                          {' '}
                          · {a.targetType} #{a.targetId}
                        </span>
                      </div>
                      <span className="text-slate-400 tabular-nums">
                        {new Date(a.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: USERS */}
      {tab === 'users' && (
        <div className="mt-8 bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Email</th>
                <th className="px-5 py-3 font-semibold">Name</th>
                <th className="px-5 py-3 font-semibold">Provider</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {usersList.map((u) => (
                <tr key={String(u.id)}>
                  <td className="px-5 py-3 font-medium text-slate-900">{String(u.email)}</td>
                  <td className="px-5 py-3 text-slate-600">{String(u.fullName || '—')}</td>
                  <td className="px-5 py-3 text-slate-600 capitalize">{String(u.authProvider)}</td>
                  <td className="px-5 py-3 capitalize text-slate-700">{String(u.status)}</td>
                  <td className="px-5 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleUserStatus(Number(u.id), String(u.status))}
                      className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      {u.status === 'active' ? 'Suspend' : 'Reactivate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB: QUESTIONS & NORMS */}
      {tab === 'questions' && questionsData && (
        <div className="mt-8 space-y-8">
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="font-display font-bold text-base text-slate-900">
              Psychometric Norm Tables ({norms.length})
            </h2>
            <div className="mt-4 divide-y divide-slate-100 text-sm">
              {norms.map((n) => (
                <div key={String(n.id)} className="py-3 flex flex-wrap justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-900">{String(n.versionName)}</div>
                    <div className="text-xs text-slate-500">
                      Ages {String(n.ageGroupMin)}–{String(n.ageGroupMax)} · Mean Raw {String(n.meanRaw)} · SD {String(n.sdRaw)} · Sample n={String(n.sampleSize)}
                    </div>
                  </div>
                  <span className="font-mono text-xs font-semibold text-blue-700">
                    {n.isValidated ? 'Validated Norms' : 'Experimental Calibration'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <form
            onSubmit={handleCreateQuestion}
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <h2 className="font-display font-bold text-base text-slate-900">
              Add New Assessment Question
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <select
                value={newQCategory}
                onChange={(e) => setNewQCategory(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="logical">Logical Reasoning</option>
                <option value="pattern">Pattern Recognition</option>
                <option value="numerical">Numerical Reasoning</option>
                <option value="spatial">Spatial Reasoning</option>
                <option value="verbal">Verbal Reasoning</option>
                <option value="memory">Working Memory</option>
              </select>
              <select
                value={newQDiff}
                onChange={(e) => setNewQDiff(Number(e.target.value))}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {[1, 2, 3, 4, 5].map((d) => (
                  <option key={d} value={d}>
                    Difficulty Level {d}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              required
              value={newQPrompt}
              onChange={(e) => setNewQPrompt(e.target.value)}
              placeholder="Question prompt text..."
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(['A', 'B', 'C', 'D'] as const).map((k, idx) => (
                <div key={k} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="correctOpt"
                    checked={newQCorrectIdx === idx}
                    onChange={() => setNewQCorrectIdx(idx)}
                  />
                  <input
                    type="text"
                    required
                    value={newQOpts[idx]}
                    onChange={(e) => {
                      const next = [...newQOpts];
                      next[idx] = e.target.value;
                      setNewQOpts(next);
                    }}
                    placeholder={`Option ${k}`}
                    className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              ))}
            </div>
            <input
              type="text"
              required
              value={newQExplanation}
              onChange={(e) => setNewQExplanation(e.target.value)}
              placeholder="Explanation shown in unlocked report..."
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <button
              type="submit"
              className="px-5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              Add Question to Bank
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 font-display font-bold text-sm text-slate-900">
              Active Question Bank ({questionsData.questions.filter((q) => q.isActive).length} items)
            </div>
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto text-xs">
              {questionsData.questions
                .filter((q) => q.isActive)
                .map((q) => (
                  <div key={q.id} className="px-5 py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-slate-800">
                        #{q.orderIndex} · {q.category} · D{q.difficulty}
                      </span>
                      <p className="text-slate-600 truncate mt-0.5">{q.promptText}</p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/admin/questions/${q.id}`, { method: 'DELETE' });
                        loadTab('questions');
                      }}
                      className="text-red-700 font-semibold hover:underline shrink-0 cursor-pointer"
                    >
                      Archive
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: CERTIFICATES */}
      {tab === 'certificates' && (
        <div className="mt-8 bg-white border border-slate-200 rounded-xl overflow-x-auto">
          {certs.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No certificates issued yet.</div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-semibold">Certificate ID</th>
                  <th className="px-5 py-3 font-semibold">Recipient</th>
                  <th className="px-5 py-3 font-semibold text-right">Score</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {certs.map((c) => (
                  <tr key={String(c.id)}>
                    <td className="px-5 py-3 font-mono text-xs text-slate-900">
                      {String(c.certificateNumber)}
                    </td>
                    <td className="px-5 py-3 text-slate-700">{String(c.recipientName)}</td>
                    <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums">
                      {String(c.reportedScore)}
                    </td>
                    <td className="px-5 py-3 capitalize">{String(c.status)}</td>
                    <td className="px-5 py-3 text-right space-x-3">
                      <Link
                        href={`/verify/${String(c.certificateNumber)}`}
                        className="text-xs font-semibold text-blue-700 hover:underline"
                      >
                        Verify
                      </Link>
                      {c.status === 'valid' ? (
                        <button
                          type="button"
                          onClick={() => handleRevokeCert(Number(c.id))}
                          className="text-xs font-semibold text-red-700 hover:underline cursor-pointer"
                        >
                          Revoke
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleReinstateCert(Number(c.id))}
                          className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                        >
                          Reinstate
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* TAB: PLANS & COUPONS */}
      {tab === 'plans' && plansData && (
        <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display font-bold text-base text-slate-900">
              Configured Pricing Plans
            </h2>
            <div className="divide-y divide-slate-100 text-sm">
              {plansData.plans.map((p) => (
                <div key={String(p.id)} className="py-3 flex justify-between gap-4">
                  <div>
                    <div className="font-semibold text-slate-900">{String(p.name)}</div>
                    <div className="text-xs text-slate-500">
                      Code: <span className="font-mono">{String(p.code)}</span> · Interval:{' '}
                      {String(p.billingInterval)} · Trial: {String(p.trialDays)}d
                    </div>
                  </div>
                  <div className="text-right font-mono text-xs text-slate-700 tabular-nums">
                    <div>USD ${(Number(p.priceUsdCents) / 100).toFixed(2)}</div>
                    <div>EUR €{(Number(p.priceEurCents) / 100).toFixed(2)} · INR ₹{(Number(p.priceInrPaise) / 100).toFixed(0)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="font-display font-bold text-base text-slate-900">
              Promotional Coupons
            </h2>
            <form onSubmit={handleCreateCoupon} className="mt-4 flex gap-2">
              <input
                type="text"
                required
                value={newCouponCode}
                onChange={(e) => setNewCouponCode(e.target.value)}
                placeholder="CODE25"
                className="flex-1 px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min={1}
                max={90}
                value={newCouponValue}
                onChange={(e) => setNewCouponValue(Number(e.target.value))}
                className="w-20 px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg cursor-pointer"
              >
                Add %
              </button>
            </form>
            <div className="mt-5 divide-y divide-slate-100 text-xs">
              {plansData.coupons.map((c) => (
                <div key={String(c.id)} className="py-2.5 flex justify-between">
                  <span className="font-mono font-bold text-slate-900">{String(c.code)}</span>
                  <span className="text-slate-600 tabular-nums">
                    {String(c.discountValue)}% off · Used {String(c.redemptionCount)} times
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: CMS, REVIEWS & SUPPORT */}
      {tab === 'cms' && cmsData && (
        <div className="mt-8 space-y-8">
          {/* Review Moderation */}
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="font-display font-bold text-base text-slate-900">
              Verified Participant Reviews Moderation ({cmsData.reviews.length})
            </h2>
            {cmsData.reviews.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No participant reviews submitted yet.</p>
            ) : (
              <div className="mt-4 divide-y divide-slate-100 text-sm">
                {cmsData.reviews.map((r) => (
                  <div key={r.id} className="py-3 flex items-start justify-between gap-4">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {r.displayName} ({r.roleOrLocation}) · {r.rating}/5
                      </div>
                      <p className="text-xs text-slate-600 mt-1">{r.comment}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleModerateReview(r.id, !r.isApproved)}
                      className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 shrink-0 cursor-pointer"
                    >
                      {r.isApproved ? 'Unpublish' : 'Approve Publicly'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Support Tickets */}
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="font-display font-bold text-base text-slate-900">
              Support Tickets ({cmsData.tickets.length})
            </h2>
            {cmsData.tickets.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No support requests submitted.</p>
            ) : (
              <div className="mt-4 divide-y divide-slate-100 text-sm">
                {cmsData.tickets.map((t) => (
                  <div key={t.id} className="py-3 flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {t.subject} <span className="font-normal text-slate-500">({t.email})</span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">{t.message}</p>
                    </div>
                    <select
                      value={t.status}
                      onChange={(e) => handleUpdateTicket(t.id, e.target.value)}
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="open">Open</option>
                      <option value="in_progress">In Progress</option>
                      <option value="resolved">Resolved</option>
                    </select>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* CMS Editor */}
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="font-display font-bold text-base text-slate-900">
              Homepage, FAQ & Legal Content Manager
            </h2>
            {editingCms && (
              <form onSubmit={handleSaveCms} className="my-4 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="text-xs font-mono text-blue-700">Editing key: {editingCms.key}</div>
                <input
                  type="text"
                  value={editingCms.title}
                  onChange={(e) => setEditingCms({ ...editingCms, title: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
                <textarea
                  rows={4}
                  value={editingCms.content}
                  onChange={(e) => setEditingCms({ ...editingCms, content: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg cursor-pointer"
                  >
                    Save Changes
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingCms(null)}
                    className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
            <div className="mt-4 divide-y divide-slate-100 text-xs">
              {cmsData.cms.map((item) => (
                <div key={item.key} className="py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <span className="font-mono text-slate-500">{item.category}</span> ·{' '}
                    <span className="font-semibold text-slate-900">{item.title}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingCms(item)}
                    className="text-blue-700 font-semibold hover:underline shrink-0 cursor-pointer"
                  >
                    Edit
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
