import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

interface BellCurveChartProps {
  score: number;
  mean?: number;
  sd?: number;
  height?: number;
}

export function BellCurveChart({
  score,
  mean = 100,
  sd = 15,
  height = 220,
}: BellCurveChartProps) {
  const data = useMemo(() => {
    const pts = [];
    for (let x = 55; x <= 145; x += 3) {
      const z = (x - mean) / sd;
      const density = Number(((Math.exp(-0.5 * z * z) / (sd * Math.sqrt(2 * Math.PI))) * 100).toFixed(3));
      pts.push({
        score: x,
        density,
        belowUser: x <= score ? density : null,
      });
    }
    return pts;
  }, [score, mean, sd]);

  const snappedScore = Math.round(score / 3) * 3;

  return (
    <div className="w-full" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 18, right: 16, left: 0, bottom: 4 }}>
          <defs>
            <linearGradient id="curveBase" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#94A3B8" stopOpacity={0.22} />
              <stop offset="95%" stopColor="#94A3B8" stopOpacity={0.02} />
            </linearGradient>
            <linearGradient id="curveHighlight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#1D4ED8" stopOpacity={0.28} />
              <stop offset="95%" stopColor="#1D4ED8" stopOpacity={0.04} />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="score"
            type="number"
            domain={[55, 145]}
            ticks={[70, 85, 100, 115, 130, 145]}
            tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono, monospace' }}
            axisLine={{ stroke: '#E2E8F0' }}
            tickLine={false}
          />
          <YAxis hide />
          <Tooltip
            formatter={(val: unknown) => [`${Number(val).toFixed(2)}% relative density`, 'Distribution']}
            labelFormatter={(lbl) => `Scale Index ${lbl}`}
            contentStyle={{
              backgroundColor: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: '8px',
              fontSize: '12px',
            }}
          />
          <Area
            type="monotone"
            dataKey="density"
            stroke="#94A3B8"
            strokeWidth={1.75}
            fill="url(#curveBase)"
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="belowUser"
            stroke="#1D4ED8"
            strokeWidth={2}
            fill="url(#curveHighlight)"
            isAnimationActive={false}
          />
          <ReferenceLine
            x={snappedScore}
            stroke="#1D4ED8"
            strokeDasharray="4 3"
            strokeWidth={2}
            label={{
              value: `Score: ${score}`,
              position: 'top',
              fill: '#1D4ED8',
              fontSize: 12,
              fontWeight: 600,
            }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
