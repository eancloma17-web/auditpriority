import { useEffect, useState } from 'react';
import { formatCentavosPhp } from '../core/csv';
import {
  allowedNextStatuses,
  recommendations,
  updateRecommendationStatus,
} from '../core/pipeline';
import type {
  PipelineProgress,
  PlanRecord,
  PlanRow,
  RecommendationStatus,
  RecommendationsSummary,
  SafeUserView,
} from '../core/types';

interface RecommendationsViewProps {
  user: SafeUserView;
  progress: PipelineProgress;
  plans: PlanRecord[];
  selectedPlanId: string | null;
  onSelectPlanId: (planId: string) => void;
  onStatusUpdated: () => Promise<void>;
  onGoToOptimizer: () => void;
  onOpenReport: (planId: string) => void;
}

type GroupTab = 'SELECTED' | 'DEFERRED' | 'MONITOR' | 'VERIFY_DATA';

function statusColorClass(status: RecommendationStatus | null): string {
  switch (status) {
    case 'Proposed':
      return 'text-slate-700';
    case 'Accepted':
      return 'font-semibold text-emerald-800';
    case 'Completed':
      return 'font-semibold text-emerald-700';
    case 'Rejected':
      return 'font-semibold text-red-700';
    default:
      return 'text-slate-400';
  }
}

