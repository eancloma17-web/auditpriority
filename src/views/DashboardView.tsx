import { useMemo, useState } from 'react';
import { DispositionChart, type DispositionSegment } from '../components/DispositionChart';
import type { NavRoute } from '../components/LayoutShell';
import { formatCentavosPhp, previewCsvImport } from '../core/csv';
import {
  SYNTHETIC_EXTENDED_CSV,
  SYNTHETIC_EXTENDED_LABEL,
  SYNTHETIC_FIXTURE_CSV,
} from '../core/fixture';
import { optimize, scoreAwardRecord } from '../core/optimizer';
import {
  generatePlan,
  importCsvBatch,
  loadSyntheticFixture,
  runScoring,
  upsertAward,
} from '../core/pipeline';
import type {
  AwardRecord,
  PipelineProgress,
  PlanRecord,
  SafeUserView,
  ScoreRow,
  ScoreRunRecord,
} from '../core/types';

interface DashboardViewProps {
  user: SafeUserView;
  awards: AwardRecord[];
  progress: PipelineProgress;
  activeRun: ScoreRunRecord | null;
  activePlan: PlanRecord | null;
  plans: PlanRecord[];
  onNavigate: (route: NavRoute) => void;
  onOpenReport: (planId: string) => void;
  onWorkspaceMutated: (planId?: string) => Promise<void>;
}

/**
 * Simple top-down greedy baseline (sort by highest points desc, then ID asc)
 * strictly for educational contrast against exact integer DP on the live simulation panel.
 */
function computeGreedyBaseline(
  eligible: readonly ScoreRow[],
  budget: number,
): { selectedIds: string[]; totalPoints: number; hoursUsed: number } {
  const ordered = [...eligible].sort((a, b) =>
    b.points !== a.points ? b.points - a.points : a.id < b.id ? -1 : 1,
  );
  let hoursUsed = 0;
  let totalPoints = 0;
  const selectedIds: string[] = [];
  for (const item of ordered) {
    if (hoursUsed + item.hours <= budget) {
      hoursUsed += item.hours;
      totalPoints += item.points;
      selectedIds.push(item.id);
    }
  }
  return { selectedIds, totalPoints, hoursUsed };
}

