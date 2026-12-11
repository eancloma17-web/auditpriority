import { assertAuthorizedRole } from './auth';
import { previewCsvImport, validateAwardDraft, type AwardInputDraft } from './csv';
import { SYNTHETIC_FIXTURE_CSV, SYNTHETIC_FIXTURE_LABEL } from './fixture';
import { computeCoveragePercent, optimize, scoreAwardRecord } from './optimizer';
import { defaultDb, ensureInitialState, type AuditPriorityDB } from './schema';
import {
  MAX_BUDGET_HOURS,
  MAX_RECORDS,
  MIN_BUDGET_HOURS,
  REVIEW_DISCLAIMER,
  RULE_VERSION,
  type AwardRecord,
  type DatasetKind,
  type PipelineProgress,
  type PipelineStateRecord,
  type PlanDisposition,
  type PlanRecord,
  type PlanRow,
  type RecommendationStatus,
  type RecommendationsSummary,
  type ReportSnapshot,
  type ScoreRunRecord,
} from './types';

function createSnapshotId(prefix: string): string {
  const short = globalThis.crypto.randomUUID().slice(0, 8);
  return `${prefix}-${Date.now()}-${short}`;
}

export async function getPipelineState(
  db: AuditPriorityDB = defaultDb,
): Promise<PipelineStateRecord> {
  return ensureInitialState(db);
}

