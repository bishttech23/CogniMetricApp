import React, { useId } from 'react';

export interface VisualShapeCell {
  shape?: 'circle' | 'square' | 'triangle' | 'diamond' | 'hex' | 'cross' | 'bar' | 'ring' | 'grid3';
  fill?: 'solid' | 'outline' | 'striped' | 'half';
  color?: string;
  rotation?: number;
  count?: number;
  size?: 'sm' | 'md' | 'lg';
  dots?: number[];
  missing?: boolean;
}

export interface VisualSpec {
  type: 'matrix3x3' | 'sequence4' | 'rotation_pair' | 'grid_cell' | 'option_cell';
  cells?: VisualShapeCell[];
  cell?: VisualShapeCell;
  caption?: string;
}

function renderSingleShape(
  cell: VisualShapeCell,
  stripeId: string,
  cx: number,
  cy: number,
  scale = 1
) {
  const color = cell.color || '#1D4ED8';
  const fillStyle =
    cell.fill === 'outline'
      ? 'none'
      : cell.fill === 'striped'
        ? `url(#${stripeId})`
        : color;
  const strokeWidth = cell.fill === 'outline' ? 2.4 : 1.5;
  const sizeFactor = cell.size === 'sm' ? 0.62 : cell.size === 'lg' ? 1.15 : 0.88;
  const r = 16 * scale * sizeFactor;
  const transform = `translate(${cx}, ${cy}) rotate(${cell.rotation || 0})`;

  switch (cell.shape) {
    case 'circle':
      return (
        <g transform={transform}>
          <circle r={r} fill={fillStyle} stroke={color} strokeWidth={strokeWidth} />
        </g>
      );
    case 'square':
      return (
        <g transform={transform}>
          <rect
            x={-r}
            y={-r}
            width={r * 2}
            height={r * 2}
            rx={2}
            fill={fillStyle}
            stroke={color}
            strokeWidth={strokeWidth}
          />
        </g>
      );
    case 'triangle':
      return (
        <g transform={transform}>
          <polygon
            points={`0,${-r * 1.1} ${r * 1.05},${r * 0.9} ${-r * 1.05},${r * 0.9}`}
            fill={fillStyle}
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
        </g>
      );
    case 'diamond':
      return (
        <g transform={transform}>
          <polygon
            points={`0,${-r * 1.15} ${r * 1.05},0 0,${r * 1.15} ${-r * 1.05},0`}
            fill={fillStyle}
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
        </g>
      );
    case 'bar': {
      const barH = 38 * scale * sizeFactor;
      const barW = 8 * scale;
      return (
        <g transform={transform}>
          <rect
            x={-barW / 2}
            y={-barH / 2}
            width={barW}
            height={barH}
            rx={barW / 2}
            fill={fillStyle}
            stroke={color}
            strokeWidth={1.2}
          />
        </g>
      );
    }
    default:
      return null;
  }
}

function CellSvg({ cell, size = 84 }: { cell: VisualShapeCell; size?: number }) {
  const uid = useId();
  const stripeId = `stripe-${uid}`;
  const color = cell.color || '#1D4ED8';

  if (cell.missing) {
    return (
      <div
        style={{ width: size, height: size }}
        className="flex items-center justify-center rounded-lg border-2 border-dashed border-blue-400 bg-blue-50/50 text-xl font-bold text-blue-700 font-mono"
        aria-label="Missing figure"
      >
        ?
      </div>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className="rounded-lg border border-slate-200 bg-white shrink-0"
      role="img"
      aria-label="Geometric reasoning cell"
    >
      <defs>
        <pattern
          id={stripeId}
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <line x1="0" y1="0" x2="0" y2="6" stroke={color} strokeWidth="2.4" />
        </pattern>
      </defs>

      {cell.shape === 'grid3' ? (
        <g>
          {[0, 1, 2].map((row) =>
            [0, 1, 2].map((col) => {
              const idx = row * 3 + col;
              const active = cell.dots?.includes(idx);
              const x = 14 + col * 24;
              const y = 14 + row * 24;
              return (
                <g key={idx}>
                  <rect
                    x={x}
                    y={y}
                    width={22}
                    height={22}
                    rx={3}
                    fill={active ? '#EFF6FF' : '#F8FAFC'}
                    stroke="#CBD5E1"
                    strokeWidth="1"
                  />
                  {active && <circle cx={x + 11} cy={y + 11} r={6} fill={color} />}
                </g>
              );
            })
          )}
        </g>
      ) : cell.count && cell.count > 1 ? (
        <g>
          {cell.count === 2 && (
            <>
              {renderSingleShape(cell, stripeId, 32, 50, 0.72)}
              {renderSingleShape(cell, stripeId, 68, 50, 0.72)}
            </>
          )}
          {cell.count === 3 && (
            <>
              {renderSingleShape(cell, stripeId, 50, 29, 0.62)}
              {renderSingleShape(cell, stripeId, 28, 69, 0.62)}
              {renderSingleShape(cell, stripeId, 72, 69, 0.62)}
            </>
          )}
        </g>
      ) : (
        renderSingleShape(cell, stripeId, 50, 50, 1.05)
      )}
    </svg>
  );
}

export function VisualPuzzleSvg({ spec, compact = false }: { spec: VisualSpec; compact?: boolean }) {
  if (spec.type === 'option_cell' && spec.cell) {
    return <CellSvg cell={spec.cell} size={compact ? 58 : 70} />;
  }

  if (spec.type === 'grid_cell' && spec.cell) {
    return (
      <div className="flex flex-col items-center gap-3 py-2">
        <CellSvg cell={spec.cell} size={136} />
        {spec.caption && <p className="text-xs text-slate-500">{spec.caption}</p>}
      </div>
    );
  }

  if (spec.type === 'matrix3x3' && spec.cells) {
    return (
      <div className="flex flex-col items-center gap-2 py-2">
        <div className="grid grid-cols-3 gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
          {spec.cells.map((cell, i) => (
            <CellSvg key={i} cell={cell} size={compact ? 72 : 88} />
          ))}
        </div>
      </div>
    );
  }

  if (spec.type === 'sequence4' && spec.cells) {
    return (
      <div className="flex flex-wrap items-center justify-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
        {spec.cells.map((cell, i) => (
          <React.Fragment key={i}>
            <CellSvg cell={cell} size={compact ? 64 : 80} />
            {i < spec.cells!.length - 1 && (
              <span className="text-slate-400 font-mono text-sm select-none" aria-hidden="true">
                →
              </span>
            )}
          </React.Fragment>
        ))}
      </div>
    );
  }

  return null;
}
