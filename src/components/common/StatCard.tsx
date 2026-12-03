'use client';

import { Box, Card, CardContent, Typography } from '@mui/material';
import type { ReactNode } from 'react';

interface StatCardProps {
  title: string;
  value: string | number;
  icon: ReactNode;
  color: string;
  bgColor: string;
  trend?: number;
  subtitle?: string;
}

export default function StatCard({ title, value, icon, trend, subtitle }: StatCardProps) {
  return (
    <Card className="stat-card" elevation={0} sx={{ height: '100%' }}>
      <CardContent sx={{ position: 'relative' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2 }}>
          <Box className="stat-card-icon" sx={{ display: 'grid', placeItems: 'center', width: 38, height: 38, borderRadius: 2.5, color: 'primary.main', bgcolor: 'var(--workspace-tint)', flexShrink: 0, '& svg': { fontSize: 20 } }}>
            {icon}
          </Box>
          <Typography variant="body2" color="text.secondary" fontWeight={650}>{title}</Typography>
        </Box>
        <Typography className="stat-card-value" variant="h4" sx={{ fontSize: 'clamp(1.25rem, 1.8vw, 1.8rem)', overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums', mb: .75 }}>
          {typeof value === 'number' ? value.toLocaleString('fr-FR') : value}
        </Typography>
        {(trend !== undefined || subtitle) && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            {trend !== undefined && <Typography variant="caption" color={trend >= 0 ? 'success.main' : 'error.main'} fontWeight={750}>{trend >= 0 ? '+' : ''}{trend}%</Typography>}
            {subtitle && <Typography variant="caption" color="text.secondary">{subtitle}</Typography>}
          </Box>
        )}
      </CardContent>
    </Card>
  );
}