export function DashboardView({
  user,
  awards,
  progress,
  activeRun,
  activePlan,
  plans,
  onNavigate,
  onOpenReport,
  onWorkspaceMutated,
}: DashboardViewProps) {
  const canEdit = user.role === 'Planner';
  const [simBudget, setSimBudget] = useState<number>(activePlan?.budget ?? 4);
  const [simBusy, setSimBusy] = useState<string | null>(null);
  const [simFeedback, setSimFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Use live active score rows when loaded; otherwise preview the canonical 4-award fixture read-only
  const fallbackFixtureScores = useMemo(() => {
    const parsed = previewCsvImport(SYNTHETIC_FIXTURE_CSV);
    return parsed.validRows.map(scoreAwardRecord);
  }, []);

  const isPreviewOnly = awards.length === 0;
  const liveScoredRows: ScoreRow[] = useMemo(() => {
    if (activeRun) return activeRun.scores;
    if (awards.length > 0) return awards.map(scoreAwardRecord);
    return fallbackFixtureScores;
  }, [activeRun, awards, fallbackFixtureScores]);

  const eligibleRows = useMemo(
    () => liveScoredRows.filter((r) => r.points > 0 && r.hours > 0),
    [liveScoredRows],
  );

  const maxSliderHours = useMemo(() => {
    const demand = eligibleRows.reduce((s, r) => s + r.hours, 0);
    return Math.min(Math.max(demand + 2, 10), 24);
  }, [eligibleRows]);

  const effectiveSimBudget = Math.min(simBudget, maxSliderHours);

  const dpResult = useMemo(() => {
    const candidates = eligibleRows.map((r) => ({
      id: r.id,
      points: r.points,
      hours: r.hours,
    }));
    return optimize(candidates, effectiveSimBudget);
  }, [eligibleRows, effectiveSimBudget]);

  const greedyResult = useMemo(
    () => computeGreedyBaseline(eligibleRows, effectiveSimBudget),
    [eligibleRows, effectiveSimBudget],
  );

  const selectedSet = useMemo(() => new Set(dpResult.selectedIds), [dpResult.selectedIds]);
  const totalEligiblePoints = useMemo(
    () => eligibleRows.reduce((sum, r) => sum + r.points, 0),
    [eligibleRows],
  );

  const dpGainOverGreedy = dpResult.totalPoints - greedyResult.totalPoints;

  // Guided one-click live simulation actions (real Dexie pipeline mutations)
  const handleRunCanonicalSimulation = async () => {
    setSimBusy('canonical');
    setSimFeedback(null);
    try {
      await loadSyntheticFixture(user.id);
      await runScoring(user.id);
      const saved = await generatePlan(user.id, 4);
      setSimBudget(4);
      await onWorkspaceMutated(saved.id);
      setSimFeedback({
        type: 'success',
        text: 'Loaded 4-Award Fixture (A/B/C/D), ran exact centavo scoring (6/4/4/0 pts), and saved the optimal 4h plan (B + C = 8 pts). Drag the budget slider below to test 0h, 4h, 6h, or 8h.',
      });
    } catch (err) {
      setSimFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to run benchmark simulation.',
      });
    } finally {
      setSimBusy(null);
    }
  };

  const handleRunExtendedSimulation = async () => {
    setSimBusy('extended');
    setSimFeedback(null);
    try {
      await importCsvBatch(user.id, {
        csvText: SYNTHETIC_EXTENDED_CSV,
        mode: 'replace',
        datasetKind: 'synthetic',
        datasetLabel: SYNTHETIC_EXTENDED_LABEL,
      });
      await runScoring(user.id);
      const saved = await generatePlan(user.id, 4);
      setSimBudget(4);
      await onWorkspaceMutated(saved.id);
      setSimFeedback({
        type: 'success',
        text: 'Loaded 5-award edge-case sample (0001–0005). Award 0005 exceeds ABC (100.50%) and is automatically flagged Verify Data (excluded from review hours).',
      });
    } catch (err) {
      setSimFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to run extended simulation.',
      });
    } finally {
      setSimBusy(null);
    }
  };

  const handleRunSensitivityEditB = async () => {
    setSimBusy('editB');
    setSimFeedback(null);
    try {
      const awardB = awards.find((a) => a.id === 'B');
      if (!awardB) {
        await loadSyntheticFixture(user.id);
        await runScoring(user.id);
        await generatePlan(user.id, 4);
      }
      await upsertAward(
        user.id,
        {
          id: 'B',
          refNo: awardB?.refNo ?? 'PB-2026-002',
          agency: awardB?.agency ?? 'Department of Health - Region XIII',
          supplier: awardB?.supplier ?? 'Mindanao MedSupply Inc.',
          abcPhp: '100000.00',
          awardPhp: '94000.00',
          date: awardB?.date ?? '2026-02-12',
          sourceRef: awardB?.sourceRef ?? 'SYNTHETIC-FIXTURE-B',
        },
        { originalId: 'B' },
      );
      await runScoring(user.id);
      const saved = await generatePlan(user.id, 4);
      setSimBudget(4);
      await onWorkspaceMutated(saved.id);
      setSimFeedback({
        type: 'success',
        text: 'Edited Award B to PHP 94,000 (Monitor, 0 pts), rescored, and saved a new 4h plan selecting A (6 pts). Earlier 4h B + C (8 pts) snapshot remains intact in Reports.',
      });
    } catch (err) {
      setSimFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to run sensitivity scenario.',
      });
    } finally {
      setSimBusy(null);
    }
  };

  const handleSaveSimulatedBudget = async () => {
    setSimBusy('saveBudget');
    setSimFeedback(null);
    try {
      if (progress.awardCount === 0) {
        await loadSyntheticFixture(user.id);
      }
      if (progress.steps.scoring !== 'ready') {
        await runScoring(user.id);
      }
      const saved = await generatePlan(user.id, effectiveSimBudget);
      await onWorkspaceMutated(saved.id);
      const ids = saved.rows
        .filter((r) => r.selected)
        .map((r) => r.id)
        .join(', ');
      setSimFeedback({
        type: 'success',
        text: `Saved ${saved.budget}h plan (${saved.hoursUsed}h used, ${saved.totalPoints} pts; selected: ${ids || 'None'}) into Dexie.`,
      });
    } catch (err) {
      setSimFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save plan.',
      });
    } finally {
      setSimBusy(null);
    }
  };

  const primaryNextAction = (() => {
    if (progress.awardCount === 0) {
      return {
        label: canEdit ? 'Load Fixture or CSV Data' : 'Inspect Data',
        route: 'data' as NavRoute,
      };
    }
    if (progress.steps.scoring !== 'ready') {
      return {
        label: canEdit ? 'Run Exact Scoring' : 'View Scoring',
        route: 'scoring' as NavRoute,
      };
    }
    if (!activePlan) {
      return {
        label: canEdit ? 'Open Optimizer' : 'View Optimizer',
        route: 'optimizer' as NavRoute,
      };
    }
    return {
      label: 'Review Recommendations',
      route: 'recommendations' as NavRoute,
    };
  })();

  const flowStages: Array<{
    num: string;
    title: string;
    route: NavRoute;
    metric: string;
    detail: string;
    status: string;
    active: boolean;
  }> = [
    {
      num: '01',
      title: 'Collect Data',
      route: 'data',
      metric: `${progress.awardCount} records`,
      detail: 'Validate CSV, ISO dates & centavos',
      status: progress.steps.data === 'ready' ? 'Ready' : 'Start here',
      active: progress.steps.data === 'ready',
    },
    {
      num: '02',
      title: 'Exact Scoring',
      route: 'scoring',
      metric: activeRun ? `${activeRun.scores.filter((s) => s.points > 0).length} eligible` : 'Pending',
      detail: '98–100% (6p/4h) · 95–<98% (4p/2h)',
      status:
        progress.steps.scoring === 'ready'
          ? 'Scored'
          : progress.steps.scoring === 'stale'
            ? 'Rescore'
            : 'Next',
      active: progress.steps.scoring === 'ready',
    },
    {
      num: '03',
      title: 'Optimize Budget',
      route: 'optimizer',
      metric: activePlan ? `${activePlan.hoursUsed}/${activePlan.budget}h · ${activePlan.totalPoints}p` : '0–200h DP',
      detail: 'Exact 0-1 knapsack maximizes points',
      status: activePlan ? 'Optimized' : 'Waiting',
      active: Boolean(activePlan),
    },
    {
      num: '04',
      title: 'Review Actions',
      route: 'recommendations',
      metric: activePlan
        ? `${activePlan.rows.filter((r) => r.selected).length} selected`
        : 'Queue',
      detail: 'Proposed → Accepted → Completed',
      status: activePlan ? 'Actionable' : 'Waiting',
      active: Boolean(activePlan),
    },
    {
      num: '05',
      title: 'Report & Export',
      route: 'reports',
      metric: `${plans.length} saved`,
      detail: 'Immutable history, CSV & print PDF',
      status: plans.length > 0 ? 'Available' : 'Waiting',
      active: plans.length > 0,
    },
  ];

  const scoresSource = activePlan?.rows ?? activeRun?.scores ?? [];
  const dispositionSegments: DispositionSegment[] = activePlan
    ? [
        {
          key: 'selected',
          label: 'Selected for Review',
          count: activePlan.rows.filter((r) => r.disposition === 'SELECTED').length,
          points: activePlan.totalPoints,
          hours: activePlan.hoursUsed,
          colorClass: 'bg-emerald-700',
          swatchHex: '#047857',
          note: 'Included in optimal schedule',
        },
        {
          key: 'deferred',
          label: 'Deferred (Eligible)',
          count: activePlan.rows.filter((r) => r.disposition === 'DEFERRED').length,
          points: activePlan.rows
            .filter((r) => r.disposition === 'DEFERRED')
            .reduce((s, r) => s + r.points, 0),
          hours: activePlan.rows
            .filter((r) => r.disposition === 'DEFERRED')
            .reduce((s, r) => s + r.hours, 0),
          colorClass: 'bg-amber-600',
          swatchHex: '#D97706',
          note: 'Eligible but outside hour budget',
        },
        {
          key: 'monitor',
          label: 'Monitor (<95%)',
          count: activePlan.rows.filter((r) => r.disposition === 'MONITOR').length,
          points: 0,
          hours: 0,
          colorClass: 'bg-slate-400',
          swatchHex: '#94A3B8',
          note: 'Routine monitoring only',
        },
        {
          key: 'verify',
          label: 'Verify Data (>100%)',
          count: activePlan.rows.filter((r) => r.disposition === 'VERIFY_DATA').length,
          points: 0,
          hours: 0,
          colorClass: 'bg-red-600',
          swatchHex: '#DC2626',
          note: 'Exceeds ABC; excluded pending check',
        },
      ]
    : [
        {
          key: 'detailed',
          label: 'Detailed Check (98–100%)',
          count: scoresSource.filter((r) => r.action === 'DETAILED_CHECK').length,
          points: scoresSource
            .filter((r) => r.action === 'DETAILED_CHECK')
            .reduce((s, r) => s + r.points, 0),
          hours: scoresSource
            .filter((r) => r.action === 'DETAILED_CHECK')
            .reduce((s, r) => s + r.hours, 0),
          colorClass: 'bg-emerald-700',
          swatchHex: '#047857',
          note: '6 points · 4 hours',
        },
        {
          key: 'desk',
          label: 'Desk Check (95–<98%)',
          count: scoresSource.filter((r) => r.action === 'DESK_CHECK').length,
          points: scoresSource
            .filter((r) => r.action === 'DESK_CHECK')
            .reduce((s, r) => s + r.points, 0),
          hours: scoresSource
            .filter((r) => r.action === 'DESK_CHECK')
            .reduce((s, r) => s + r.hours, 0),
          colorClass: 'bg-teal-600',
          swatchHex: '#0D9488',
          note: '4 points · 2 hours',
        },
        {
          key: 'monitor',
          label: 'Monitor (<95%)',
          count: scoresSource.filter((r) => r.action === 'MONITOR').length,
          points: 0,
          hours: 0,
          colorClass: 'bg-slate-400',
          swatchHex: '#94A3B8',
          note: '0 points · 0 hours',
        },
        {
          key: 'verify',
          label: 'Verify Data (>100%)',
          count: scoresSource.filter((r) => r.action === 'VERIFY_DATA').length,
          points: 0,
          hours: 0,
          colorClass: 'bg-red-600',
          swatchHex: '#DC2626',
          note: 'Exceeds ABC; excluded',
        },
      ];

  return (
    <div className="space-y-6">
      {/* Crisp Deep-Emerald Executive Summary Banner */}
      <section className="rounded-xl bg-[#063B2E] p-6 text-white">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="text-xl font-bold tracking-tight text-white">
              Prescriptive Planning Overview
            </h2>
            <p className="mt-1 text-sm text-emerald-100/85">
              Turn procurement awards into an optimal review schedule under a fixed staff-hour
              budget—maximizing priority points rather than using simple top-down ranking.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate(primaryNextAction.route)}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300 whitespace-nowrap shrink-0"
          >
            {primaryNextAction.label} →
          </button>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-4 border-t border-white/15 pt-5 lg:grid-cols-4">
          <div>
            <p className="text-xs text-emerald-200/80">Loaded Awards</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">
              {progress.awardCount}
            </p>
            <p className="mt-0.5 text-[11px] text-emerald-200/70">
              Revision r{progress.revision}
              {progress.datasetKind ? ` · ${progress.datasetKind}` : ''}
            </p>
          </div>
          <div>
            <p className="text-xs text-emerald-200/80">Eligible Reviews</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">
              {activeRun || activePlan
                ? scoresSource.filter((s) => s.points > 0).length
                : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-emerald-200/70">95%–100% of ABC</p>
          </div>
          <div>
            <p className="text-xs text-emerald-200/80">Active Plan Hours</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">
              {activePlan ? `${activePlan.hoursUsed} / ${activePlan.budget} h` : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-emerald-200/70">
              {activePlan
                ? `${activePlan.rows.filter((r) => r.selected).length} review(s) scheduled`
                : 'No active plan saved'}
            </p>
          </div>
          <div>
            <p className="text-xs text-emerald-200/80">Priority Points & Coverage</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">
              {activePlan ? `${activePlan.totalPoints} pts` : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-emerald-200/70 tabular-nums">
              {activePlan
                ? `Coverage ${
                    activePlan.coveragePercent === null
                      ? 'N/A'
                      : `${activePlan.coveragePercent.toFixed(1)}%`
                  } (${activePlan.totalPoints}/${activePlan.eligiblePoints})`
                : 'Run simulation below'}
            </p>
          </div>
        </div>
      </section>

      {/* Accurate 5-Stage Prescriptive Analytics Flow Map */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              How the Prescriptive Analytics System Works
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Click any stage to jump directly into that step of the live workflow.
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {flowStages.map((stage) => (
            <button
              key={stage.num}
              type="button"
              onClick={() => onNavigate(stage.route)}
              className={`group flex flex-col justify-between rounded-lg border p-3.5 text-left transition-all hover:border-emerald-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                stage.active
                  ? 'border-emerald-200 bg-emerald-50/45'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-mono font-semibold text-emerald-800">{stage.num}</span>
                  <span
                    className={
                      stage.status === 'Rescore'
                        ? 'font-semibold text-amber-700'
                        : stage.active
                          ? 'font-medium text-emerald-700'
                          : 'text-slate-400'
                    }
                  >
                    {stage.status}
                  </span>
                </div>
                <div className="mt-1.5 text-sm font-semibold text-slate-900 group-hover:text-emerald-900">
                  {stage.title}
                </div>
                <p className="mt-1 text-[11px] leading-snug text-slate-600">{stage.detail}</p>
              </div>
              <div className="mt-3 border-t border-slate-200/70 pt-2 font-mono text-xs font-semibold text-slate-800 tabular-nums">
                {stage.metric}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Interactive Live Simulation Lab & Sample Datasets */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h3 className="text-base font-semibold text-slate-900">
              Interactive Prescriptive Simulation & Sample Datasets
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              {isPreviewOnly
                ? 'Previewing the 4-award benchmark (A/B/C/D). Load a sample dataset to run the full pipeline or drag the budget slider to see exact 0-1 integer DP in action.'
                : `Simulating live against your loaded dataset (${progress.datasetLabel}, Rev r${progress.revision}). Drag the budget slider to test combinations instantly.`}
            </p>
          </div>

          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={simBusy !== null}
                onClick={handleRunCanonicalSimulation}
                className="rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {simBusy === 'canonical' ? 'Running…' : 'Run 4-Award Benchmark'}
              </button>
              <button
                type="button"
                disabled={simBusy !== null}
                onClick={handleRunExtendedSimulation}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {simBusy === 'extended' ? 'Running…' : 'Run Above-ABC Sample'}
              </button>
              <button
                type="button"
                disabled={simBusy !== null}
                onClick={handleRunSensitivityEditB}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {simBusy === 'editB' ? 'Simulating…' : 'Simulate Edit B → PHP 94k'}
              </button>
            </div>
          )}
        </div>

        {simFeedback && (
          <div
            role={simFeedback.type === 'error' ? 'alert' : 'status'}
            className={`rounded-lg border px-4 py-2.5 text-xs ${
              simFeedback.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-800'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
            }`}
          >
            {simFeedback.text}
          </div>
        )}

        {/* Interactive Budget Scrubber + DP vs Greedy Comparison */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
          <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/70 p-4 lg:col-span-5">
            <div>
              <div className="flex items-baseline justify-between">
                <label
                  htmlFor="sim-budget-slider"
                  className="text-xs font-semibold text-slate-900"
                >
                  Staff-Hour Budget Simulator
                </label>
                <span className="font-mono text-lg font-bold text-emerald-800 tabular-nums">
                  {effectiveSimBudget} h
                </span>
              </div>

              <input
                id="sim-budget-slider"
                type="range"
                min={0}
                max={maxSliderHours}
                step={1}
                value={effectiveSimBudget}
                onChange={(e) => setSimBudget(Number(e.target.value))}
                className="budget-slider mt-3 w-full cursor-pointer"
              />

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {[0, 2, 4, 6, 8].map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setSimBudget(h)}
                    className={`rounded-md border px-2.5 py-1 font-mono text-xs tabular-nums transition-colors ${
                      effectiveSimBudget === h
                        ? 'border-emerald-700 bg-emerald-700 font-semibold text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {h}h
                  </button>
                ))}
              </div>
            </div>

            {/* Prescriptive DP vs Greedy Ranking Contrast */}
            <div className="mt-5 space-y-2.5 border-t border-slate-200 pt-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-emerald-900">
                  Exact 0-1 Integer DP (Prescriptive)
                </span>
                <span className="font-mono font-bold text-emerald-800 tabular-nums">
                  {dpResult.totalPoints} pts · {dpResult.hoursUsed}h
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>Simple Top-Down Ranking (Greedy)</span>
                <span className="font-mono tabular-nums">
                  {greedyResult.totalPoints} pts · {greedyResult.hoursUsed}h
                </span>
              </div>

              <p
                className={`rounded-md px-3 py-2 text-[11px] leading-relaxed ${
                  dpGainOverGreedy > 0
                    ? 'bg-emerald-100/80 font-medium text-emerald-950'
                    : 'bg-white text-slate-600 border border-slate-200'
                }`}
              >
                {dpGainOverGreedy > 0
                  ? `Prescriptive advantage: at ${effectiveSimBudget}h, combining ${dpResult.selectedIds.join(' + ')} yields ${dpResult.totalPoints} pts, outperforming top-down ranking (${greedyResult.selectedIds.join(' + ') || 'None'} = ${greedyResult.totalPoints} pts) by +${dpGainOverGreedy} points.`
                  : `At ${effectiveSimBudget}h, optimal schedule selects ${dpResult.selectedIds.join(' + ') || 'None'} (${dpResult.totalPoints}/${totalEligiblePoints} eligible pts).`}
              </p>

              {canEdit && (
                <button
                  type="button"
                  disabled={simBusy !== null}
                  onClick={handleSaveSimulatedBudget}
                  className="mt-1 w-full rounded-lg border border-emerald-700 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-50 disabled:opacity-50"
                >
                  {simBusy === 'saveBudget'
                    ? 'Saving Plan…'
                    : `Save ${effectiveSimBudget}h Schedule as Active Plan`}
                </button>
              )}
            </div>
          </div>

          {/* Live Visual Award Allocation Grid */}
          <div className="flex flex-col justify-start lg:col-span-7">
            <div className="flex items-baseline justify-between gap-2 pb-2.5">
              <span className="text-xs font-semibold text-slate-900">
                Live Selection Breakdown ({liveScoredRows.length} awards shown)
              </span>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                Selected: {dpResult.selectedIds.join(', ') || 'None'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {liveScoredRows.slice(0, 8).map((row) => {
                const isSelected = selectedSet.has(row.id);
                const isVerify = row.action === 'VERIFY_DATA';
                const isMonitor = row.action === 'MONITOR';
                const dispositionLabel = isVerify
                  ? 'Verify Data'
                  : isMonitor
                    ? 'Monitor'
                    : isSelected
                      ? 'Selected'
                      : 'Deferred';

                const cardTone = isSelected
                  ? 'border-emerald-600 bg-emerald-50/70'
                  : isVerify
                    ? 'border-red-200 bg-red-50/50'
                    : isMonitor
                      ? 'border-slate-200 bg-slate-50/70'
                      : 'border-amber-200 bg-amber-50/50';

                const labelTone = isSelected
                  ? 'text-emerald-800'
                  : isVerify
                    ? 'text-red-700'
                    : isMonitor
                      ? 'text-slate-500'
                      : 'text-amber-800';

                return (
                  <div
                    key={row.id}
                    className={`rounded-lg border p-3 transition-colors ${cardTone}`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900">
                        Award {row.id}
                      </span>
                      <span className={`text-xs font-semibold ${labelTone}`}>
                        {dispositionLabel}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs text-slate-700">{row.agency}</p>
                    <div className="mt-2 flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-600">
                      <span>
                        {formatCentavosPhp(row.award)} ({row.ratioPercent.toFixed(1)}%)
                      </span>
                      <span className="font-semibold text-slate-900">
                        {row.points}p · {row.hours}h
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {liveScoredRows.length > 8 && (
              <p className="mt-2.5 text-right text-xs text-slate-500">
                Showing first 8 of {liveScoredRows.length} awards. Open{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('optimizer')}
                  className="font-medium text-emerald-800 underline underline-offset-2"
                >
                  Optimizer
                </button>{' '}
                for the full table.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Disposition Breakdown & Saved History */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-7">
          <DispositionChart
            title={
              activePlan
                ? `Active Plan Disposition (${activePlan.budget}h budget)`
                : 'Current Scoring Breakdown'
            }
            subtitle={
              activePlan
                ? `Revision r${activePlan.revision} · ${activePlan.hoursUsed}h used · ${activePlan.totalPoints} pts`
                : activeRun
                  ? `Revision r${activeRun.revision} · ${activeRun.scores.length} awards scored`
                  : 'Run a simulation above or score your dataset to populate this breakdown.'
            }
            segments={dispositionSegments}
          />
        </div>

        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Saved Plan Snapshots</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Immutable snapshots remain readable even after later data edits.
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {plans.length} saved
            </span>
          </div>

          {plans.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
              No plans saved yet. Run the 4-Award Benchmark above to generate your first saved
              snapshot.
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-slate-200 border-t border-slate-200">
              {plans.slice(0, 6).map((plan) => {
                const isActive = plan.id === progress.planId;
                const selectedIds = plan.rows.filter((r) => r.selected).map((r) => r.id);
                return (
                  <li
                    key={plan.id}
                    className="flex items-center justify-between gap-3 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-medium text-slate-900">
                        <span className="font-mono tabular-nums">{plan.budget}h</span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono font-semibold text-emerald-800 tabular-nums">
                          {plan.totalPoints} pts
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={
                            isActive ? 'font-semibold text-emerald-700' : 'text-slate-500'
                          }
                        >
                          {isActive ? 'Active' : 'Historical'}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-slate-500">
                        Rev r{plan.revision} · Selected:{' '}
                        <span className="font-mono text-slate-700">
                          {selectedIds.length > 0 ? selectedIds.join(', ') : 'None'}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenReport(plan.id)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      Report
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
