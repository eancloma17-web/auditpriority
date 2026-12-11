import type { PipelineProgress, StepStatus } from '../core/types';
import type { NavRoute } from './LayoutShell';

interface PipelineBarProps {
  progress: PipelineProgress;
  activeRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
}

const STEPS: Array<{
  key: keyof PipelineProgress['steps'];
  route: NavRoute;
  num: string;
  label: string;
}> = [
  { key: 'data', route: 'data', num: '1', label: 'Data' },
  { key: 'scoring', route: 'scoring', num: '2', label: 'Scoring' },
  { key: 'optimizer', route: 'optimizer', num: '3', label: 'Optimizer' },
  { key: 'recommendations', route: 'recommendations', num: '4', label: 'Actions' },
  { key: 'reports', route: 'reports', num: '5', label: 'Reports' },
];

function stepNumberStyle(status: StepStatus, isCurrent: boolean): string {
  if (isCurrent) return 'bg-emerald-700 text-white';
  if (status === 'ready') return 'bg-emerald-100 text-emerald-800';
  if (status === 'stale') return 'bg-amber-100 text-amber-800';
  return 'bg-slate-100 text-slate-500';
}

function stepStateHint(status: StepStatus): string | null {
  if (status === 'stale') return 'Rescore';
  if (status === 'ready') return 'Done';
  return null;
}

export function PipelineBar({ progress, activeRoute, onNavigate }: PipelineBarProps) {
  return (
    <div className="no-print border-b border-slate-200 bg-white px-4 py-2.5 lg:px-8">
      <nav
        aria-label="Five-step prescriptive analytics workflow"
        className="mx-auto flex max-w-6xl items-center gap-1.5 overflow-x-auto"
      >
        {STEPS.map((step, index) => {
          const status = progress.steps[step.key];
          const isCurrent = activeRoute === step.route;
          const hint = stepStateHint(status);

          return (
            <div key={step.key} className="flex items-center shrink-0">
              <button
                type="button"
                onClick={() => onNavigate(step.route)}
                aria-current={isCurrent ? 'step' : undefined}
                className={`group flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 whitespace-nowrap shrink-0 ${
                  isCurrent
                    ? 'bg-emerald-50 text-emerald-950'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full font-mono text-[11px] font-semibold transition-colors ${stepNumberStyle(
                    status,
                    isCurrent,
                  )}`}
                >
                  {step.num}
                </span>
                <span className={isCurrent ? 'font-semibold text-emerald-950' : ''}>
                  {step.label}
                </span>
                {hint && !isCurrent && (
                  <span
                    className={`text-[11px] ${
                      status === 'stale' ? 'font-semibold text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    · {hint}
                  </span>
                )}
              </button>
              {index < STEPS.length - 1 && (
                <div
                  className={`mx-1 h-px w-4 shrink-0 ${
                    status === 'ready' ? 'bg-emerald-300' : 'bg-slate-200'
                  }`}
                  aria-hidden="true"
                />
              )}
            </div>
          );
        })}
      </nav>

      {progress.staleReason && (
        <div
          role="status"
          className="mx-auto mt-2.5 flex max-w-6xl flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900"
        >
          <span>{progress.staleReason}</span>
          {activeRoute !== 'scoring' && (
            <button
              type="button"
              onClick={() => onNavigate('scoring')}
              className="font-semibold text-amber-950 underline underline-offset-2 hover:text-amber-700 whitespace-nowrap shrink-0"
            >
              Rescore now →
            </button>
          )}
        </div>
      )}
    </div>
  );
}
