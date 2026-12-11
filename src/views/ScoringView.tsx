import { useMemo, useState } from 'react';
import { formatCentavosPhp } from '../core/csv';
import { runScoring } from '../core/pipeline';
import {
  RULE_VERSION,
  type PipelineProgress,
  type ReviewAction,
  type SafeUserView,
  type ScoreRunRecord,
} from '../core/types';

interface ScoringViewProps {
  user: SafeUserView;
  progress: PipelineProgress;
  activeRun: ScoreRunRecord | null;
  runs: ScoreRunRecord[];
  onScored: () => Promise<void>;
  onGoToData: () => void;
  onGoToOptimizer: () => void;
}

const ACTION_LABELS: Record<ReviewAction, string> = {
  DETAILED_CHECK: 'Detailed Check',
  DESK_CHECK: 'Desk Check',
  MONITOR: 'Monitor',
  VERIFY_DATA: 'Verify Data',
};

function actionTextClass(action: ReviewAction): string {
  switch (action) {
    case 'DETAILED_CHECK':
      return 'font-semibold text-emerald-800';
    case 'DESK_CHECK':
      return 'font-semibold text-sky-800';
    case 'VERIFY_DATA':
      return 'font-semibold text-red-700';
    case 'MONITOR':
      return 'text-slate-600';
  }
}

