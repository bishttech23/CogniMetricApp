import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  answerOptions,
  assessmentSessions,
  cognitiveProfiles,
  normTables,
  questions,
  rawScores,
  standardizedScores,
  userAnswers,
  userProfiles,
} from '../db/schema.ts';

export const COGNITIVE_DOMAINS = [
  'pattern',
  'logical',
  'numerical',
  'spatial',
  'verbal',
  'memory',
] as const;

export type CognitiveDomain = (typeof COGNITIVE_DOMAINS)[number];

export const DOMAIN_LABELS: Record<CognitiveDomain, string> = {
  pattern: 'Pattern Recognition',
  logical: 'Logical Reasoning',
  numerical: 'Numerical Reasoning',
  spatial: 'Spatial Reasoning',
  verbal: 'Verbal Reasoning',
  memory: 'Working Memory',
};

// Standard normal CDF approximation (Abramowitz & Stegun 7.1.26)
function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const prob =
    d *
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - prob : prob;
}

function getInterpretationBand(score: number): string {
  if (score >= 130) return 'Very High Performance Band';
  if (score >= 120) return 'High Performance Band';
  if (score >= 110) return 'High Average Band';
  if (score >= 90) return 'Average Performance Band';
  if (score >= 80) return 'Low Average Band';
  return 'Foundational Performance Band';
}

function getDomainStrength(pct: number): { level: string; summary: (domain: CognitiveDomain) => string } {
  if (pct >= 82) {
    return {
      level: 'Strong',
      summary: (d) =>
        `Consistently accurate performance on higher-complexity ${DOMAIN_LABELS[d].toLowerCase()} items, indicating strong fluency in this reasoning domain.`,
    };
  }
  if (pct >= 65) {
    return {
      level: 'Above Average',
      summary: (d) =>
        `Solid grasp of structured ${DOMAIN_LABELS[d].toLowerCase()} tasks with minor variance on the most complex multi-rule items.`,
    };
  }
  if (pct >= 45) {
    return {
      level: 'Balanced',
      summary: (d) =>
        `Steady foundational competence in ${DOMAIN_LABELS[d].toLowerCase()}; targeted practice with progressive time pressure can sharpen consistency.`,
    };
  }
  return {
    level: 'Developing',
    summary: (d) =>
      `Primary growth opportunity identified in ${DOMAIN_LABELS[d].toLowerCase()}; structured step-by-step drills are recommended to build familiarity with multi-step rules.`,
  };
}

