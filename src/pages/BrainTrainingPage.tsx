import React, { useState } from 'react';
import { Link } from 'wouter';
import { Brain, CheckCircle2, Lock, Play, RotateCcw } from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { VisualPuzzleSvg } from '../components/VisualPuzzleSvg';

type DrillMode = 'menu' | 'arithmetic' | 'spatial' | 'nback';

function rotateDots90CW(dots: number[]): number[] {
  // 3x3 index mapping: (r, c) -> (c, 2 - r)
  return dots
    .map((idx) => {
      const r = Math.floor(idx / 3);
      const c = idx % 3;
      return c * 3 + (2 - r);
    })
    .sort((a, b) => a - b);
}

function generateSpatialRound() {
  const pool = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  const original = shuffled.slice(0, 4).sort((a, b) => a - b);
  const correct = rotateDots90CW(original);
  const d1 = rotateDots90CW(correct);
  const d2 = rotateDots90CW(d1);
  const d3 = original.map((i) => 8 - i).sort((a, b) => a - b);

  const options = [
    { dots: correct, isCorrect: true },
    { dots: d1, isCorrect: false },
    { dots: d2, isCorrect: false },
    { dots: JSON.stringify(d3) === JSON.stringify(correct) ? [0, 2, 6, 8] : d3, isCorrect: false },
  ].sort(() => Math.random() - 0.5);

  return { original, options };
}

function generateArithmeticRound() {
  const a = Math.floor(Math.random() * 24) + 12;
  const b = Math.floor(Math.random() * 19) + 6;
  const ops = ['+', '-', '×'] as const;
  const op = ops[Math.floor(Math.random() * ops.length)];
  const answer = op === '+' ? a + b : op === '-' ? a - b : Math.floor(a / 2) * b;
  const displayA = op === '×' ? Math.floor(a / 2) : a;
  const distractors = new Set<number>([answer]);
  while (distractors.size < 4) {
    const offset = (Math.floor(Math.random() * 9) - 4) || 3;
    distractors.add(answer + offset);
  }
  return {
    prompt: `${displayA} ${op} ${b} = ?`,
    answer,
    choices: Array.from(distractors).sort(() => Math.random() - 0.5),
  };
}