export function RecommendationsView({
  user,
  progress,
  plans,
  selectedPlanId,
  onSelectPlanId,
  onStatusUpdated,
  onGoToOptimizer,
  onOpenReport,
}: RecommendationsViewProps) {
  const effectivePlanId = selectedPlanId ?? progress.planId ?? plans[0]?.id ?? null;
  const [summary, setSummary] = useState<RecommendationsSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<GroupTab>('SELECTED');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!effectivePlanId) {
      setSummary(null);
      return;
    }
    setLoading(true);
    setError(null);
    recommendations(effectivePlanId)
      .then((res) => {
        if (!cancelled) setSummary(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load recommendations.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [effectivePlanId, plans]);

  const canMutateStatus = Boolean(user.role === 'Planner' && summary?.isActivePlan);

  const handleTransition = async (awardId: string, nextStatus: RecommendationStatus) => {
    if (!summary) return;
    setBusyId(awardId);
    setError(null);
    setNotice(null);
    try {
      await updateRecommendationStatus(user.id, summary.plan.id, awardId, nextStatus);
      const refreshed = await recommendations(summary.plan.id);
      setSummary(refreshed);
      await onStatusUpdated();
      setNotice(`Updated award "${awardId}" review status to ${nextStatus}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update rejected.');
    } finally {
      setBusyId(null);
    }
  };

  if (!effectivePlanId || plans.length === 0) {
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Review Recommendations
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Actionable schedule items become available once an optimized plan is saved.
          </p>
        </div>
        <section className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-900">No saved plan available yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Generate and save an optimized plan in Step 3 to inspect Selected, Deferred, Monitor,
            and Verify Data dispositions.
          </p>
          <button
            type="button"
            onClick={onGoToOptimizer}
            className="mt-4 rounded-md bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800"
          >
            Go to Optimizer
          </button>
        </section>
      </div>
    );
  }

  const groupRows: Record<GroupTab, PlanRow[]> = summary
    ? {
        SELECTED: summary.selected,
        DEFERRED: summary.deferred,
        MONITOR: summary.monitor,
        VERIFY_DATA: summary.verify,
      }
    : { SELECTED: [], DEFERRED: [], MONITOR: [], VERIFY_DATA: [] };

  const currentRows = groupRows[activeTab];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Review Recommendations
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Distinguishes Selected, Deferred, Monitor, and Verify Data records. Selected reviews
            move <span className="font-medium text-slate-800">Proposed → Accepted / Rejected</span>,
            then <span className="font-medium text-slate-800">Accepted → Completed</span> on the
            active plan only.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="rec-plan-select" className="text-xs text-slate-600">
            Plan snapshot:
          </label>
          <select
            id="rec-plan-select"
            value={effectivePlanId}
            onChange={(e) => onSelectPlanId(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-emerald-700 focus:outline-none"
          >
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.budget}h · {p.totalPoints} pts · r{p.revision} ·{' '}
                {p.id === progress.planId ? 'Active' : 'Historical (Read-Only)'}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onOpenReport(effectivePlanId)}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            View Matching Report →
          </button>
        </div>
      </div>

      {summary && !summary.isActivePlan && (
        <div
          role="status"
          className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          Viewing a <span className="font-semibold">historical plan snapshot (read-only)</span>.
          Status transitions are locked to protect historical audit integrity.
        </div>
      )}

      {user.role !== 'Planner' && summary?.isActivePlan && (
        <div
          role="status"
          className="rounded-md border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600"
        >
          Signed in as <span className="font-semibold text-slate-900">{user.role}</span> —
          status transitions are restricted to the Planner role.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900"
        >
          {notice}
        </div>
      )}

      {loading || !summary ? (
        <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
          Loading saved plan recommendations…
        </div>
      ) : (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-1 rounded-md bg-slate-100 p-1" role="tablist">
              {(
                [
                  ['SELECTED', `Selected (${summary.selected.length})`],
                  ['DEFERRED', `Deferred (${summary.deferred.length})`],
                  ['MONITOR', `Monitor (${summary.monitor.length})`],
                  ['VERIFY_DATA', `Verify Data (${summary.verify.length})`],
                ] as Array<[GroupTab, string]>
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tabKey}
                  onClick={() => setActiveTab(tabKey)}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === tabKey
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="font-mono text-xs text-slate-600 tabular-nums">
              {summary.plan.hoursUsed} / {summary.plan.budget} h · {summary.plan.totalPoints} pts
              · Coverage:{' '}
              {summary.plan.coveragePercent === null
                ? 'N/A'
                : `${summary.plan.coveragePercent.toFixed(1)}%`}
            </div>
          </div>

          {currentRows.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-500">
              No records fall into the{' '}
              <span className="font-semibold text-slate-700">{activeTab.replace('_', ' ')}</span>{' '}
              disposition for this {summary.plan.budget}h plan.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-2.5 font-medium">ID</th>
                    <th className="px-4 py-2.5 font-medium">Agency & Supplier</th>
                    <th className="px-4 py-2.5 text-right font-medium">Award / ABC</th>
                    <th className="px-4 py-2.5 font-medium">Review Action</th>
                    <th className="px-4 py-2.5 text-right font-medium">Pts / Hrs</th>
                    <th className="px-4 py-2.5 font-medium">Explanation</th>
                    {activeTab === 'SELECTED' && (
                      <>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-4 py-2.5 text-right font-medium">Decision</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {currentRows.map((row) => {
                    const nextAllowed = allowedNextStatuses(row.status);
                    return (
                      <tr key={row.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {row.id}
                        </td>
                        <td className="px-4 py-3 min-w-[180px]">
                          <div className="font-medium text-slate-900">{row.agency}</div>
                          <div className="text-[11px] text-slate-500">
                            {row.supplier} · <span className="font-mono">{row.refNo}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-medium text-slate-900">
                            {formatCentavosPhp(row.award)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            ABC {formatCentavosPhp(row.abc)} ({row.ratioPercent.toFixed(2)}%)
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                          {row.action}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className="font-semibold text-slate-900">{row.points} pts</span>
                          <span className="mx-1 text-slate-300" aria-hidden="true">
                            /
                          </span>
                          <span className="text-slate-600">{row.hours} h</span>
                        </td>
                        <td className="px-4 py-3 text-slate-600 min-w-[220px]">{row.reason}</td>
                        {activeTab === 'SELECTED' && (
                          <>
                            <td className={`px-4 py-3 whitespace-nowrap ${statusColorClass(row.status)}`}>
                              {row.status ?? '—'}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              {!canMutateStatus ? (
                                <span className="text-slate-400">Read-only</span>
                              ) : nextAllowed.length === 0 ? (
                                <span className="text-slate-400">Finalized</span>
                              ) : (
                                <div className="inline-flex items-center gap-1.5">
                                  {nextAllowed.map((next) => (
                                    <button
                                      key={next}
                                      type="button"
                                      disabled={busyId === row.id}
                                      aria-label={`Mark ${row.id} as ${next}`}
                                      onClick={() => handleTransition(row.id, next)}
                                      className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
                                        next === 'Rejected'
                                          ? 'border-red-300 bg-white text-red-700 hover:bg-red-50'
                                          : next === 'Completed'
                                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                            : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                      }`}
                                    >
                                      {next === 'Accepted'
                                        ? 'Accept'
                                        : next === 'Rejected'
                                          ? 'Reject'
                                          : 'Complete'}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