export function ScoringView({
  user,
  progress,
  activeRun,
  runs,
  onScored,
  onGoToData,
  onGoToOptimizer,
}: ScoringViewProps) {
  const canEdit = user.role === 'Planner';
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState<'ALL' | ReviewAction>('ALL');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const displayedRun = useMemo(() => {
    if (selectedRunId) {
      return runs.find((r) => r.id === selectedRunId) ?? activeRun ?? runs[0] ?? null;
    }
    return activeRun ?? runs[0] ?? null;
  }, [selectedRunId, runs, activeRun]);

  const isDisplayingActive = Boolean(displayedRun && displayedRun.id === progress.scoreId);
  const needsRescoring = progress.awardCount > 0 && progress.steps.scoring !== 'ready';

  const filteredScores = useMemo(() => {
    if (!displayedRun) return [];
    if (actionFilter === 'ALL') return displayedRun.scores;
    return displayedRun.scores.filter((s) => s.action === actionFilter);
  }, [displayedRun, actionFilter]);

  const handleRunScoring = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await runScoring(user.id);
      setSelectedRunId(created.id);
      await onScored();
      setNotice(
        `Saved scoring snapshot ${created.id} for revision r${created.revision} (${created.scores.length} records evaluated).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to execute scoring.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Exact Centavo Scoring
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Evaluates Award against ABC using exact integer centavos before rounding (Rule{' '}
            <code className="font-mono text-xs text-slate-800">{RULE_VERSION}</code>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <button
              type="button"
              disabled={busy || progress.awardCount === 0}
              onClick={handleRunScoring}
              className="rounded-md bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {busy
                ? 'Scoring…'
                : needsRescoring
                  ? `Run Scoring (Rev r${progress.revision})`
                  : 'Re-run Scoring Snapshot'}
            </button>
          )}
          {progress.steps.scoring === 'ready' && (
            <button
              type="button"
              onClick={onGoToOptimizer}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Continue to Optimizer →
            </button>
          )}
        </div>
      </div>

      {/* Exact Threshold Rules Reference */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h3 className="text-xs font-semibold text-slate-900">
          Deterministic Review Rules (Compared at Exact Centavo Precision)
        </h3>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3">
            <div className="font-semibold text-red-700">Above 100% · Verify Data</div>
            <div className="mt-1 font-mono tabular-nums text-slate-700">0 pts · 0 h (Excluded)</div>
            <p className="mt-1 text-[11px] text-slate-600">
              Award exceeds ABC; verify lot scope before any scheduled check.
            </p>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3">
            <div className="font-semibold text-emerald-800">98% to 100% · Detailed Check</div>
            <div className="mt-1 font-mono tabular-nums text-slate-700">6 pts · 4 h</div>
            <p className="mt-1 text-[11px] text-slate-600">
              Detailed review of contract amounts and procurement scope.
            </p>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3">
            <div className="font-semibold text-sky-800">95% to &lt;98% · Desk Check</div>
            <div className="mt-1 font-mono tabular-nums text-slate-700">4 pts · 2 h</div>
            <p className="mt-1 text-[11px] text-slate-600">
              Desk verification of published notice and award amounts.
            </p>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3">
            <div className="font-semibold text-slate-700">Below 95% · Monitor</div>
            <div className="mt-1 font-mono tabular-nums text-slate-700">0 pts · 0 h</div>
            <p className="mt-1 text-[11px] text-slate-600">
              Retained for routine monitoring; no scheduled review hours.
            </p>
          </div>
        </div>
      </section>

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
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={onGoToOptimizer}
            className="font-semibold underline underline-offset-2 whitespace-nowrap shrink-0"
          >
            Open Optimizer →
          </button>
        </div>
      )}

      {needsRescoring && (
        <div
          role="status"
          className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          Current working dataset is at <span className="font-mono font-semibold">r{progress.revision}</span>{' '}
          with no matching active score snapshot.{' '}
          {canEdit
            ? 'Click "Run Scoring" above to unlock the Optimizer for this revision.'
            : 'Ask a Planner to run Scoring for this revision.'}
        </div>
      )}

      {/* Snapshot Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-1 rounded-md bg-slate-100 p-1">
            {(['ALL', 'DETAILED_CHECK', 'DESK_CHECK', 'MONITOR', 'VERIFY_DATA'] as const).map(
              (key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActionFilter(key)}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    actionFilter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {key === 'ALL' ? 'All' : ACTION_LABELS[key]}
                </button>
              ),
            )}
          </div>

          {runs.length > 0 && (
            <div className="flex items-center gap-2 text-xs">
              <label htmlFor="score-run-select" className="text-slate-500">
                Snapshot:
              </label>
              <select
                id="score-run-select"
                value={displayedRun?.id ?? ''}
                onChange={(e) => setSelectedRunId(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-emerald-700 focus:outline-none"
              >
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    r{r.revision} · {r.scores.length} rows ·{' '}
                    {r.id === progress.scoreId ? 'Active' : 'Historical'} ({r.id.slice(0, 14)})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {progress.awardCount === 0 && !displayedRun ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900">No awards loaded to score</p>
            <p className="mt-1 text-xs text-slate-500">
              Load the synthetic fixture or upload a CSV in Step 1 before running exact centavo
              scoring.
            </p>
            <button
              type="button"
              onClick={onGoToData}
              className="mt-4 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              Go to Data Intake
            </button>
          </div>
        ) : !displayedRun ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900">
              {progress.awardCount} award record(s) ready for scoring
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Execute Scoring to compute exact priority points and estimated review hours.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2 text-xs text-slate-600">
              <div>
                <span className="font-medium text-slate-900">
                  {isDisplayingActive ? 'Active Score Run' : 'Historical Score Snapshot (Read-Only)'}
                </span>
                <span className="mx-1.5 text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono">Rev r{displayedRun.revision}</span>
                <span className="mx-1.5 text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span>{displayedRun.datasetLabel}</span>
              </div>
              <div className="font-mono tabular-nums">
                Eligible points:{' '}
                <span className="font-semibold text-slate-900">
                  {displayedRun.scores.reduce((s, r) => s + r.points, 0)} pts
                </span>{' '}
                · Total eligible hours:{' '}
                <span className="font-semibold text-slate-900">
                  {displayedRun.scores.reduce((s, r) => s + r.hours, 0)} h
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-2.5 font-medium">ID</th>
                    <th className="px-4 py-2.5 font-medium">Agency & Ref</th>
                    <th className="px-4 py-2.5 text-right font-medium">ABC</th>
                    <th className="px-4 py-2.5 text-right font-medium">Award</th>
                    <th className="px-4 py-2.5 text-right font-medium">Ratio</th>
                    <th className="px-4 py-2.5 font-medium">Action</th>
                    <th className="px-4 py-2.5 text-right font-medium">Points</th>
                    <th className="px-4 py-2.5 text-right font-medium">Hours</th>
                    <th className="px-4 py-2.5 font-medium">Explanation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredScores.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {row.id}
                      </td>
                      <td className="px-4 py-2.5 min-w-[180px]">
                        <div className="font-medium text-slate-900">{row.agency}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {row.refNo} · {row.date}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatCentavosPhp(row.abc)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatCentavosPhp(row.award)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {row.ratioPercent.toFixed(2)}%
                      </td>
                      <td className={`px-4 py-2.5 whitespace-nowrap ${actionTextClass(row.action)}`}>
                        {ACTION_LABELS[row.action]}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {row.points}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {row.hours} h
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 min-w-[240px]">{row.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
