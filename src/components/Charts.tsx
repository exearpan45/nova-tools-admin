import React, { useState } from 'react';

interface BarRow {
  label: string;
  value: number;
  color?: string;
  sublabel?: string;
}

export const HorizontalBarChart: React.FC<{
  rows: BarRow[];
  emptyText?: string;
  valueSuffix?: string;
}> = ({ rows, emptyText = 'No data available.', valueSuffix = '' }) => {
  if (!rows.length) {
    return (
      <div className="flex h-44 items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        {emptyText}
      </div>
    );
  }
  const max = Math.max(...rows.map((r) => r.value), 1);

  return (
    <div className="space-y-3">
      {rows.map((row) => {
        const pct = Math.max(4, Math.round((row.value / max) * 100));
        return (
          <div key={row.label} className="space-y-1">
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                {row.label}
                {row.sublabel && (
                  <span className="ml-2 text-slate-400 dark:text-slate-500 font-normal">
                    {row.sublabel}
                  </span>
                )}
              </span>
              <span className="shrink-0 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                {row.value.toLocaleString()}
                {valueSuffix}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-sm bg-slate-100 dark:bg-slate-800/80">
              <div
                className="h-full rounded-sm transition-all duration-300"
                style={{
                  width: `${pct}%`,
                  backgroundColor: row.color || '#6366f1',
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

interface TrendPoint {
  label: string;
  primary: number;
  secondary?: number;
}

export const TrendLineChart: React.FC<{
  data: TrendPoint[];
  primaryLabel: string;
  secondaryLabel?: string;
  emptyText?: string;
}> = ({ data, primaryLabel, secondaryLabel, emptyText = 'Connect GA4 to view trend telemetry.' }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!data.length) {
    return (
      <div className="flex h-52 items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-sm text-slate-500 dark:text-slate-400">
        {emptyText}
      </div>
    );
  }

  const width = 640;
  const height = 210;
  const padX = 24;
  const padY = 20;
  const maxVal = Math.max(...data.map((d) => Math.max(d.primary, d.secondary || 0)), 1);

  const toCoords = (vals: number[]) =>
    vals.map((v, i) => {
      const x = data.length === 1 ? width / 2 : padX + (i / (data.length - 1)) * (width - padX * 2);
      const y = height - padY - (v / maxVal) * (height - padY * 2);
      return { x, y };
    });

  const primaryCoords = toCoords(data.map((d) => d.primary));
  const secondaryCoords = secondaryLabel ? toCoords(data.map((d) => d.secondary || 0)) : [];

  const pathFrom = (pts: Array<{ x: number; y: number }>) =>
    pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const areaFrom = (pts: Array<{ x: number; y: number }>) =>
    `${pathFrom(pts)} L${pts[pts.length - 1].x.toFixed(1)},${height - padY} L${pts[0].x.toFixed(1)},${height - padY} Z`;

  const activePoint = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-4 rounded-sm bg-indigo-500" />
            {primaryLabel}
          </span>
          {secondaryLabel && (
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-4 rounded-sm bg-cyan-500" />
              {secondaryLabel}
            </span>
          )}
        </div>
        {activePoint && (
          <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
            {activePoint.label} · {activePoint.primary.toLocaleString()}
            {secondaryLabel ? ` / ${(activePoint.secondary || 0).toLocaleString()}` : ''}
          </span>
        )}
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-52 overflow-visible" role="img" aria-label={primaryLabel}>
        <defs>
          <linearGradient id="novaAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6366f1" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#6366f1" stopOpacity="0.0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((step) => {
          const y = height - padY - step * (height - padY * 2);
          return (
            <line
              key={step}
              x1={padX}
              x2={width - padX}
              y1={y}
              y2={y}
              stroke="currentColor"
              className="text-slate-200 dark:text-slate-800/80"
              strokeDasharray="3 3"
            />
          );
        })}
        <path d={areaFrom(primaryCoords)} fill="url(#novaAreaGrad)" />
        <path d={pathFrom(primaryCoords)} fill="none" stroke="#6366f1" strokeWidth="2" />
        {secondaryCoords.length > 0 && (
          <path d={pathFrom(secondaryCoords)} fill="none" stroke="#06b6d4" strokeWidth="1.75" />
        )}
        {primaryCoords.map((pt, i) => (
          <g key={i}>
            <circle
              cx={pt.x}
              cy={pt.y}
              r={hoverIdx === i ? 5 : 3}
              fill="#6366f1"
              className="transition-all cursor-pointer"
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
            />
          </g>
        ))}
      </svg>
    </div>
  );
};
