import { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { DispositionChart, type DispositionSegment } from '../components/DispositionChart';
import { exportPlanToCsv, formatCentavosPhp } from '../core/csv';
import { report } from '../core/pipeline';
import type { PipelineProgress, PlanRecord, ReportSnapshot } from '../core/types';

interface ReportsViewProps {
  progress: PipelineProgress;
  plans: PlanRecord[];
  selectedPlanId: string | null;
  onSelectPlanId: (planId: string) => void;
  onGoToOptimizer: () => void;
}

export function ReportsView({
  progress,
  plans,
  selectedPlanId,
  onSelectPlanId,
  onGoToOptimizer,
}: ReportsViewProps) {
  const effectivePlanId = selectedPlanId ?? progress.planId ?? plans[0]?.id ?? null;
  const [snapshot, setSnapshot] = useState<ReportSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!effectivePlanId) {
      setSnapshot(null);
      return;
    }
    setLoading(true);
    setError(null);
    report(effectivePlanId)
      .then((res) => {
        if (!cancelled) setSnapshot(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load saved report.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [effectivePlanId, plans]);

  const handleExportCsv = () => {
    if (!snapshot) return;
    const csvContent = exportPlanToCsv(snapshot.plan);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `auditpriority-report-r${snapshot.plan.revision}-${snapshot.plan.budget}h-${snapshot.plan.id.slice(0, 14)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    window.print();
  };

  if (!effectivePlanId || plans.length === 0) {
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">Saved Plan Reports</h2>
          <p className="mt-1 text-sm text-slate-600">
            Reports render directly from immutable saved plan snapshots.
          </p>
        </div>
        <section className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-900">No saved reports yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Save an optimized plan in Step 3 to generate a reportable schedule with CSV export
            and clean print-to-PDF formatting.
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

  const segments: DispositionSegment[] = snapshot
    ? [
        {
          key: 'selected',
          label: 'Selected for Review',
          count: snapshot.counts.selectedCount,
          points: snapshot.plan.totalPoints,
          hours: snapshot.plan.hoursUsed,
          colorClass: 'bg-emerald-700',
          swatchHex: '#047857',
          note: 'Included in this saved schedule',
        },
        {
          key: 'deferred',
          label: 'Deferred (Eligible)',
          count: snapshot.counts.deferredCount,
          points: snapshot.plan.rows
            .filter((r) => r.disposition === 'DEFERRED')
            .reduce((s, r) => s + r.points, 0),
          hours: snapshot.plan.rows
            .filter((r) => r.disposition === 'DEFERRED')
            .reduce((s, r) => s + r.hours, 0),
          colorClass: 'bg-amber-600',
          swatchHex: '#D97706',
          note: 'Eligible review not selected at this hour budget',
        },
        {
          key: 'monitor',
          label: 'Monitor (<95%)',
          count: snapshot.counts.monitorCount,
          points: 0,
          hours: 0,
          colorClass: 'bg-slate-400',
          swatchHex: '#94A3B8',
          note: 'Below 95% of ABC',
        },
        {
          key: 'verify',
          label: 'Verify Data (>100%)',
          count: snapshot.counts.verifyCount,
          points: 0,
          hours: 0,
          colorClass: 'bg-red-600',
          swatchHex: '#DC2626',
          note: 'Above ABC; excluded pending scope verification',
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* Screen Controls (hidden in print) */}
      <div className="no-print flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Saved Plan Reports
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Immutable snapshot reporting. Historical reports remain intact after later data
            edits and rescoring.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="report-plan-select" className="text-xs text-slate-600">
            Saved snapshot:
          </label>
          <select
            id="report-plan-select"
            value={effectivePlanId}
            onChange={(e) => onSelectPlanId(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-emerald-700 focus:outline-none"
          >
            {plans.map((p) => {
              const sel = p.rows
                .filter((r) => r.selected)
                .map((r) => r.id)
                .join('+');
              return (
                <option key={p.id} value={p.id}>
                  r{p.revision} · {p.budget}h ({sel || 'None'}, {p.totalPoints} pts) ·{' '}
                  {p.id === progress.planId ? 'Active' : 'Historical'}
                </option>
              );
            })}
          </select>

          <button
            type="button"
            disabled={!snapshot}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            disabled={!snapshot}
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Print / PDF</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          {error}
        </div>
      )}

      {loading || !snapshot ? (
        <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
          Loading saved report snapshot…
        </div>
      ) : (
        <article className="space-y-6 rounded-lg border border-slate-200 bg-white p-6 print-container">
          {/* Formal Report Header */}
          <header className="border-b border-slate-200 pb-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-emerald-700">
                  AuditPriority PH · Prescriptive Procurement Review Plan Report
                </p>
                <h3 className="mt-1 text-lg font-bold text-slate-900">
                  {snapshot.plan.budget}-Hour Review Schedule — Revision r{snapshot.plan.revision}
                </h3>
              </div>
              <div className="text-right font-mono text-xs text-slate-600">
                <div>{snapshot.isActivePlan ? 'Active Plan Snapshot' : 'Historical Snapshot (Immutable)'}</div>
                <div className="text-[11px] text-slate-500">
                  {new Date(snapshot.plan.at).toLocaleString()}
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span>
                Dataset:{' '}
                <strong
                  className={
                    snapshot.plan.datasetKind === 'synthetic'
                      ? 'text-amber-800'
                      : 'text-slate-900'
                  }
                >
                  {snapshot.plan.datasetKind === 'synthetic' ? 'SYNTHETIC' : 'REAL'} —{' '}
                  {snapshot.plan.datasetLabel}
                </strong>
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="font-mono">Plan ID: {snapshot.plan.id}</span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="font-mono">Rule: {snapshot.plan.ruleVersion}</span>
            </div>
          </header>

          {/* Summary KPI Grid */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 border-b border-slate-200 pb-5">
            <div>
              <p className="text-xs text-slate-500">Hours Used / Budget</p>
              <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                {snapshot.plan.hoursUsed} / {snapshot.plan.budget} h
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Total Priority Points</p>
              <p className="mt-1 font-mono text-lg font-semibold text-emerald-800 tabular-nums">
                {snapshot.plan.totalPoints} / {snapshot.plan.eligiblePoints} pts
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Eligible Point Coverage</p>
              <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                {snapshot.plan.coveragePercent === null
                  ? 'N/A'
                  : `${snapshot.plan.coveragePercent.toFixed(1)}%`}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Selected Reviews</p>
              <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                {snapshot.counts.selectedCount} / {snapshot.counts.eligibleRecords} eligible
              </p>
            </div>
          </div>

          {/* Decision Status Tally + Disposition Chart */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            <div className="lg:col-span-8">
              <DispositionChart
                embedded
                title="Plan Disposition Breakdown"
                subtitle="Counts, priority points, and hours from this immutable saved plan"
                segments={segments}
              />
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 lg:col-span-4">
              <h4 className="text-xs font-semibold text-slate-900">
                Selected Review Statuses
              </h4>
              <dl className="mt-3 space-y-2 text-xs">
                {(['Proposed', 'Accepted', 'Completed', 'Rejected'] as const).map((status) => (
                  <div key={status} className="flex items-center justify-between">
                    <dt className="text-slate-600">{status}</dt>
                    <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                      {snapshot.statusCounts[status]}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="mt-4 border-t border-slate-200 pt-3 text-[11px] text-slate-500">
                Selected IDs:{' '}
                <span className="font-mono font-medium text-slate-800">
                  {snapshot.plan.rows
                    .filter((r) => r.selected)
                    .map((r) => r.id)
                    .join(', ') || 'None'}
                </span>
              </div>
            </div>
          </div>

          {/* Complete Saved Plan Schedule Table */}
          <div>
            <h4 className="mb-3 text-sm font-semibold text-slate-900">
              Complete Plan Schedule ({snapshot.plan.rows.length} records)
            </h4>
            <div className="overflow-x-auto rounded-md border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3 py-2 font-medium">ID</th>
                    <th className="px-3 py-2 font-medium">Ref & Agency</th>
                    <th className="px-3 py-2 text-right font-medium">ABC</th>
                    <th className="px-3 py-2 text-right font-medium">Award</th>
                    <th className="px-3 py-2 text-right font-medium">Ratio</th>
                    <th className="px-3 py-2 font-medium">Action</th>
                    <th className="px-3 py-2 text-right font-medium">Pts</th>
                    <th className="px-3 py-2 text-right font-medium">Hrs</th>
                    <th className="px-3 py-2 font-medium">Disposition</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshot.plan.rows.map((row) => (
                    <tr key={row.id} className={row.selected ? 'bg-emerald-50/35' : ''}>
                      <td className="px-3 py-2 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {row.id}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-900">{row.agency}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {row.refNo} · {row.sourceRef}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatCentavosPhp(row.abc)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatCentavosPhp(row.award)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {row.ratioPercent.toFixed(2)}%
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                        {row.action}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {row.points}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                        {row.hours}
                      </td>
                      <td className="px-3 py-2 font-semibold whitespace-nowrap">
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
                      <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                        {row.status ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mandatory Review Disclaimer */}
          <footer className="border-t border-slate-200 pt-4 text-xs leading-relaxed text-slate-600">
            <p className="font-semibold text-slate-800">Scope & Interpretation Disclaimer</p>
            <p className="mt-1">{snapshot.disclaimer}</p>
          </footer>
        </article>
      )}
    </div>
  );
}
