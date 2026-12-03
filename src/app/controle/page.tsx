'use client';

import Header from '@/components/layout/Header';
import Sidebar from '@/components/layout/Sidebar';
import { useAuthStore } from '@/stores/authStore';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import ErrorRoundedIcon from '@mui/icons-material/ErrorRounded';
import InfoRoundedIcon from '@mui/icons-material/InfoRounded';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Divider,
  LinearProgress,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Stack,
  Typography,
  alpha,
  useTheme,
} from '@mui/material';
import { useCallback, useEffect, useState } from 'react';

interface AuditIssue {
  severity: 'error' | 'warning' | 'info';
  code: string;
  title: string;
  details: string[];
}

interface AuditResult {
  issues: AuditIssue[];
  summary: { total: number; errors: number; warnings: number; healthy: boolean };
}

const severityConfig = {
  error: { color: '#dc2626', icon: <ErrorRoundedIcon />, label: 'Critique' },
  warning: { color: '#ea580c', icon: <WarningAmberRoundedIcon />, label: 'Attention' },
  info: { color: '#0d9488', icon: <InfoRoundedIcon />, label: 'Information' },
};

export default function ControlePage() {
  const { selectedUserId } = useAuthStore();
  const theme = useTheme();
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<AuditResult | null>(null);

  const runAudit = useCallback(() => {
    if (!selectedUserId) return;
    setLoading(true);
    fetch(`/api/stock/audit?userId=${selectedUserId}`)
      .then((res) => res.json())
      .then((data) => setResult(data.issues ? data : { issues: [], summary: { total: 0, errors: 0, warnings: 0, healthy: true } }))
      .catch((err) => console.error(err))
      .finally(() => setLoading(false));
  }, [selectedUserId]);

  useEffect(() => {
    runAudit();
  }, [runAudit]);

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default' }}>
      <Sidebar />
      <Box sx={{ flex: 1, overflow: 'auto' }}>
        <Header title="Contrôle de cohérence" subtitle="Détection des failles qui risquent de fausser les calculs de stock et de statistiques" />
        {loading && <LinearProgress />}

        <Box sx={{ p: 3, maxWidth: 1100, mx: 'auto' }}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
            <Typography variant="body1" color="text.secondary">
              Vérifie que le stock réel correspond bien à : acheté − vendu − attente − confirmé, et que chaque vente est rattachée à une facture.
            </Typography>
            <Button variant="contained" startIcon={<RefreshRoundedIcon />} onClick={runAudit} disabled={loading}>
              Relancer le contrôle
            </Button>
          </Stack>

          {result && (
            <Card
              sx={{
                mb: 3,
                borderRadius: 0,
                color: 'common.white',
                background: result.summary.healthy
                  ? 'linear-gradient(120deg, #065f46 0%, #0d9488 100%)'
                  : result.summary.errors > 0
                    ? 'linear-gradient(120deg, #7f1d1d 0%, #dc2626 100%)'
                    : 'linear-gradient(120deg, #7c2d12 0%, #ea580c 100%)',
              }}
            >
              <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 2.5 }}>
                {result.summary.healthy ? <CheckCircleRoundedIcon sx={{ fontSize: 40 }} /> : <WarningAmberRoundedIcon sx={{ fontSize: 40 }} />}
                <Box>
                  <Typography variant="h6" sx={{ fontWeight: 900 }}>
                    {result.summary.healthy
                      ? 'Aucune faille détectée — les calculs sont fiables'
                      : `${result.summary.errors} faille(s) critique(s) et ${result.summary.warnings} alerte(s)`}
                  </Typography>
                  <Typography variant="body2" sx={{ opacity: 0.9 }}>
                    {result.summary.healthy
                      ? 'Tous les contrôles sont passés : stock, factures et statuts sont cohérents.'
                      : 'Corrigez les points ci-dessous pour éviter le cafouillage de calcul entre les pages Stock, Statistiques et Produits par facture.'}
                  </Typography>
                </Box>
              </CardContent>
            </Card>
          )}

          {!loading && result && result.issues.length === 0 && (
            <Alert severity="success">Aucun problème détecté.</Alert>
          )}

          <Stack spacing={2}>
            {result?.issues.map((issue) => {
              const cfg = severityConfig[issue.severity];
              return (
                <Card
                  key={issue.code}
                  sx={{ borderRadius: 0, border: '1px solid', borderColor: alpha(cfg.color, 0.35) }}
                >
                  <Box sx={{ px: 2.5, py: 1.5, bgcolor: alpha(cfg.color, 0.1), borderBottom: `1px solid ${alpha(cfg.color, 0.25)}`, display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <Box sx={{ color: cfg.color, display: 'grid', placeItems: 'center' }}>{cfg.icon}</Box>
                    <Typography sx={{ fontWeight: 800, flex: 1 }}>{issue.title}</Typography>
                    <Chip label={cfg.label} size="small" sx={{ bgcolor: cfg.color, color: '#ffffff', fontWeight: 800, borderRadius: 0 }} />
                  </Box>
                  <CardContent sx={{ py: 1.5 }}>
                    <List dense disablePadding>
                      {issue.details.map((d, i) => (
                        <ListItem key={i} disableGutters>
                          <ListItemIcon sx={{ minWidth: 28 }}>
                            <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: cfg.color }} />
                          </ListItemIcon>
                          <ListItemText primary={d} primaryTypographyProps={{ variant: 'body2' }} />
                        </ListItem>
                      ))}
                    </List>
                  </CardContent>
                </Card>
              );
            })}
          </Stack>

          {!loading && result && result.issues.length > 0 && (
            <>
              <Divider sx={{ my: 3 }} />
              <Typography variant="caption" color="text.secondary">
                Contrôles effectués : stock des commandes annulées • ventes sans facture rattachée • stock négatif • écart stock attendu/réel.
              </Typography>
            </>
          )}
        </Box>
      </Box>
    </Box>
  );
}
