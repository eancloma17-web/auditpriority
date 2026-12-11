import {
  MAX_BUDGET_HOURS,
  MAX_RECORDS,
  MIN_BUDGET_HOURS,
  type AwardRecord,
  type OptimizerCandidate,
  type OptimizerResult,
  type ReviewAction,
  type ScoreRow,
} from './types';

export type ScoreTuple = [action: ReviewAction, points: number, hours: number];

/**
 * Exact centavo scoring rule comparing award and ABC before any rounding.
 */
export function scoreCentavos(award: number, abc: number): ScoreTuple {
  if (![award, abc].every((n) => Number.isSafeInteger(n) && n > 0)) {
    throw new Error('Invalid centavos: award and ABC must be positive safe integers.');
  }
  if (award > abc) {
    return ['VERIFY_DATA', 0, 0];
  }
  const a = 100n * BigInt(award);
  const b = BigInt(abc);
  if (a >= 98n * b) {
    return ['DETAILED_CHECK', 6, 4];
  }
  if (a >= 95n * b) {
    return ['DESK_CHECK', 4, 2];
  }
  return ['MONITOR', 0, 0];
}

export function reasonForAction(action: ReviewAction): string {
  switch (action) {
    case 'VERIFY_DATA':
      return 'Award exceeds ABC (>100% at exact centavos); verify award/lot scope before scheduling.';
    case 'DETAILED_CHECK':
      return 'Award is 98%–100% of ABC; detailed verification of amounts and procurement scope (6 pts, 4 h).';
    case 'DESK_CHECK':
      return 'Award is 95% to below 98% of ABC; desk check of published notice and amounts (4 pts, 2 h).';
    case 'MONITOR':
      return 'Award is below 95% of ABC; retain for routine monitoring (0 pts, 0 h).';
  }
}

export function scoreAwardRecord(record: AwardRecord): ScoreRow {
  const [action, points, hours] = scoreCentavos(record.award, record.abc);
  const ratioPercent = (record.award / record.abc) * 100;
  return {
    id: record.id,
    refNo: record.refNo,
    agency: record.agency,
    supplier: record.supplier,
    abc: record.abc,
    award: record.award,
    date: record.date,
    sourceRef: record.sourceRef,
    action,
    points,
    hours,
    reason: reasonForAction(action),
    ratioPercent,
  };
}

/**
 * Exact 0-1 integer dynamic programming optimizer.
 * Maximizes summed priority points within a whole-hour budget (0..200).
 * Tie-breaking: fewer hours used first, then deterministic ascending ID order.
 */
export function optimize(
  rows: readonly OptimizerCandidate[],
  budget: number,
): OptimizerResult {
  if (
    !Number.isInteger(budget) ||
    budget < MIN_BUDGET_HOURS ||
    budget > MAX_BUDGET_HOURS ||
    rows.length > MAX_RECORDS
  ) {
    throw new Error('Invalid budget or candidate count');
  }

  const items = [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const seen = new Set<string>();
  const best = new Int32Array(budget + 1).fill(-1);
  best[0] = 0;
  const take = items.map(() => new Uint8Array(budget + 1));

  items.forEach((c, i) => {
    if (
      !c.id.trim() ||
      seen.has(c.id) ||
      !Number.isSafeInteger(c.hours) ||
      c.hours <= 0 ||
      !Number.isInteger(c.points) ||
      c.points <= 0 ||
      c.points > 100
    ) {
      throw new Error('Invalid candidate');
    }
    seen.add(c.id);

    for (let h = budget; h >= c.hours; h--) {
      const p = best[h - c.hours];
      if (p >= 0 && p + c.points > best[h]) {
        best[h] = p + c.points;
        take[i][h] = 1;
      }
    }
  });

  let h = 0;
  for (let j = 1; j <= budget; j++) {
    if (best[j] > best[h]) {
      h = j;
    }
  }

  const hoursUsed = h;
  const totalPoints = best[h];
  const selectedIds: string[] = [];

  for (let i = items.length - 1; i >= 0; i--) {
    if (take[i][h]) {
      selectedIds.push(items[i].id);
      h -= items[i].hours;
    }
  }

  return {
    hoursUsed,
    totalPoints,
    selectedIds: selectedIds.reverse(),
  };
}

export function computeCoveragePercent(
  totalPoints: number,
  eligiblePoints: number,
): number | null {
  if (eligiblePoints <= 0) {
    return null;
  }
  return (totalPoints / eligiblePoints) * 100;
}

export interface FrontierPoint {
  budget: number;
  hoursUsed: number;
  totalPoints: number;
  selectedCount: number;
}

/**
 * Evaluates the exact DP optimizer across budgets 0..maxBudget so the Optimizer screen
 * can plot the exact points-vs-hours frontier using the single canonical optimizer.
 */
export function computeBudgetFrontier(
  candidates: readonly OptimizerCandidate[],
  maxBudget: number,
): FrontierPoint[] {
  const cappedMax = Math.min(Math.max(0, Math.floor(maxBudget)), MAX_BUDGET_HOURS);
  const points: FrontierPoint[] = [];
  for (let b = 0; b <= cappedMax; b++) {
    const res = optimize(candidates, b);
    points.push({
      budget: b,
      hoursUsed: res.hoursUsed,
      totalPoints: res.totalPoints,
      selectedCount: res.selectedIds.length,
    });
  }
  return points;
}
