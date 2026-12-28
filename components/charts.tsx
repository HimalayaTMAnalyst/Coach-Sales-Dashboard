'use client';

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis, Cell, LabelList } from 'recharts';

const GREEN = '#006b54';
const TARGET = '#7f8c86';
const GRID = '#edf1ed';
const AXIS = { fontSize: 11, fill: '#6d7b76' };

function idr(v: number) {
  if (Math.abs(v) >= 1e9) return `${(v / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 2 })} M`;
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 0 })} jt`;
  return v.toLocaleString('id-ID');
}

interface TrendPoint { day: string; label: string; actual: number | null; target: number }

/** ST-02: cumulative actual (solid green) vs pro-rata target (dashed neutral reference). One y-axis. */
export function TrendChart({ data, targetDummy = false }: { data: TrendPoint[]; targetDummy?: boolean }) {
  const star = targetDummy ? '*' : '';
  const last = [...data].reverse().find((d) => d.actual !== null);
  return <>
    <div className="chart-box" role="img" aria-label={`Actual kumulatif ${last ? idr(last.actual!) : '0'} vs target pro-rata ${last ? idr(last.target) : '0'} per hari kerja`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 54, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#dfe7df' }} interval="preserveStartEnd" minTickGap={14} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={idr} width={52} />
          <Tooltip
            cursor={{ stroke: '#a9beb2', strokeWidth: 1 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as TrendPoint;
              return <div className="chart-tip">
                <strong>Tanggal {p.label}</strong>
                <div>Actual kumulatif <b>{p.actual === null ? '—' : `Rp ${idr(p.actual)}`}</b></div>
                <div>Target pro-rata{star} <b>Rp {idr(p.target)}</b></div>
                {p.actual !== null && <div>Selisih <b>{p.actual - p.target >= 0 ? '+' : '−'}Rp {idr(Math.abs(p.actual - p.target))}</b></div>}
              </div>;
            }}
          />
          <Line type="linear" dataKey="target" stroke={TARGET} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false}>
            <LabelList dataKey="target" content={({ x, y, index }) => index === data.length - 1 ? <text x={Number(x) + 6} y={Number(y) + 4} fontSize={11} fill="#4d5d57">{`Target${star}`}</text> : null} />
          </Line>
          <Line type="monotone" dataKey="actual" stroke={GREEN} strokeWidth={2.5} dot={false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} connectNulls={false} isAnimationActive={false}>
            <LabelList dataKey="actual" content={({ x, y, index }) => last && data[index as number]?.day === last.day ? <text x={Number(x) + 6} y={Number(y) + 4} fontSize={11} fontWeight={700} fill="#17352c">Actual</text> : null} />
          </Line>
        </LineChart>
      </ResponsiveContainer>
    </div>
    <div className="chart-legend"><span><i />Actual kumulatif MTD</span><span><i className="target" />Target pro-rata hari kerja</span></div>
  </>;
}

interface MatrixPoint { name: string; compliance: number; achievement: number; status: string }
const STATUS_COLOR: Record<string, string> = { on_track: '#1f8a5b', at_risk: '#d08a1c', off_track: '#bd493f', pending: '#98a39f' };

/** MD-04: activity compliance (x) vs projected achievement (y); quadrants reveal effort/result mismatch. */
export function MatrixChart({ data, threshold }: { data: MatrixPoint[]; threshold: number }) {
  // Fit axes to the data (with the reference lines kept in view) so points don't collapse into a corner.
  const xs = data.map((d) => d.compliance);
  const ys = data.map((d) => d.achievement);
  const xDomain = [Math.max(0, Math.floor((Math.min(80, ...xs) - 5) / 5) * 5), Math.min(100, Math.ceil((Math.max(...xs) + 3) / 5) * 5)];
  const yDomain = [Math.floor((Math.min(threshold, ...ys) - 5) / 5) * 5, Math.ceil((Math.max(100, ...ys) + 5) / 5) * 5];
  return <div className="chart-box" role="img" aria-label="Matrix achievement vs activity compliance per area">
    <ResponsiveContainer width="100%" height="100%">
      <ScatterChart margin={{ top: 14, right: 24, bottom: 18, left: 0 }}>
        <CartesianGrid stroke={GRID} />
        <XAxis type="number" dataKey="compliance" name="Compliance" domain={xDomain} tick={AXIS} tickFormatter={(v) => `${v}%`} label={{ value: 'Activity compliance', position: 'insideBottom', offset: -10, fontSize: 11, fill: '#6d7b76' }} />
        <YAxis type="number" dataKey="achievement" name="Projected" domain={yDomain} tick={AXIS} tickFormatter={(v) => `${v}%`} width={44} />
        <ZAxis range={[140, 140]} />
        <ReferenceLine y={threshold} stroke={TARGET} strokeDasharray="5 4" label={{ value: `${threshold}%`, position: 'right', fontSize: 10, fill: '#6d7b76' }} />
        <ReferenceLine x={80} stroke={TARGET} strokeDasharray="5 4" />
        <Tooltip cursor={false} content={({ active, payload }) => {
          if (!active || !payload?.length) return null;
          const p = payload[0].payload as MatrixPoint;
          return <div className="chart-tip"><strong>{p.name}</strong><div>Compliance <b>{p.compliance.toFixed(0)}%</b></div><div>Projected <b>{p.achievement.toFixed(1)}%</b></div></div>;
        }} />
        <Scatter data={data} isAnimationActive={false}>
          {data.map((d) => <Cell key={d.name} fill={STATUS_COLOR[d.status] ?? GREEN} stroke="#fff" strokeWidth={2} />)}
          <LabelList dataKey="name" position="top" offset={10} style={{ fontSize: 11, fill: '#17352c', fontWeight: 650 }} />
        </Scatter>
      </ScatterChart>
    </ResponsiveContainer>
  </div>;
}