export async function listAwards(db: AuditPriorityDB = defaultDb): Promise<AwardRecord[]> {
  const rows = await db.awards.toArray();
  return rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export async function listRuns(db: AuditPriorityDB = defaultDb): Promise<ScoreRunRecord[]> {
  const rows = await db.runs.orderBy('at').reverse().toArray();
  return rows;
}

export async function listPlans(db: AuditPriorityDB = defaultDb): Promise<PlanRecord[]> {
  const rows = await db.plans.orderBy('at').reverse().toArray();
  return rows;
}

export async function getActiveRun(
  db: AuditPriorityDB = defaultDb,
): Promise<ScoreRunRecord | null> {
  const state = await ensureInitialState(db);
  if (!state.scoreId) {
    return null;
  }
  return (await db.runs.get(state.scoreId)) ?? null;
}

export async function getActivePlan(
  db: AuditPriorityDB = defaultDb,
): Promise<PlanRecord | null> {
  const state = await ensureInitialState(db);
  if (!state.planId) {
    return null;
  }
  return (await db.plans.get(state.planId)) ?? null;
}

/**
 * Computes navigation and pipeline readiness for all 5 steps.
 */
export async function progress(
  db: AuditPriorityDB = defaultDb,
): Promise<PipelineProgress> {
  const [state, awardCount, planCount] = await Promise.all([
    ensureInitialState(db),
    db.awards.count(),
    db.plans.count(),
  ]);

  const activeRun = state.scoreId ? await db.runs.get(state.scoreId) : undefined;
  const activePlan = state.planId ? await db.plans.get(state.planId) : undefined;

  const hasData = awardCount > 0;
  const scoringReady = Boolean(
    hasData && activeRun && activeRun.revision === state.revision,
  );
  const planReady = Boolean(
    scoringReady && activePlan && activePlan.revision === state.revision,
  );

  let staleReason: string | null = null;
  if (hasData && !scoringReady && state.revision > 0) {
    staleReason =
      planCount > 0
        ? `Dataset changed (revision r${state.revision}). Rescoring is required before generating a new plan; earlier saved reports remain readable.`
        : `Dataset loaded at revision r${state.revision}. Run Scoring to evaluate award thresholds before optimization.`;
  }

  return {
    revision: state.revision,
    awardCount,
    datasetKind: state.datasetKind,
    datasetLabel: state.datasetLabel,
    scoreId: scoringReady ? state.scoreId : null,
    planId: planReady ? state.planId : null,
    hasHistoricalPlans: planCount > 0,
    steps: {
      data: hasData ? 'ready' : 'pending',
      scoring: !hasData ? 'blocked' : scoringReady ? 'ready' : state.revision > 1 ? 'stale' : 'pending',
      optimizer: !scoringReady ? (hasData && state.revision > 1 ? 'stale' : 'blocked') : planReady ? 'ready' : 'pending',
      recommendations: planReady ? 'ready' : planCount > 0 ? 'stale' : 'blocked',
      reports: planReady || planCount > 0 ? 'ready' : 'blocked',
    },
    staleReason,
  };
}

/**
 * Step 1 (Data): Atomically imports validated CSV rows.
 * Rejects duplicates, invalid batches, or mixing synthetic and real datasets without mutating DB state.
 * Increments revision and clears active pointers ONLY upon committed mutation.
 */
export async function importCsvBatch(
  sessionUserId: string | null | undefined,
  params: {
    csvText: string;
    mode: 'replace' | 'append';
    datasetKind: DatasetKind;
    datasetLabel: string;
  },
  db: AuditPriorityDB = defaultDb,
): Promise<{ importedCount: number; revision: number }> {
  await assertAuthorizedRole(sessionUserId, ['Planner'], 'import procurement awards', db);

  const currentState = await ensureInitialState(db);
  const existingAwards = await db.awards.toArray();

  if (
    params.mode === 'append' &&
    existingAwards.length > 0 &&
    currentState.datasetKind !== null &&
    currentState.datasetKind !== params.datasetKind
  ) {
    throw new Error(
      `Cannot mix ${params.datasetKind} rows into an active ${currentState.datasetKind} dataset. Use "Replace dataset" to keep synthetic and real runs separate.`,
    );
  }

  const existingIds = new Set(existingAwards.map((a) => a.id));
  const preview = previewCsvImport(params.csvText, {
    existingIds,
    mode: params.mode,
  });

  if (!preview.canCommit) {
    const firstIssue = preview.headerError ?? preview.issues[0]?.message ?? 'CSV validation failed.';
    throw new Error(`Atomic import rejected (${preview.issues.length || 1} issue(s)): ${firstIssue}`);
  }

  let nextRevision = currentState.revision;

  await db.transaction('rw', db.awards, db.state, async () => {
    const txState = await ensureInitialState(db);
    if (params.mode === 'replace') {
      await db.awards.clear();
      await db.awards.bulkAdd(preview.validRows);
    } else {
      const currentCount = await db.awards.count();
      if (currentCount + preview.validRows.length > MAX_RECORDS) {
        throw new Error(`Exceeds maximum limit of ${MAX_RECORDS} records.`);
      }
      await db.awards.bulkAdd(preview.validRows);
    }

    nextRevision = txState.revision + 1;
    await db.state.put({
      id: 'current',
      revision: nextRevision,
      scoreId: null,
      planId: null,
      datasetKind: params.datasetKind,
      datasetLabel: params.datasetLabel.trim() || (params.datasetKind === 'synthetic' ? SYNTHETIC_FIXTURE_LABEL : 'Uploaded Real Procurement CSV'),
    });
  });

  return { importedCount: preview.validRows.length, revision: nextRevision };
}

export async function loadSyntheticFixture(
  sessionUserId: string | null | undefined,
  db: AuditPriorityDB = defaultDb,
): Promise<{ importedCount: number; revision: number }> {
  return importCsvBatch(
    sessionUserId,
    {
      csvText: SYNTHETIC_FIXTURE_CSV,
      mode: 'replace',
      datasetKind: 'synthetic',
      datasetLabel: SYNTHETIC_FIXTURE_LABEL,
    },
    db,
  );
}

/**
 * Step 1 (Data): Creates or updates one award record manually.
 * Increments revision and clears active score/plan pointers ONLY after committed mutation.
 */
export async function upsertAward(
  sessionUserId: string | null | undefined,
  draft: AwardInputDraft,
  options: {
    originalId?: string | null;
    datasetKindIfEmpty?: DatasetKind;
    datasetLabelIfEmpty?: string;
  } = {},
  db: AuditPriorityDB = defaultDb,
): Promise<{ record: AwardRecord; revision: number }> {
  await assertAuthorizedRole(sessionUserId, ['Planner'], 'create or edit award records', db);

  const validated = validateAwardDraft(draft, 1);
  if (!validated.record || validated.errors.length > 0) {
    throw new Error(validated.errors.map((e) => e.message).join(' '));
  }
  const record = validated.record;
  const originalId = options.originalId ?? null;

  let nextRevision = 0;

  await db.transaction('rw', db.awards, db.state, async () => {
    const txState = await ensureInitialState(db);
    const existingWithTargetId = await db.awards.get(record.id);

    if (originalId === null) {
      if (existingWithTargetId) {
        throw new Error(`Award ID "${record.id}" already exists. IDs must be unique.`);
      }
      const total = await db.awards.count();
      if (total + 1 > MAX_RECORDS) {
        throw new Error(`Maximum limit of ${MAX_RECORDS} records reached.`);
      }
      await db.awards.add(record);
    } else {
      const existingOriginal = await db.awards.get(originalId);
      if (!existingOriginal) {
        throw new Error(`Award ID "${originalId}" was not found.`);
      }
      if (originalId !== record.id) {
        if (existingWithTargetId) {
          throw new Error(`Cannot rename to "${record.id}" because that ID already exists.`);
        }
        await db.awards.delete(originalId);
        await db.awards.add(record);
      } else {
        await db.awards.put(record);
      }
    }

    nextRevision = txState.revision + 1;
    const datasetKind: DatasetKind = txState.datasetKind ?? options.datasetKindIfEmpty ?? 'real';
    const datasetLabel =
      txState.datasetLabel ||
      options.datasetLabelIfEmpty ||
      (datasetKind === 'synthetic' ? 'Synthetic Manual Dataset' : 'Manual Procurement Dataset');

    await db.state.put({
      id: 'current',
      revision: nextRevision,
      scoreId: null,
      planId: null,
      datasetKind,
      datasetLabel,
    });
  });

  return { record, revision: nextRevision };
}

/**
 * Step 1 (Data): Deletes one award record and invalidates active score/plan pointers.
 */
export async function deleteAward(
  sessionUserId: string | null | undefined,
  awardId: string,
  db: AuditPriorityDB = defaultDb,
): Promise<{ revision: number }> {
  await assertAuthorizedRole(sessionUserId, ['Planner'], 'delete award records', db);

  let nextRevision = 0;

  await db.transaction('rw', db.awards, db.state, async () => {
    const existing = await db.awards.get(awardId);
    if (!existing) {
      throw new Error(`Award ID "${awardId}" not found.`);
    }
    const txState = await ensureInitialState(db);
    await db.awards.delete(awardId);
    const remaining = await db.awards.count();

    nextRevision = txState.revision + 1;
    await db.state.put({
      id: 'current',
      revision: nextRevision,
      scoreId: null,
      planId: null,
      datasetKind: remaining === 0 ? null : txState.datasetKind,
      datasetLabel: remaining === 0 ? '' : txState.datasetLabel,
    });
  });

  return { revision: nextRevision };
}

/**
 * Step 1 (Data): Clears current working dataset while preserving historical runs & plans.
 */
export async function clearAwardsDataset(
  sessionUserId: string | null | undefined,
  db: AuditPriorityDB = defaultDb,
): Promise<{ revision: number }> {
  await assertAuthorizedRole(sessionUserId, ['Planner'], 'clear the current dataset', db);

  let nextRevision = 0;
  await db.transaction('rw', db.awards, db.state, async () => {
    const txState = await ensureInitialState(db);
    await db.awards.clear();
    nextRevision = txState.revision + 1;
    await db.state.put({
      id: 'current',
      revision: nextRevision,
      scoreId: null,
      planId: null,
      datasetKind: null,
      datasetLabel: '',
    });
  });
  return { revision: nextRevision };
}

/**
 * Step 2 (Scoring): Scores all current awards using exact centavo thresholds and saves an immutable run snapshot.
 */
export async function runScoring(
  sessionUserId: string | null | undefined,
  db: AuditPriorityDB = defaultDb,
): Promise<ScoreRunRecord> {
  await assertAuthorizedRole(sessionUserId, ['Planner'], 'run scoring', db);

  const awards = await listAwards(db);
  if (awards.length === 0) {
    throw new Error('Cannot run scoring: load at least one award record first.');
  }

  const state = await ensureInitialState(db);
  const scores = awards.map(scoreAwardRecord);

  const run: ScoreRunRecord = {
    id: createSnapshotId('run'),
    revision: state.revision,
    ruleVersion: RULE_VERSION,
    at: new Date().toISOString(),
    datasetKind: state.datasetKind ?? 'real',
    datasetLabel: state.datasetLabel || 'Procurement Dataset',
    scores,
  };

  await db.transaction('rw', db.runs, db.state, async () => {
    await db.runs.add(run);
    await db.state.put({
      ...state,
      scoreId: run.id,
      planId: null,
    });
  });

  return run;
}

/**
 * Step 3 (Optimizer): Generates and saves a plan from the active score run and whole-hour budget (0..200).
 * Budget changes reuse the current score run without requiring rescoring.
 * Blocks optimization if the active score run is missing or stale.
 */
export async function generatePlan(
  sessionUserId: string | null | undefined,
  budget: number,
  db: AuditPriorityDB = defaultDb,
): Promise<PlanRecord> {
  await assertAuthorizedRole(sessionUserId, ['Planner'], 'generate an optimized review plan', db);

  if (!Number.isInteger(budget) || budget < MIN_BUDGET_HOURS || budget > MAX_BUDGET_HOURS) {
    throw new Error(
      `Budget must be a whole number of hours between ${MIN_BUDGET_HOURS} and ${MAX_BUDGET_HOURS}.`,
    );
  }

  const state = await ensureInitialState(db);
  if (!state.scoreId) {
    throw new Error('Scoring is stale or has not been run for the current dataset revision. Run Scoring first.');
  }

  const run = await db.runs.get(state.scoreId);
  if (!run || run.revision !== state.revision) {
    throw new Error('Active score run does not match the current dataset revision. Rescoring is required.');
  }

  const eligibleScores = run.scores.filter((s) => s.points > 0 && s.hours > 0);
  const candidates = eligibleScores.map((s) => ({
    id: s.id,
    points: s.points,
    hours: s.hours,
  }));

  const optResult = optimize(candidates, budget);
  const selectedSet = new Set(optResult.selectedIds);
  const eligiblePoints = eligibleScores.reduce((sum, s) => sum + s.points, 0);
  const coveragePercent = computeCoveragePercent(optResult.totalPoints, eligiblePoints);

  const rows: PlanRow[] = run.scores.map((scoreRow) => {
    const isSelected = selectedSet.has(scoreRow.id);
    let disposition: PlanDisposition;
    if (scoreRow.action === 'VERIFY_DATA') {
      disposition = 'VERIFY_DATA';
    } else if (scoreRow.action === 'MONITOR') {
      disposition = 'MONITOR';
    } else if (isSelected) {
      disposition = 'SELECTED';
    } else {
      disposition = 'DEFERRED';
    }

    return {
      ...scoreRow,
      selected: isSelected,
      disposition,
      status: isSelected ? 'Proposed' : null,
    };
  });

  const plan: PlanRecord = {
    id: createSnapshotId('plan'),
    runId: run.id,
    revision: run.revision,
    budget,
    at: new Date().toISOString(),
    hoursUsed: optResult.hoursUsed,
    totalPoints: optResult.totalPoints,
    eligiblePoints,
    coveragePercent,
    ruleVersion: run.ruleVersion,
    datasetKind: run.datasetKind,
    datasetLabel: run.datasetLabel,
    rows,
  };

  await db.transaction('rw', db.plans, db.state, async () => {
    await db.plans.add(plan);
    await db.state.put({
      ...state,
      planId: plan.id,
    });
  });

  return plan;
}

/**
 * Step 4 (Recommendations): Reads a saved plan and groups rows into Selected, Deferred, Monitor, and Verify Data.
 */
export async function recommendations(
  planId: string,
  db: AuditPriorityDB = defaultDb,
): Promise<RecommendationsSummary> {
  const [plan, state] = await Promise.all([db.plans.get(planId), ensureInitialState(db)]);
  if (!plan) {
    throw new Error(`Plan "${planId}" was not found.`);
  }

  return {
    plan,
    isActivePlan: state.planId === plan.id,
    selected: plan.rows.filter((r) => r.disposition === 'SELECTED'),
    deferred: plan.rows.filter((r) => r.disposition === 'DEFERRED'),
    monitor: plan.rows.filter((r) => r.disposition === 'MONITOR'),
    verify: plan.rows.filter((r) => r.disposition === 'VERIFY_DATA'),
  };
}

export function allowedNextStatuses(
  current: RecommendationStatus | null,
): RecommendationStatus[] {
  switch (current) {
    case 'Proposed':
      return ['Accepted', 'Rejected'];
    case 'Accepted':
      return ['Completed'];
    default:
      return [];
  }
}

/**
 * Step 4 (Recommendations): Updates review status for a selected item on the ACTIVE plan only.
 * Permitted transitions: Proposed -> Accepted | Rejected, and Accepted -> Completed.
 */
export async function updateRecommendationStatus(
  sessionUserId: string | null | undefined,
  planId: string,
  awardId: string,
  nextStatus: RecommendationStatus,
  db: AuditPriorityDB = defaultDb,
): Promise<PlanRecord> {
  await assertAuthorizedRole(sessionUserId, ['Planner'], 'update recommendation review status', db);

  let updatedPlan: PlanRecord | null = null;

  await db.transaction('rw', db.plans, db.state, async () => {
    const state = await ensureInitialState(db);
    if (state.planId !== planId) {
      throw new Error('Historical plans are read-only. Status updates are only permitted on the active plan.');
    }

    const plan = await db.plans.get(planId);
    if (!plan) {
      throw new Error(`Plan "${planId}" was not found.`);
    }

    const idx = plan.rows.findIndex((r) => r.id === awardId);
    if (idx === -1) {
      throw new Error(`Award "${awardId}" was not found in plan "${planId}".`);
    }

    const targetRow = plan.rows[idx];
    if (!targetRow.selected || targetRow.disposition !== 'SELECTED') {
      throw new Error(`Award "${awardId}" is not a selected review and has no actionable status.`);
    }

    const allowed = allowedNextStatuses(targetRow.status);
    if (!allowed.includes(nextStatus)) {
      throw new Error(
        `Invalid status transition: "${targetRow.status}" cannot transition directly to "${nextStatus}".`,
      );
    }

    const nextRows = [...plan.rows];
    nextRows[idx] = { ...targetRow, status: nextStatus };
    updatedPlan = { ...plan, rows: nextRows };
    await db.plans.put(updatedPlan);
  });

  return updatedPlan!;
}

/**
 * Step 5 (Reports): Renders a reportable snapshot strictly from a saved Plan record.
 * Historical plans remain permanently readable and untouched after subsequent data edits.
 */
export async function report(
  planId: string,
  db: AuditPriorityDB = defaultDb,
): Promise<ReportSnapshot> {
  const [plan, state] = await Promise.all([db.plans.get(planId), ensureInitialState(db)]);
  if (!plan) {
    throw new Error(`Saved report for plan "${planId}" was not found.`);
  }

  const selectedRows = plan.rows.filter((r) => r.disposition === 'SELECTED');
  const deferredRows = plan.rows.filter((r) => r.disposition === 'DEFERRED');
  const monitorRows = plan.rows.filter((r) => r.disposition === 'MONITOR');
  const verifyRows = plan.rows.filter((r) => r.disposition === 'VERIFY_DATA');

  const statusCounts: Record<RecommendationStatus, number> = {
    Proposed: 0,
    Accepted: 0,
    Rejected: 0,
    Completed: 0,
  };

  for (const row of selectedRows) {
    if (row.status) {
      statusCounts[row.status] += 1;
    }
  }

  return {
    plan,
    isActivePlan: state.planId === plan.id,
    isHistorical: state.planId !== plan.id,
    counts: {
      totalRecords: plan.rows.length,
      eligibleRecords: selectedRows.length + deferredRows.length,
      selectedCount: selectedRows.length,
      deferredCount: deferredRows.length,
      monitorCount: monitorRows.length,
      verifyCount: verifyRows.length,
      detailedCheckCount: plan.rows.filter((r) => r.action === 'DETAILED_CHECK').length,
      deskCheckCount: plan.rows.filter((r) => r.action === 'DESK_CHECK').length,
    },
    statusCounts,
    disclaimer: REVIEW_DISCLAIMER,
  };
}
