'use client';

import { useTheme } from '@mui/material';
import { Area, Bar, CartesianGrid, Cell, ComposedChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useId } from 'react';
import { statusLabels } from './StatusChip';
import type { OrdersByStatus, RevenueByDay } from '@/types';

export const formatDashboardNumber = (value: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(value);
const companionColors = ['#E98A36', '#2A83B8', '#D95A6F', '#75B95C', '#B771BC', '#E2B13C'];

function ExtrudedBar(props: { x?: number; y?: number; width?: number; height?: number; fill?: string; topFill?: string; sideFill?: string }) {
  const { x = 0, y = 0, width = 0, height = 0, fill = '#3D7965', topFill = '#A7C5B6', sideFill = '#315D4D' } = props;
  if (height <= 0 || width <= 0) return <g />;
  const depth = Math.min(6, width * .32);
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} fill={fill} rx={2} />
      <path d={`M${x},${y} l${depth},${-depth} h${width} l${-depth},${depth}Z`} fill={topFill} />
      <path d={`M${x + width},${y} l${depth},${-depth} v${height} l${-depth},${depth}Z`} fill={sideFill} />
    </g>
  );
}

export function RevenueChart({ data, mode, animate }: { data: RevenueByDay[]; mode: '2d' | '3d'; animate: boolean }) {
  const theme = useTheme();
  const gradientId = `revenue-${useId().replace(/:/g, '')}`;
  return (
    <div className="dashboard-chart" role="img" aria-label={`Montants des commandes sur ${data.length} jours, affichage ${mode === '3d' ? 'en relief' : 'courbe'}`}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <ComposedChart data={data} margin={{ top: 18, right: 12, bottom: 0, left: -14 }} accessibilityLayer>
          <defs><linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={theme.palette.primary.main} stopOpacity={.25} /><stop offset="100%" stopColor={theme.palette.primary.main} stopOpacity={.01} /></linearGradient></defs>
          <CartesianGrid vertical={false} stroke={theme.palette.text.secondary} strokeOpacity={.09} />
          <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: theme.palette.text.secondary, fontSize: 10 }} minTickGap={32} tickMargin={10} tickFormatter={(value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} />
          <YAxis axisLine={false} tickLine={false} tick={{ fill: theme.palette.text.secondary, fontSize: 10 }} tickFormatter={(value: number) => new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 }).format(value)} width={64} />
          <Tooltip
            cursor={{ fill: theme.palette.action.hover, stroke: theme.palette.primary.main, strokeOpacity: .2 }}
            content={({ active, payload, label }) => active && payload?.length ? <div className="chart-tooltip">{new Date(`${String(label)}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}<strong>{formatDashboardNumber(Number(payload[0].value))} MGA</strong><span>{Number(payload[0].payload.orders)} commande(s)</span></div> : null}
          />
          {mode === '3d'
            ? <Bar dataKey="revenue" name="Montant des commandes" fill={theme.palette.primary.main} shape={<ExtrudedBar topFill={theme.palette.primary.light} sideFill={theme.palette.primary.dark} />} maxBarSize={32} isAnimationActive={animate} animationDuration={650} />
            : <Area type="monotone" dataKey="revenue" name="Montant des commandes" stroke={theme.palette.primary.main} strokeWidth={2.5} fill={`url(#${gradientId})`} activeDot={{ r: 5, strokeWidth: 0 }} isAnimationActive={animate} animationDuration={650} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function StatusChart({ data, mode, animate }: { data: OrdersByStatus[]; mode: '2d' | '3d'; animate: boolean }) {
  const theme = useTheme();
  const statusColors = [theme.palette.primary.main, theme.palette.primary.light, theme.palette.primary.dark, ...companionColors];
  const total = data.reduce((sum, entry) => sum + entry.count, 0);
  const chartData = data.filter((entry) => entry.count > 0).map((entry) => ({ ...entry, label: statusLabels[entry.status] || entry.status }));
  if (!total) return <div className="dashboard-empty-chart"><strong>Aucune commande pour le moment</strong><span>La répartition apparaîtra après votre première commande.</span></div>;
  return (
    <>
      <div className={`donut-stage ${mode === '3d' ? 'is-3d' : ''}`} role="img" aria-label={`Répartition de ${total} commandes par statut`}>
        <div className="donut-face">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <PieChart>
              <Pie data={chartData} cx="50%" cy="50%" innerRadius={65} outerRadius={88} paddingAngle={chartData.length > 1 ? 3 : 0} cornerRadius={4} dataKey="count" nameKey="label" stroke="none" isAnimationActive={animate} animationDuration={650}>
                {chartData.map((entry, index) => <Cell key={entry.status} fill={statusColors[index % statusColors.length]} />)}
              </Pie>
              <Tooltip content={({ active, payload }) => active && payload?.length ? <div className="chart-tooltip">{String(payload[0].name)}<strong>{Number(payload[0].value)} commande(s)</strong></div> : null} />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div className="donut-center"><strong>{formatDashboardNumber(total)}</strong><span>commandes</span></div>
      </div>
      <div className="donut-legend">
        {chartData.map((entry, index) => <div key={entry.status} className="donut-legend-item"><i className="donut-legend-dot" style={{ background: statusColors[index % statusColors.length] }} /><span>{entry.label}</span><strong>{entry.count}</strong></div>)}
      </div>
    </>
  );
}
