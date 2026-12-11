import { useMemo, useState, type FormEvent } from 'react';
import { computeBudgetFrontier, optimize } from '../core/optimizer';
import { generatePlan } from '../core/pipeline';
import {
  MAX_BUDGET_HOURS,
  MIN_BUDGET_HOURS,
  type PipelineProgress,
  type PlanRecord,
  type SafeUserView,
  type ScoreRunRecord,
} from '../core/types';

interface OptimizerViewProps {
  user: SafeUserView;
  progress: PipelineProgress;
  activeRun: ScoreRunRecord | null;
  activePlan: PlanRecord | null;
  plans: PlanRecord[];
  onPlanGenerated: (planId: string) => Promise<void>;
  onGoToScoring: () => void;
  onGoToRecommendations: () => void;
  onOpenReport: (planId: string) => void;
}

const BENCHMARK_BUDGETS = [0, 4, 6, 8, 12, 20] as const;

export function OptimizerView({
  user,
  progress,
  activeRun,
  activePlan,
  plans,
  onPlanGenerated,
  onGoToScoring,
  onGoToRecommendations,
  onOpenReport,
}: OptimizerViewProps) {
  const canEdit = user.role === 'Planner';
  const [budgetInput, setBudgetInput] = useState<string>(
    String(activePlan?.budget ?? 4),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isBlockedByStaleScore = progress.steps.scoring !== 'ready' || !activeRun;

  const eligibleCandidates = useMemo(() => {
    if (!activeRun) return [];
    return activeRun.scores
      .filter((s) => s.points > 0 && s.hours > 0)
      .map((s) => ({ id: s.id, points: s.points, hours: s.hours }));
  }, [activeRun]);

  const totalEligibleHours = useMemo(
    () => eligibleCandidates.reduce((sum, c) => sum + c.hours, 0),
    [eligibleCandidates],
  );
  const totalEligiblePoints = useMemo(
    () => eligibleCandidates.reduce((sum, c) => sum + c.points, 0),
    [eligibleCandidates],
  );

  const parsedBudget = useMemo(() => {
    if (!/^\d+$/.test(budgetInput.trim())) return null;
    const n = Number(budgetInput.trim());
    if (!Number.isInteger(n) || n < MIN_BUDGET_HOURS || n > MAX_BUDGET_HOURS) {
      return null;
    }
    return n;
  }, [budgetInput]);

  // Live preview of exact integer DP for the typed budget (uses the single canonical optimizer)
  const previewSolution = useMemo(() => {
    if (isBlockedByStaleScore || parsedBudget === null) return null;
    try {
      return optimize(eligibleCandidates, parsedBudget);
    } catch {
      return null;
    }
  }, [isBlockedByStaleScore, parsedBudget, eligibleCandidates]);

  // Frontier chart across 0..maxUsefulBudget (capped cleanly for visual legibility)
  const frontierMaxHours = useMemo(() => {
    const target = Math.max(totalEligibleHours + 2, parsedBudget ?? 8, 8);
    return Math.min(target, 40, MAX_BUDGET_HOURS);
  }, [totalEligibleHours, parsedBudget]);

  const frontier = useMemo(() => {
    if (isBlockedByStaleScore) return [];
    return computeBudgetFrontier(eligibleCandidates, frontierMaxHours);
  }, [isBlockedByStaleScore, eligibleCandidates, frontierMaxHours]);

  const handleGenerate = async (e?: FormEvent, overrideBudget?: number) => {
    if (e) e.preventDefault();
    const targetBudget = overrideBudget !== undefined ? overrideBudget : parsedBudget;
    if (targetBudget === null) {
      setError(
        `Enter a whole-hour budget between ${MIN_BUDGET_HOURS} and ${MAX_BUDGET_HOURS}.`,
      );
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await generatePlan(user.id, targetBudget);
      await onPlanGenerated(saved.id);
      const selectedList = saved.rows
        .filter((r) => r.selected)
        .map((r) => r.id)
        .join(', ');
      setNotice(
        `Saved optimal ${saved.budget}h plan (${saved.hoursUsed}h used, ${saved.totalPoints} pts; selected: ${selectedList || 'None'}) using Score Run ${saved.runId} without rescoring.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate plan.');
    } finally {
      setBusy(false);
    }
  };

  const maxFrontierPoints = Math.max(
    1,
    totalEligiblePoints,
    ...frontier.map((f) => f.totalPoints),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Constrained Staff-Hour Optimizer
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Exact 0-1 integer dynamic programming maximizes summed priority points within a
            whole-hour budget (0–200 h), breaking ties by fewer hours, then deterministic ID order.
          </p>
        </div>

        {activePlan && (
          <button
            type="button"
            onClick={onGoToRecommendations}
            className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Open Recommendations →
          </button>
        )}
      </div>

      {/* Stale / Missing Score Blocker */}
      {isBlockedByStaleScore ? (
        <section
          role="alert"
          className="rounded-lg border border-amber-300 bg-amber-50 p-6"
        >
          <h3 className="text-sm font-semibold text-amber-950">
            Optimization Blocked Until Rescoring
          </h3>
          <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-amber-900">
            {progress.awardCount === 0
              ? 'No procurement awards are loaded. Import data and run Scoring first.'
              : `Dataset revision r${progress.revision} does not have an up-to-date scoring snapshot. Because records were added, edited, or deleted, you must run Scoring before generating a new plan. Previously saved reports remain readable in Reports.`}
          </p>
          <div className="mt-4">
            <button
              type="button"
              onClick={onGoToScoring}
              className="rounded-md bg-amber-800 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-900"
            >
              Go to Scoring (Rev r{progress.revision})
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Budget Form + Live Exact Solution Summary */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
            <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Staff-Hour Budget Configuration
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Active Score Revision <span className="font-mono font-medium">r{activeRun.revision}</span> ·
                  changing budget hours requires no rescoring.
                </p>

                <form onSubmit={handleGenerate} className="mt-4 space-y-4">
                  <div>
                    <label
                      htmlFor="budget-hours-input"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Whole-hour budget ({MIN_BUDGET_HOURS}–{MAX_BUDGET_HOURS} hours)
                    </label>
                    <div className="mt-1.5 flex items-center gap-3">
                      <input
                        id="budget-hours-input"
                        type="number"
                        min={MIN_BUDGET_HOURS}
                        max={MAX_BUDGET_HOURS}
                        step={1}
                        value={budgetInput}
                        onChange={(e) => {
                          setBudgetInput(e.target.value);
                          setError(null);
                        }}
                        className="block w-24 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-emerald-700 focus:outline-none focus:ring-1 focus:ring-emerald-700"
                      />
                      <input
                        aria-label="Staff-hour budget quick slider"
                        type="range"
                        min={MIN_BUDGET_HOURS}
                        max={frontierMaxHours}
                        step={1}
                        value={Math.min(parsedBudget ?? 0, frontierMaxHours)}
                        onChange={(e) => {
                          setBudgetInput(e.target.value);
                          setError(null);
                        }}
                        className="budget-slider flex-1 cursor-pointer"
                      />
                    </div>
                  </div>

                <div>
                  <span className="block text-xs font-medium text-slate-600">
                    Quick budget scenarios
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {BENCHMARK_BUDGETS.map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => {
                          setBudgetInput(String(h));
                          setError(null);
                        }}
                        className={`rounded-md border px-2.5 py-1 font-mono text-xs tabular-nums transition-colors ${
                          parsedBudget === h
                            ? 'border-emerald-700 bg-emerald-50 font-semibold text-emerald-800'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {h}h
                      </button>
                    ))}
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                  >
                    {error}
                  </div>
                )}

                {notice && (
                  <div
                    role="status"
                    className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900"
                  >
                    {notice}
                  </div>
                )}

                {canEdit ? (
                  <button
                    type="submit"
                    disabled={busy || parsedBudget === null}
                    className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy
                      ? 'Saving Optimal Plan…'
                      : `Generate & Save ${parsedBudget ?? '—'}h Plan`}
                  </button>
                ) : (
                  <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    Signed in as <span className="font-semibold text-slate-900">{user.role}</span>.
                    You can inspect live DP previews, but saving a plan requires the Planner role.
                  </p>
                )}
              </form>
              </div>

              {previewSolution && (
                <div className="mt-5 border-t border-slate-200 pt-4">
                  <p className="text-xs font-semibold text-slate-900">
                    Exact DP Preview at {parsedBudget}h Budget
                  </p>
                  <dl className="mt-2.5 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <dt className="text-slate-500">Hours Used</dt>
                      <dd className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
                        {previewSolution.hoursUsed} / {parsedBudget} h
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Priority Points</dt>
                      <dd className="mt-0.5 font-mono text-base font-semibold text-emerald-700 tabular-nums">
                        {previewSolution.totalPoints} / {totalEligiblePoints} pts
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Point Coverage</dt>
                      <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                        {totalEligiblePoints > 0
                          ? `${((previewSolution.totalPoints / totalEligiblePoints) * 100).toFixed(1)}%`
                          : 'N/A'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Selected IDs</dt>
                      <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                        {previewSolution.selectedIds.length > 0
                          ? previewSolution.selectedIds.join(', ')
                          : 'None'}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}
            </section>

            {/* Points-vs-Hours Frontier SVG Chart */}
            <section className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 lg:col-span-7">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Budget Sensitivity Frontier (Exact Integer DP)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Maximum achievable priority points from 0h to {frontierMaxHours}h. Constrained
                    combination beats single-item ranking when smaller reviews fit better.
                  </p>
                </div>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {eligibleCandidates.length} eligible · {totalEligibleHours}h max demand
                </span>
              </div>

              <div className="mt-4 overflow-x-auto">
                <svg
                  viewBox="0 0 560 220"
                  className="h-52 w-full min-w-[420px]"
                  role="img"
                  aria-label="Step chart showing maximum priority points across staff-hour budgets"
                >
                  {/* Grid lines */}
                  {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                    const y = 185 - frac * 155;
                    const labelVal = Math.round(frac * maxFrontierPoints);
                    return (
                      <g key={frac}>
                        <line
                          x1={44}
                          y1={y}
                          x2={540}
                          y2={y}
                          stroke="#E2E8F0"
                          strokeWidth="1"
                        />
                        <text
                          x={36}
                          y={y + 4}
                          textAnchor="end"
                          fontSize="10"
                          fill="#64748B"
                          fontFamily="IBM Plex Mono, monospace"
                        >
                          {labelVal}
                        </text>
                      </g>
                    );
                  })}

                  {/* Step path */}
                  {frontier.length > 1 && (
                    <path
                      d={frontier
                        .map((pt, idx) => {
                          const x = 44 + (pt.budget / frontierMaxHours) * 496;
                          const y = 185 - (pt.totalPoints / maxFrontierPoints) * 155;
                          if (idx === 0) return `M ${x} ${y}`;
                          const prev = frontier[idx - 1];
                          const prevY = 185 - (prev.totalPoints / maxFrontierPoints) * 155;
                          return `L ${x} ${prevY} L ${x} ${y}`;
                        })
                        .join(' ')}
                      fill="none"
                      stroke="#047857"
                      strokeWidth="2.25"
                    />
                  )}

                  {/* Data points */}
                  {frontier.map((pt) => {
                    const x = 44 + (pt.budget / frontierMaxHours) * 496;
                    const y = 185 - (pt.totalPoints / maxFrontierPoints) * 155;
                    const isCurrentBudget = parsedBudget === pt.budget;
                    return (
                      <g key={pt.budget}>
                        <circle
                          cx={x}
                          cy={y}
                          r={isCurrentBudget ? 5.5 : 3}
                          fill={isCurrentBudget ? '#047857' : '#FFFFFF'}
                          stroke="#047857"
                          strokeWidth={isCurrentBudget ? 2.5 : 1.5}
                        >
                          <title>
                            Budget {pt.budget}h: {pt.totalPoints} pts ({pt.hoursUsed}h used,{' '}
                            {pt.selectedCount} selected)
                          </title>
                        </circle>
                      </g>
                    );
                  })}

                  {/* X-axis ticks */}
                  {frontier
                    .filter(
                      (pt) =>
                        pt.budget === 0 ||
                        pt.budget === frontierMaxHours ||
                        pt.budget % Math.max(2, Math.ceil(frontierMaxHours / 8)) === 0,
                    )
                    .map((pt) => {
                      const x = 44 + (pt.budget / frontierMaxHours) * 496;
                      return (
                        <text
                          key={`x-${pt.budget}`}
                          x={x}
                          y={205}
                          textAnchor="middle"
                          fontSize="10"
                          fill="#64748B"
                          fontFamily="IBM Plex Mono, monospace"
                        >
                          {pt.budget}h
                        </text>
                      );
                    })}
                </svg>
              </div>

              <div className="mt-4 border-t border-slate-200 pt-3.5 text-xs text-slate-600">
                <span className="font-semibold text-slate-900">Prescriptive Decision Note:</span>{' '}
                Exact integer dynamic programming evaluates feasible combinations rather than
                simple top-down ranking. For example, in the 4-award fixture at a 4h budget,
                combining two 2h Desk Checks (B + C = 8 pts) outperforms selecting the single
                highest-scoring 4h Detailed Check (A = 6 pts) by +2 points.
              </div>
            </section>
          </div>

          {/* Active Saved Plan Breakdown */}
          {activePlan && (
            <section className="rounded-lg border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Active Saved Plan ({activePlan.budget}h Budget · Rev r{activePlan.revision})
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Snapshot <span className="font-mono">{activePlan.id}</span> ·{' '}
                    {activePlan.hoursUsed}h used · {activePlan.totalPoints} /{' '}
                    {activePlan.eligiblePoints} pts · Coverage:{' '}
                    {activePlan.coveragePercent === null
                      ? 'N/A'
                      : `${activePlan.coveragePercent.toFixed(1)}%`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenReport(activePlan.id)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Open Full Report
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-4 py-2.5 font-medium">ID</th>
                      <th className="px-4 py-2.5 font-medium">Agency</th>
                      <th className="px-4 py-2.5 font-medium">Action</th>
                      <th className="px-4 py-2.5 text-right font-medium">Points</th>
                      <th className="px-4 py-2.5 text-right font-medium">Hours</th>
                      <th className="px-4 py-2.5 font-medium">Plan Disposition</th>
                      <th className="px-4 py-2.5 font-medium">Review Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activePlan.rows.map((row) => (
                      <tr
                        key={row.id}
                        className={row.selected ? 'bg-emerald-50/35' : ''}
                      >
                        <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                          {row.id}
                        </td>
                        <td className="px-4 py-2.5 text-slate-800">{row.agency}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                          {row.action}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {row.points}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {row.hours} h
                        </td>
                        <td className="px-4 py-2.5 font-semibold">
                          {row.disposition === 'SELECTED' && (
                            <span className="text-emerald-800">Selected</span>
                          )}
                          {row.disposition === 'DEFERRED' && (
                            <span className="text-amber-700">Deferred</span>
                          )}
                          {row.disposition === 'MONITOR' && (
                            <span className="text-slate-500">Monitor</span>
                          )}
                          {row.disposition === 'VERIFY_DATA' && (
                            <span className="text-red-700">Verify Data</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{row.status ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      {/* Saved Plan History Comparison */}
      {plans.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">
              All Saved Plans ({plans.length})
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Compare different hour budgets or previous dataset revisions side-by-side.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-2.5 font-medium">Plan</th>
                  <th className="px-4 py-2.5 font-medium">Rev</th>
                  <th className="px-4 py-2.5 text-right font-medium">Budget</th>
                  <th className="px-4 py-2.5 text-right font-medium">Hours Used</th>
                  <th className="px-4 py-2.5 text-right font-medium">Points</th>
                  <th className="px-4 py-2.5 text-right font-medium">Coverage</th>
                  <th className="px-4 py-2.5 font-medium">Selected IDs</th>
                  <th className="px-4 py-2.5 text-right font-medium">Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {plans.map((p) => {
                  const isActive = p.id === progress.planId;
                  const ids = p.rows.filter((r) => r.selected).map((r) => r.id);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {p.id.slice(0, 18)}{' '}
                        <span
                          className={
                            isActive
                              ? 'font-sans font-semibold text-emerald-700'
                              : 'font-sans text-slate-400'
                          }
                        >
                          · {isActive ? 'Active' : 'Historical'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono">r{p.revision}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{p.budget} h</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {p.hoursUsed} h
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {p.totalPoints}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {p.coveragePercent === null ? 'N/A' : `${p.coveragePercent.toFixed(1)}%`}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-800">
                        {ids.length > 0 ? ids.join(', ') : 'None'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenReport(p.id)}
                          className="font-medium text-emerald-700 hover:underline whitespace-nowrap"
                        >
                          View report
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
