import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Flag,
  Grid,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { VisualPuzzleSvg, type VisualSpec } from '../components/VisualPuzzleSvg';

interface QuestionOption {
  id: number;
  optionKey: string;
  optionText: string;
  visualSpec: VisualSpec | null;
}

interface TestQuestion {
  id: number;
  category: string;
  orderIndex: number;
  difficulty: number;
  promptText: string;
  stimulusText: string | null;
  visualSpec: VisualSpec | null;
  timeRecommendedSec: number;
  options: QuestionOption[];
}

interface SessionResponse {
  session: {
    id: number;
    sessionToken: string;
    status: string;
    startedAt: string;
    timeSpentSeconds: number;
    currentQuestionIndex: number;
    flaggedQuestionIds: number[];
  };
  assessment: {
    slug: string;
    title: string;
    description: string;
    timeLimitMinutes: number;
    versionCode: string;
    normStatus: string;
  };
  questions: TestQuestion[];
  answers: Array<{ questionId: number; selectedOptionId: number | null }>;
}

const CATEGORY_NAMES: Record<string, string> = {
  pattern: 'Pattern Recognition',
  logical: 'Logical Reasoning',
  numerical: 'Numerical Reasoning',
  spatial: 'Spatial Reasoning',
  verbal: 'Verbal Reasoning',
  memory: 'Working Memory',
};

const RESUME_STORAGE_KEY = 'cm_active_session_token';