export async function scoreAssessmentSession(sessionId: number) {
  try {
    const [session] = await db
      .select()
      .from(assessmentSessions)
      .where(eq(assessmentSessions.id, sessionId))
      .limit(1);

    if (!session) {
      throw new Error('Assessment session not found.');
    }

    const versionQuestions = await db
      .select()
      .from(questions)
      .where(
        and(
          eq(questions.assessmentVersionId, session.assessmentVersionId),
          eq(questions.isActive, true)
        )
      );

    const allOptions = await db.select().from(answerOptions);
    const correctOptionByQuestion = new Map<number, number>();
    for (const opt of allOptions) {
      if (opt.isCorrect) {
        correctOptionByQuestion.set(opt.questionId, opt.id);
      }
    }

    const sessionAnswers = await db
      .select()
      .from(userAnswers)
      .where(eq(userAnswers.sessionId, sessionId));

    const answerByQuestionId = new Map(sessionAnswers.map((a) => [a.questionId, a]));

    let correctCount = 0;
    let incorrectCount = 0;
    let unansweredCount = 0;
    let weightedRawScore = 0;
    let maxWeightedScore = 0;

    const domainAgg: Record<
      string,
      { correct: number; total: number; weighted: number; maxWeighted: number }
    > = {};

    for (const q of versionQuestions) {
      const qWeight = Number(q.weight) || 1;
      maxWeightedScore += qWeight;
      if (!domainAgg[q.category]) {
        domainAgg[q.category] = { correct: 0, total: 0, weighted: 0, maxWeighted: 0 };
      }
      domainAgg[q.category].total += 1;
      domainAgg[q.category].maxWeighted += qWeight;

      const ans = answerByQuestionId.get(q.id);
      const correctOptId = correctOptionByQuestion.get(q.id);
      if (!ans || !ans.selectedOptionId) {
        unansweredCount += 1;
      } else {
        const isRight = ans.selectedOptionId === correctOptId;
        if (ans.isCorrect !== isRight) {
          await db
            .update(userAnswers)
            .set({ isCorrect: isRight })
            .where(eq(userAnswers.id, ans.id));
        }
        if (isRight) {
          correctCount += 1;
          weightedRawScore += qWeight;
          domainAgg[q.category].correct += 1;
          domainAgg[q.category].weighted += qWeight;
        } else {
          incorrectCount += 1;
        }
      }
    }

    const totalQuestions = versionQuestions.length;
    const accuracyPct = totalQuestions > 0 ? Number(((correctCount / totalQuestions) * 100).toFixed(1)) : 0;

    // Persist raw_scores (upsert)
    const [rawScoreRec] = await db
      .insert(rawScores)
      .values({
        sessionId,
        totalQuestions,
        correctCount,
        incorrectCount,
        unansweredCount,
        weightedRawScore: Number(weightedRawScore.toFixed(2)),
        maxWeightedScore: Number(maxWeightedScore.toFixed(2)),
        accuracyPct,
      })
      .onConflictDoUpdate({
        target: rawScores.sessionId,
        set: {
          totalQuestions,
          correctCount,
          incorrectCount,
          unansweredCount,
          weightedRawScore: Number(weightedRawScore.toFixed(2)),
          maxWeightedScore: Number(maxWeightedScore.toFixed(2)),
          accuracyPct,
          calculatedAt: new Date(),
        },
      })
      .returning();

    // Resolve user's age if available for age-stratified norm lookup
    let userAge: number | null = null;
    if (session.userId) {
      const [profile] = await db
        .select()
        .from(userProfiles)
        .where(eq(userProfiles.userId, session.userId))
        .limit(1);
      if (profile?.birthYear) {
        const computedAge = new Date().getFullYear() - profile.birthYear;
        if (computedAge >= 18 && computedAge <= 110) {
          userAge = computedAge;
        }
      }
    }

    // Lookup matching norm table (prefer validated tables first, then age match)
    const candidateNorms = await db
      .select()
      .from(normTables)
      .where(eq(normTables.assessmentVersionId, session.assessmentVersionId))
      .orderBy(desc(normTables.isValidated), desc(normTables.createdAt));

    let chosenNorm = candidateNorms.find(
      (n) => userAge !== null && userAge >= n.ageGroupMin && userAge <= n.ageGroupMax
    );
    if (!chosenNorm) {
      chosenNorm = candidateNorms[0];
    }

    // Compute provisional or validated index score
    const scaleMean = 100;
    const scaleSd = 15;
    const normMean = chosenNorm ? chosenNorm.meanRaw : maxWeightedScore * 0.55;
    const normSd = chosenNorm && chosenNorm.sdRaw > 0 ? chosenNorm.sdRaw : Math.max(maxWeightedScore * 0.17, 1);
    const zScore = (weightedRawScore - normMean) / normSd;
    const rawScaled = Math.round(scaleMean + zScore * scaleSd);
    const estimatedIndexScore = Math.max(65, Math.min(145, rawScaled));
    const percentile = Number(Math.max(1, Math.min(99.5, normalCdf(zScore) * 100)).toFixed(1));

    const isClinicallyValidated = Boolean(chosenNorm?.isValidated);
    const scoreLabel = isClinicallyValidated
      ? 'Standardized IQ Score'
      : 'Estimated Cognitive Performance Index (Experimental)';
    const referencePopulation = chosenNorm
      ? chosenNorm.referencePopulation
      : 'Provisional Calibration Model (Not Yet Clinically Normed to General Population)';

    const methodologySummary = isClinicallyValidated
      ? `Computed using difficulty-weighted item scoring calibrated against validated norm table "${chosenNorm!.versionName}" (n=${chosenNorm!.sampleSize.toLocaleString()}, mean=${scaleMean}, SD=${scaleSd}).`
      : `Computed using difficulty-weighted raw scoring (${weightedRawScore.toFixed(1)} / ${maxWeightedScore.toFixed(1)}) mapped onto a conventional 100-mean / 15-SD reference curve. Because large-scale stratified population norming has not yet been imported for this version, this figure is an experimental cognitive performance indicator rather than a clinically validated IQ score.`;

    const [stdScoreRec] = await db
      .insert(standardizedScores)
      .values({
        sessionId,
        normTableId: chosenNorm?.id ?? null,
        scoreLabel,
        estimatedIndexScore,
        scaleMean,
        scaleSd,
        percentile,
        referencePopulation,
        interpretationBand: getInterpretationBand(estimatedIndexScore),
        isClinicallyValidated,
        methodologySummary,
      })
      .onConflictDoUpdate({
        target: standardizedScores.sessionId,
        set: {
          normTableId: chosenNorm?.id ?? null,
          scoreLabel,
          estimatedIndexScore,
          scaleMean,
          scaleSd,
          percentile,
          referencePopulation,
          interpretationBand: getInterpretationBand(estimatedIndexScore),
          isClinicallyValidated,
          methodologySummary,
          calculatedAt: new Date(),
        },
      })
      .returning();

    // Rebuild cognitive profiles for this session
    await db.delete(cognitiveProfiles).where(eq(cognitiveProfiles.sessionId, sessionId));

    const profileRows = [];
    for (const [domain, stats] of Object.entries(domainAgg)) {
      const pct = stats.maxWeighted > 0 ? Number(((stats.weighted / stats.maxWeighted) * 100).toFixed(1)) : 0;
      const domainZ = (pct - 55) / 18;
      const domainIndex = Math.max(70, Math.min(145, Math.round(100 + domainZ * 15)));
      const strength = getDomainStrength(pct);
      const typedDomain = (COGNITIVE_DOMAINS.includes(domain as CognitiveDomain)
        ? domain
        : 'logical') as CognitiveDomain;

      profileRows.push({
        sessionId,
        domain,
        correctCount: stats.correct,
        totalCount: stats.total,
        weightedScore: Number(stats.weighted.toFixed(2)),
        maxWeightedScore: Number(stats.maxWeighted.toFixed(2)),
        domainScorePct: pct,
        domainIndex,
        strengthLevel: strength.level,
        summaryText: strength.summary(typedDomain),
      });
    }

    const insertedProfiles =
      profileRows.length > 0
        ? await db.insert(cognitiveProfiles).values(profileRows).returning()
        : [];

    return {
      rawScore: rawScoreRec,
      standardizedScore: stdScoreRec,
      cognitiveProfiles: insertedProfiles,
    };
  } catch (error) {
    console.error('Scoring engine failure:', error);
    throw new Error('Failed to score assessment session.', { cause: error });
  }
}
