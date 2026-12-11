export interface DispositionSegment {
  key: string;
  label: string;
  count: number;
  points: number;
  hours: number;
  colorClass: string;
  swatchHex: string;
  note: string;
}

interface DispositionChartProps {
  title: string;
  subtitle?: string;
  segments: DispositionSegment[];
  embedded?: boolean;
}

export function DispositionChart({
  title,
  subtitle,
  segments,
  embedded = false,
}: DispositionChartProps) {
  const total = segments.reduce((sum, s) => sum + s.count, 0);

  return (
    <section
      className={
        embedded
          ? 'bg-white'
          : 'rounded-lg border border-slate-200 bg-white p-5'
      }
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
        <span className="font-mono text-xs text-slate-500 tabular-nums">
          Total: {total} {total === 1 ? 'record' : 'records'}
        </span>
      </div>

      {total === 0 ? (
        <div className="mt-4 rounded-md border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
          No scored or planned records available yet.
        </div>
      ) : (
        <>
          <div
            className="mt-4 flex h-4 w-full overflow-hidden rounded-sm bg-slate-100"
            role="img"
            aria-label={`${title}: ${segments
              .map((s) => `${s.label} ${s.count}`)
              .join(', ')}`}
          >
            {segments.map((seg) => {
              if (seg.count === 0) return null;
              const widthPct = (seg.count / total) * 100;
              return (
                <div
                  key={seg.key}
                  style={{ width: `${widthPct}%`, backgroundColor: seg.swatchHex }}
                  title={`${seg.label}: ${seg.count} (${widthPct.toFixed(1)}%)`}
                  className="h-full transition-opacity hover:opacity-90"
                />
              );
            })}
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Category</th>
                  <th className="px-3 py-2 text-right font-medium">Records</th>
                  <th className="px-3 py-2 text-right font-medium">Share</th>
                  <th className="px-3 py-2 text-right font-medium">Points</th>
                  <th className="pl-3 py-2 text-right font-medium">Est. Hours</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {segments.map((seg) => {
                  const pct = total > 0 ? (seg.count / total) * 100 : 0;
                  return (
                    <tr key={seg.key} className="text-slate-700">
                      <td className="py-2 pr-3">
                        <div className="flex items-center gap-2">
                          <span
                            className="inline-block h-2.5 w-2.5 shrink-0 rounded-xs"
                            style={{ backgroundColor: seg.swatchHex }}
                            aria-hidden="true"
                          />
                          <div>
                            <div className="font-medium text-slate-900">{seg.label}</div>
                            <div className="text-[11px] text-slate-500">{seg.note}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-medium text-slate-900">
                        {seg.count}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                        {pct.toFixed(1)}%
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                        {seg.points}
                      </td>
                      <td className="pl-3 py-2 text-right font-mono tabular-nums text-slate-700">
                        {seg.hours} h
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