function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function TestPage() {
  const { user, isPremium, apiFetch } = useAuth();
  const [, navigate] = useLocation();
  const searchStr = useSearch();
  const params = new URLSearchParams(searchStr);
  const requestedSlug = params.get('slug') || 'comprehensive-cognitive-iq';

  const [phase, setPhase] = useState<'intro' | 'active' | 'submitting'>('intro');
  const [selectedSlug, setSelectedSlug] = useState(requestedSlug);
  const [guestEmail, setGuestEmail] = useState('');
  const [resumeToken, setResumeToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sessionData, setSessionData] = useState<SessionResponse | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answersMap, setAnswersMap] = useState<Record<number, number>>({});
  const [flaggedIds, setFlaggedIds] = useState<number[]>([]);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);

  const questionStartRef = useRef<number>(Date.now());
  const elapsedRef = useRef<number>(0);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(RESUME_STORAGE_KEY);
      if (saved) setResumeToken(saved);
    } catch {
      // Ignore storage unavailable
    }
  }, []);

  const hydrateSession = useCallback((data: SessionResponse) => {
    setSessionData(data);
    const map: Record<number, number> = {};
    for (const a of data.answers) {
      if (a.selectedOptionId) map[a.questionId] = a.selectedOptionId;
    }
    setAnswersMap(map);
    setFlaggedIds(data.session.flaggedQuestionIds || []);
    setCurrentIdx(Math.min(data.session.currentQuestionIndex || 0, Math.max(0, data.questions.length - 1)));
    setElapsedSec(data.session.timeSpentSeconds || 0);
    elapsedRef.current = data.session.timeSpentSeconds || 0;
    questionStartRef.current = Date.now();
    try {
      window.sessionStorage.setItem(RESUME_STORAGE_KEY, data.session.sessionToken);
    } catch {
      // Ignore
    }
    setPhase('active');
  }, []);

  const startAssessment = async (forceNew = false) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<SessionResponse>('/api/assessments/start', {
        method: 'POST',
        body: JSON.stringify({
          assessmentSlug: selectedSlug,
          guestEmail: !user && guestEmail.includes('@') ? guestEmail.trim() : undefined,
          forceNew,
        }),
      });
      hydrateSession(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start assessment.');
    } finally {
      setLoading(false);
    }
  };

  const resumeSavedSession = async () => {
    if (!resumeToken) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<SessionResponse>(
        `/api/assessments/session/${encodeURIComponent(resumeToken)}`
      );
      if (data.session.status === 'completed') {
        navigate(`/results/${data.session.sessionToken}`);
        return;
      }
      hydrateSession(data);
    } catch {
      setResumeToken(null);
      try {
        window.sessionStorage.removeItem(RESUME_STORAGE_KEY);
      } catch {
        // Ignore
      }
      setError('Previous session could not be resumed. You can start a fresh assessment below.');
    } finally {
      setLoading(false);
    }
  };

  // Live timer during active test
  useEffect(() => {
    if (phase !== 'active') return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => {
        elapsedRef.current = prev + 1;
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  const persistProgress = useCallback(
    async (payload: {
      questionId?: number;
      selectedOptionId?: number;
      nextIndex?: number;
      nextFlags?: number[];
    }) => {
      if (!sessionData) return;
      setSaveState('saving');
      try {
        await apiFetch(
          `/api/assessments/session/${encodeURIComponent(sessionData.session.sessionToken)}/answer`,
          {
            method: 'PUT',
            body: JSON.stringify({
              questionId: payload.questionId,
              selectedOptionId: payload.selectedOptionId,
              responseTimeMs: Math.min(600000, Date.now() - questionStartRef.current),
              currentQuestionIndex: payload.nextIndex ?? currentIdx,
              timeSpentSeconds: elapsedRef.current,
              flaggedQuestionIds: payload.nextFlags ?? flaggedIds,
            }),
          }
        );
        setSaveState('saved');
      } catch {
        setSaveState('idle');
      }
    },
    [apiFetch, currentIdx, flaggedIds, sessionData]
  );

  const selectOption = (questionId: number, optionId: number) => {
    setAnswersMap((prev) => ({ ...prev, [questionId]: optionId }));
    persistProgress({ questionId, selectedOptionId: optionId });
  };

  const toggleFlag = (questionId: number) => {
    const nextFlags = flaggedIds.includes(questionId)
      ? flaggedIds.filter((id) => id !== questionId)
      : [...flaggedIds, questionId];
    setFlaggedIds(nextFlags);
    persistProgress({ nextFlags });
  };

  const goToIndex = (idx: number) => {
    if (!sessionData) return;
    const bounded = Math.max(0, Math.min(sessionData.questions.length - 1, idx));
    setCurrentIdx(bounded);
    questionStartRef.current = Date.now();
    setNavigatorOpen(false);
    persistProgress({ nextIndex: bounded });
  };

  const finalizeAssessment = async () => {
    if (!sessionData) return;
    setConfirmModalOpen(false);
    setPhase('submitting');
    setError(null);
    try {
      const result = await apiFetch<{ sessionToken: string }>(
        `/api/assessments/session/${encodeURIComponent(sessionData.session.sessionToken)}/complete`,
        {
          method: 'POST',
          body: JSON.stringify({ timeSpentSeconds: elapsedRef.current }),
        }
      );
      try {
        window.sessionStorage.removeItem(RESUME_STORAGE_KEY);
      } catch {
        // Ignore
      }
      navigate(`/results/${result.sessionToken}`);
    } catch (err) {
      setPhase('active');
      setError(err instanceof Error ? err.message : 'Unable to submit assessment. Please retry.');
    }
  };

  // Keyboard navigation (ArrowLeft / ArrowRight / A-D)
  useEffect(() => {
    if (phase !== 'active' || !sessionData || confirmModalOpen) return;
    const q = sessionData.questions[currentIdx];
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowRight' && currentIdx < sessionData.questions.length - 1) {
        goToIndex(currentIdx + 1);
      } else if (e.key === 'ArrowLeft' && currentIdx > 0) {
        goToIndex(currentIdx - 1);
      } else if (q) {
        const keyMap: Record<string, number> = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
        const optIdx = keyMap[e.key.toLowerCase()];
        if (optIdx !== undefined && q.options[optIdx]) {
          selectOption(q.id, q.options[optIdx].id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // =========================================================================
  // INTRO / INSTRUCTIONS SCREEN
  // =========================================================================
  if (phase === 'intro') {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 lg:py-16">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10">
          <p className="text-xs font-medium text-blue-700">
            Structured Cognitive Evaluation · Version CM-CORE-2026-V1
          </p>
          <h1 className="mt-2 font-display font-bold text-3xl sm:text-4xl text-slate-900 tracking-tight">
            Assessment Instructions
          </h1>
          <p className="mt-3 text-base text-slate-600 leading-relaxed">
            Find a quiet environment where you can focus without interruption. Every answer saves
            automatically, and you may flag difficult items to revisit before finalizing.
          </p>

          {resumeToken && (
            <div className="mt-6 p-4 rounded-xl bg-blue-50 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  Interrupted Assessment Detected
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  Your previous answers are safely stored. Pick up exactly where you left off.
                </p>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={resumeSavedSession}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Resume Assessment</span>
              </button>
            </div>
          )}

          {/* Assessment selector */}
          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => setSelectedSlug('comprehensive-cognitive-iq')}
              className={`text-left p-5 rounded-xl border transition-colors cursor-pointer ${
                selectedSlug === 'comprehensive-cognitive-iq'
                  ? 'border-blue-700 bg-blue-50/40'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="text-xs font-medium text-blue-700">Primary Full Assessment</div>
              <div className="mt-1 font-display font-bold text-base text-slate-900">
                Comprehensive Cognitive Reasoning
              </div>
              <div className="mt-2 text-xs text-slate-600">
                42 original items · 6 domains · 35 min pacing · Free preview
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSelectedSlug('executive-fluid-sprint')}
              className={`text-left p-5 rounded-xl border transition-colors cursor-pointer ${
                selectedSlug === 'executive-fluid-sprint'
                  ? 'border-blue-700 bg-blue-50/40'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="text-xs font-medium text-indigo-700">
                Premium Assessment {isPremium || user?.isAdmin ? '· Unlocked' : '· Premium Required'}
              </div>
              <div className="mt-1 font-display font-bold text-base text-slate-900">
                Executive Fluid & Quantitative Sprint
              </div>
              <div className="mt-2 text-xs text-slate-600">
                12 high-difficulty items · 15 min pacing · Rapid benchmark
              </div>
            </button>
          </div>

          <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-4 py-5 border-y border-slate-200 text-sm">
            <div>
              <div className="text-xs text-slate-500">Question Format</div>
              <div className="mt-1 font-semibold text-slate-900">One item per screen</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Difficulty Curve</div>
              <div className="mt-1 font-semibold text-slate-900">Progressive (Levels 1–5)</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Scientific Notice</div>
              <div className="mt-1 font-semibold text-slate-900">Non-clinical evaluation</div>
            </div>
          </div>

          {!user && (
            <div className="mt-6">
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Guest Email (Optional — sends your results link when finished)
              </label>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="email"
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="flex-1 px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:border-blue-600 focus:outline-none"
                />
                <Link
                  href="/login?next=/test"
                  className="inline-flex items-center justify-center px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                >
                  Or Sign In First
                </Link>
              </div>
            </div>
          )}

          {error && (
            <div className="mt-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-slate-500 max-w-md">
              By starting, you confirm you are 18+ and acknowledge our{' '}
              <Link href="/legal/disclaimer" className="underline hover:text-slate-800">
                Assessment Disclaimer
              </Link>
              .
            </p>
            <button
              type="button"
              disabled={loading}
              onClick={() => startAssessment(false)}
              className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-4 h-4" />
              <span>{loading ? 'Preparing Assessment...' : 'Begin Assessment Now'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // SUBMITTING / SCORING SCREEN
  // =========================================================================
  if (phase === 'submitting' || !sessionData) {
    return (
      <div className="max-w-xl mx-auto px-4 py-24 text-center">
        <div className="w-10 h-10 mx-auto border-2 border-blue-700 border-t-transparent rounded-full animate-spin" />
        <h2 className="mt-5 font-display font-bold text-2xl text-slate-900">
          Calculating Your Cognitive Profile
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Applying difficulty weights across all six reasoning domains and computing your
          distribution percentile.
        </p>
      </div>
    );
  }

  // =========================================================================
  // ACTIVE ASSESSMENT ENGINE (ONE QUESTION PER SCREEN)
  // =========================================================================
  const totalQ = sessionData.questions.length;
  const currentQ = sessionData.questions[currentIdx];
  const selectedOptId = answersMap[currentQ.id];
  const isFlagged = flaggedIds.includes(currentQ.id);
  const answeredCount = Object.keys(answersMap).length;
  const remainingSec = Math.max(0, sessionData.assessment.timeLimitMinutes * 60 - elapsedSec);
  const progressPct = Math.round(((currentIdx + 1) / totalQ) * 100);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
      {/* Top Assessment Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3 text-xs sm:text-sm text-slate-600">
          <span className="font-mono font-semibold text-slate-900 tabular-nums">
            Question {currentIdx + 1} / {totalQ}
          </span>
          <span aria-hidden="true">·</span>
          <span>{CATEGORY_NAMES[currentQ.category] || currentQ.category}</span>
          <span aria-hidden="true" className="hidden sm:inline">·</span>
          <span className="hidden sm:inline tabular-nums">Difficulty {currentQ.difficulty}/5</span>
        </div>

        <div className="flex items-center gap-4">
          <span className="text-xs text-slate-500 hidden sm:inline">
            {saveState === 'saving' ? 'Saving...' : saveState === 'saved' ? 'Progress saved' : ''}
          </span>
          <div
            className={`inline-flex items-center gap-1.5 font-mono text-sm font-semibold tabular-nums ${
              remainingSec < 180 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            <Clock className="w-4 h-4 text-slate-500" />
            <span>{formatClock(remainingSec)}</span>
          </div>
          <button
            type="button"
            onClick={() => setNavigatorOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
          >
            <Grid className="w-3.5 h-3.5" />
            <span className="tabular-nums">
              {answeredCount}/{totalQ}
            </span>
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="mt-4 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
        <div
          className="h-full bg-blue-700 transition-all duration-200"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Question Card */}
      <div className="mt-6 bg-white border border-slate-200 rounded-2xl p-5 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <h2 className="font-display font-semibold text-lg sm:text-xl text-slate-900 leading-snug">
            {currentQ.promptText}
          </h2>
          <button
            type="button"
            onClick={() => toggleFlag(currentQ.id)}
            aria-pressed={isFlagged}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border shrink-0 transition-colors cursor-pointer ${
              isFlagged
                ? 'border-amber-400 bg-amber-50 text-amber-900'
                : 'border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Flag className="w-3.5 h-3.5" />
            <span>{isFlagged ? 'Flagged' : 'Flag'}</span>
          </button>
        </div>

        {/* Textual / Numeric / Memory Stimulus */}
        {currentQ.stimulusText && (
          <div className="mt-5 p-4 sm:p-5 rounded-xl bg-slate-50 border border-slate-200 text-center font-mono text-lg sm:text-xl font-semibold text-slate-900 tracking-wide">
            {currentQ.stimulusText}
          </div>
        )}

        {/* Geometric Visual SVG Matrix / Grid */}
        {currentQ.visualSpec && (
          <div className="mt-5 flex justify-center">
            <VisualPuzzleSvg spec={currentQ.visualSpec} />
          </div>
        )}

        {/* Answer Options */}
        <div
          className={`mt-7 grid gap-3 ${
            currentQ.options.some((o) => o.visualSpec) ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
          }`}
          role="radiogroup"
          aria-label="Answer choices"
        >
          {currentQ.options.map((opt) => {
            const isSelected = selectedOptId === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => selectOption(currentQ.id, opt.id)}
                className={`w-full text-left p-4 rounded-xl border transition-all flex items-center gap-4 min-h-[56px] cursor-pointer ${
                  isSelected
                    ? 'border-blue-700 bg-blue-50/60 ring-1 ring-blue-700'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                }`}
              >
                <span
                  className={`w-8 h-8 rounded-lg flex items-center justify-center font-mono text-xs font-bold shrink-0 ${
                    isSelected ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {opt.optionKey}
                </span>
                {opt.visualSpec && <VisualPuzzleSvg spec={opt.visualSpec} compact />}
                <span className="text-sm sm:text-base text-slate-800 leading-snug flex-1">
                  {opt.optionText}
                </span>
                {isSelected && <CheckCircle2 className="w-5 h-5 text-blue-700 shrink-0" />}
              </button>
            );
          })}
        </div>

        {error && (
          <p className="mt-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
            {error}
          </p>
        )}

        {/* Navigation Controls */}
        <div className="mt-8 pt-6 border-t border-slate-100 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={currentIdx === 0}
            onClick={() => goToIndex(currentIdx - 1)}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-40 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Previous</span>
          </button>

          <div className="flex items-center gap-3">
            {currentIdx < totalQ - 1 ? (
              <button
                type="button"
                onClick={() => goToIndex(currentIdx + 1)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
              >
                <span>Next Question</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmModalOpen(true)}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
              >
                <span>Finish & Score Assessment</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Quick Finish link if user already answered many */}
      <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
        <span>Keyboard shortcuts: Keys A–D or 1–4 select answer · Arrow keys navigate</span>
        <button
          type="button"
          onClick={() => setConfirmModalOpen(true)}
          className="text-blue-700 font-medium hover:underline cursor-pointer"
        >
          Review & Submit Early
        </button>
      </div>

      {/* Question Navigator Modal */}
      {navigatorOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="font-display font-bold text-lg text-slate-900">Question Overview</h3>
              <button
                type="button"
                onClick={() => setNavigatorOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mt-4 flex items-center gap-4 text-xs text-slate-600">
              <span>Answered: {answeredCount}</span>
              <span>·</span>
              <span>Unanswered: {totalQ - answeredCount}</span>
              <span>·</span>
              <span>Flagged: {flaggedIds.length}</span>
            </div>
            <div className="mt-4 grid grid-cols-7 gap-2 max-h-72 overflow-y-auto py-1">
              {sessionData.questions.map((q, idx) => {
                const answered = Boolean(answersMap[q.id]);
                const flagged = flaggedIds.includes(q.id);
                const active = idx === currentIdx;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => goToIndex(idx)}
                    className={`h-10 rounded-lg font-mono text-xs font-semibold border transition-colors cursor-pointer relative ${
                      active
                        ? 'border-blue-700 bg-blue-700 text-white'
                        : flagged
                          ? 'border-amber-400 bg-amber-50 text-amber-900'
                          : answered
                            ? 'border-blue-200 bg-blue-50 text-blue-800'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNavigatorOpen(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
              >
                Continue Testing
              </button>
              <button
                type="button"
                onClick={() => {
                  setNavigatorOpen(false);
                  setConfirmModalOpen(true);
                }}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
              >
                Submit Assessment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {confirmModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h3 className="font-display font-bold text-xl text-slate-900">
              Submit Your Assessment?
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              Once submitted, your answers will be scored and locked into a permanent session record.
            </p>
            <div className="mt-4 p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {answeredCount}
                </div>
                <div className="text-xs text-slate-500">Answered</div>
              </div>
              <div>
                <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {totalQ - answeredCount}
                </div>
                <div className="text-xs text-slate-500">Unanswered</div>
              </div>
              <div>
                <div className="font-mono text-lg font-bold text-amber-700 tabular-nums">
                  {flaggedIds.length}
                </div>
                <div className="text-xs text-slate-500">Flagged</div>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmModalOpen(false)}
                className="px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
              >
                Review Questions
              </button>
              <button
                type="button"
                onClick={finalizeAssessment}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
              >
                Confirm & Score
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