export function BrainTrainingPage() {
  const { user, isPremium, apiFetch } = useAuth();
  const hasFullAccess = Boolean(isPremium || user?.isAdmin);

  const [mode, setMode] = useState<DrillMode>('menu');
  const [roundNum, setRoundNum] = useState(1);
  const [correctCount, setCorrectCount] = useState(0);
  const [startedAt, setStartedAt] = useState(0);
  const [finished, setFinished] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const [arithRound, setArithRound] = useState(generateArithmeticRound);
  const [spatialRound, setSpatialRound] = useState(generateSpatialRound);

  // 2-back sequence state
  const [nbackSeq, setNbackSeq] = useState<string[]>([]);
  const [nbackIdx, setNbackIdx] = useState(0);

  const TOTAL_ROUNDS = 8;

  const startDrill = (m: DrillMode) => {
    setMode(m);
    setRoundNum(1);
    setCorrectCount(0);
    setFinished(false);
    setSavedNote(null);
    setStartedAt(Date.now());
    if (m === 'arithmetic') setArithRound(generateArithmeticRound());
    if (m === 'spatial') setSpatialRound(generateSpatialRound());
    if (m === 'nback') {
      const letters = ['C', 'M', 'K', 'R', 'T'];
      const seq: string[] = [];
      for (let i = 0; i < TOTAL_ROUNDS + 2; i++) {
        if (i >= 2 && Math.random() < 0.45) {
          seq.push(seq[i - 2]);
        } else {
          seq.push(letters[Math.floor(Math.random() * letters.length)]);
        }
      }
      setNbackSeq(seq);
      setNbackIdx(2);
    }
  };

  const completeDrill = async (finalCorrect: number, exerciseType: 'mental_arithmetic' | 'spatial_rotation' | 'n_back_memory') => {
    setFinished(true);
    const durationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    const accuracyPct = Number(((finalCorrect / TOTAL_ROUNDS) * 100).toFixed(1));
    const score = Math.round(finalCorrect * 125 + Math.max(0, 60 - durationSec) * 3);

    if (hasFullAccess && user) {
      try {
        await apiFetch('/api/brain-training/sessions', {
          method: 'POST',
          body: JSON.stringify({
            exerciseType,
            difficulty: 2,
            score,
            accuracyPct,
            durationSec,
          }),
        });
        setSavedNote('Session recorded to your Premium cognitive progress history.');
      } catch {
        // Non-blocking
      }
    }
  };

  const handleAnswer = (
    isRight: boolean,
    exerciseType: 'mental_arithmetic' | 'spatial_rotation' | 'n_back_memory'
  ) => {
    const nextCorrect = correctCount + (isRight ? 1 : 0);
    setCorrectCount(nextCorrect);
    if (roundNum >= TOTAL_ROUNDS) {
      completeDrill(nextCorrect, exerciseType);
    } else {
      setRoundNum((r) => r + 1);
      if (exerciseType === 'mental_arithmetic') setArithRound(generateArithmeticRound());
      if (exerciseType === 'spatial_rotation') setSpatialRound(generateSpatialRound());
      if (exerciseType === 'n_back_memory') setNbackIdx((i) => i + 1);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center pb-10 border-b border-slate-200">
        <div className="lg:col-span-7">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700">
            <Brain className="w-4 h-4" />
            <span>Premium Cognitive Training Suite</span>
          </div>
          <h1 className="mt-2 font-display font-bold text-3xl sm:text-4xl text-slate-900 tracking-tight">
            Targeted Brain-Training Exercises
          </h1>
          <p className="mt-3 text-base text-slate-600 leading-relaxed">
            Practice mental rotation, working memory 2-back recall, and rapid quantitative
            arithmetic between full cognitive benchmarks.
          </p>
          {!hasFullAccess && (
            <div className="mt-5 p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <Lock className="w-4 h-4 text-blue-700 shrink-0" />
                <span>
                  Preview drills are playable now. Premium Membership saves progress history and
                  unlocks Executive Sprint assessments.
                </span>
              </div>
              <Link
                href="/pricing"
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
              >
                Upgrade to Premium
              </Link>
            </div>
          )}
        </div>
        <div className="lg:col-span-5">
          <div className="rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 aspect-[4/3]">
            <img
              src="/src/assets/images/cognitive_training_visual_1796057074856.jpg"
              alt="Minimalist matte white and cobalt aluminum geometric spatial polyhedra on cool stone desk"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </div>

      {mode === 'menu' && (
        <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
            <div>
              <div className="font-mono text-xs text-blue-700 font-semibold">01 · Working Memory</div>
              <h2 className="mt-2 font-display font-bold text-lg text-slate-900">
                2-Back Symbol Recall
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Determine whether each incoming letter matches the symbol presented exactly two
                steps earlier.
              </p>
            </div>
            <button
              type="button"
              onClick={() => startDrill('nback')}
              className="mt-6 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              <Play className="w-4 h-4" />
              <span>Start 8-Round Drill</span>
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
            <div>
              <div className="font-mono text-xs text-blue-700 font-semibold">02 · Spatial Agility</div>
              <h2 className="mt-2 font-display font-bold text-lg text-slate-900">
                90° Grid Mental Rotation
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Mentally rotate live-generated 3×3 dot configurations 90° clockwise and select the
                exact match.
              </p>
            </div>
            <button
              type="button"
              onClick={() => startDrill('spatial')}
              className="mt-6 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              <Play className="w-4 h-4" />
              <span>Start 8-Round Drill</span>
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
            <div>
              <div className="font-mono text-xs text-blue-700 font-semibold">03 · Quantitative Fluency</div>
              <h2 className="mt-2 font-display font-bold text-lg text-slate-900">
                Rapid Mental Arithmetic
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Sharpen speed and accuracy across rapid addition, subtraction, and multiplication
                sets.
              </p>
            </div>
            <button
              type="button"
              onClick={() => startDrill('arithmetic')}
              className="mt-6 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              <Play className="w-4 h-4" />
              <span>Start 8-Round Drill</span>
            </button>
          </div>
        </div>
      )}

      {mode !== 'menu' && (
        <div className="mt-10 max-w-2xl mx-auto bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
          {finished ? (
            <div className="text-center py-4">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
              <h2 className="mt-3 font-display font-bold text-2xl text-slate-900">
                Drill Complete
              </h2>
              <p className="mt-2 font-mono text-lg text-blue-700 font-semibold tabular-nums">
                {correctCount} / {TOTAL_ROUNDS} Correct ({Math.round((correctCount / TOTAL_ROUNDS) * 100)}%)
              </p>
              {savedNote && <p className="mt-2 text-xs text-emerald-700">{savedNote}</p>}
              <div className="mt-6 flex justify-center gap-3">
                <button
                  type="button"
                  onClick={() => startDrill(mode)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Play Again</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('menu')}
                  className="px-5 py-2.5 text-sm font-semibold text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  All Drills
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs text-slate-500 pb-4 border-b border-slate-200">
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  Round {roundNum} / {TOTAL_ROUNDS}
                </span>
                <button
                  type="button"
                  onClick={() => setMode('menu')}
                  className="text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Exit Drill
                </button>
              </div>

              {mode === 'arithmetic' && (
                <div className="py-6 text-center">
                  <div className="font-mono text-3xl font-bold text-slate-900">
                    {arithRound.prompt}
                  </div>
                  <div className="mt-8 grid grid-cols-2 gap-3">
                    {arithRound.choices.map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => handleAnswer(val === arithRound.answer, 'mental_arithmetic')}
                        className="py-4 px-5 font-mono text-lg font-semibold text-slate-900 border border-slate-200 hover:border-blue-600 hover:bg-blue-50 rounded-xl cursor-pointer"
                      >
                        {val}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {mode === 'spatial' && (
                <div className="py-4 text-center">
                  <p className="text-sm font-medium text-slate-700">
                    Select the 90° clockwise rotation of this pattern:
                  </p>
                  <div className="mt-4 flex justify-center">
                    <VisualPuzzleSvg
                      spec={{
                        type: 'grid_cell',
                        cell: { shape: 'grid3', dots: spatialRound.original, color: '#1D4ED8' },
                      }}
                    />
                  </div>
                  <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {spatialRound.options.map((opt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleAnswer(opt.isCorrect, 'spatial_rotation')}
                        className="p-3 border border-slate-200 hover:border-blue-600 hover:bg-blue-50 rounded-xl flex justify-center cursor-pointer"
                      >
                        <VisualPuzzleSvg
                          spec={{
                            type: 'option_cell',
                            cell: { shape: 'grid3', dots: opt.dots, color: '#1D4ED8' },
                          }}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {mode === 'nback' && (
                <div className="py-6 text-center">
                  <p className="text-xs text-slate-500">
                    Recent stream: {nbackSeq.slice(0, nbackIdx).join(' → ')} → ?
                  </p>
                  <div className="mt-4 font-mono text-6xl font-bold text-blue-700">
                    {nbackSeq[nbackIdx]}
                  </div>
                  <p className="mt-3 text-sm text-slate-600">
                    Does <strong>{nbackSeq[nbackIdx]}</strong> match the letter shown 2 positions ago?
                  </p>
                  <div className="mt-7 grid grid-cols-2 gap-4">
                    <button
                      type="button"
                      onClick={() =>
                        handleAnswer(nbackSeq[nbackIdx] === nbackSeq[nbackIdx - 2], 'n_back_memory')
                      }
                      className="py-3.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-xl cursor-pointer"
                    >
                      Yes — Matches 2-Back
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleAnswer(nbackSeq[nbackIdx] !== nbackSeq[nbackIdx - 2], 'n_back_memory')
                      }
                      className="py-3.5 text-sm font-semibold text-slate-800 border border-slate-300 hover:bg-slate-50 rounded-xl cursor-pointer"
                    >
                      No — Different
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
