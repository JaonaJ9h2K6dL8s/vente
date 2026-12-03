'use client';

import StatCard from '@/components/common/StatCard';
import SalesCompanion from '@/components/common/SalesCompanion';
import { RevenueChart, StatusChart, formatDashboardNumber } from '@/components/common/DashboardCharts';
import Header from '@/components/layout/Header';
import Sidebar from '@/components/layout/Sidebar';
import { useAuthStore } from '@/stores/authStore';
import type { DashboardStats } from '@/types';
import { Add, ArrowForward, Inventory2Outlined, PeopleOutline, ReceiptLongOutlined, Refresh, ShoppingBagOutlined, TableChartOutlined, TrendingUp } from '@mui/icons-material';
import { Alert, Box, Button, Card, CardContent, Chip, Collapse, FormControlLabel, IconButton, LinearProgress, Skeleton, Switch, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Tooltip, Typography, useMediaQuery } from '@mui/material';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

interface DisplayPreferences { mode: '2d' | '3d'; relief: boolean; motion: boolean }
const defaultPreferences: DisplayPreferences = { mode: '2d', relief: false, motion: true };

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [period, setPeriod] = useState(30);
  const [showData, setShowData] = useState(false);
  const [preferences, setPreferences] = useState(defaultPreferences);
  const [preferencesOwner, setPreferencesOwner] = useState<string | null>(null);
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const animate = preferences.motion && !reduceMotion;
  const { selectedUserId, hasHydrated, startDataLoading, endDataLoading, setDataError } = useAuthStore();

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(`altenia-dashboard-${selectedUserId}`) || '{}');
      setPreferences({ mode: saved.mode === '3d' ? '3d' : '2d', relief: saved.relief === true, motion: saved.motion !== false });
    } catch { setPreferences(defaultPreferences); }
    setPreferencesOwner(selectedUserId);
  }, [selectedUserId]);

  useEffect(() => {
    if (!selectedUserId || preferencesOwner !== selectedUserId) return;
    try { localStorage.setItem(`altenia-dashboard-${selectedUserId}`, JSON.stringify(preferences)); } catch {}
  }, [preferences, preferencesOwner, selectedUserId]);

  const updatePreferences = (changes: Partial<DisplayPreferences>) => {
    setPreferences((previous) => ({ ...previous, ...changes }));
  };

  useEffect(() => {
    if (!hasHydrated) return;
    if (!selectedUserId?.trim()) { setLoading(false); setStats(null); return; }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setStats(null);
    startDataLoading();
    const load = async () => {
      try {
        const response = await fetch(`/api/stats?type=dashboard&userId=${encodeURIComponent(selectedUserId)}`, { cache: 'no-store', signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || `Erreur serveur (${response.status})`);
        if (controller.signal.aborted) return;
        setStats(data);
        setDataError(null);
      } catch (cause) {
        if (controller.signal.aborted) return;
        const message = cause instanceof Error ? cause.message : 'Impossible de charger le tableau de bord.';
        setError(message);
        setDataError(message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
        endDataLoading();
      }
    };
    void load();
    return () => controller.abort();
  }, [selectedUserId, hasHydrated, refreshKey, startDataLoading, endDataLoading, setDataError]);

  const revenueData = useMemo(() => {
    const daily = new Map((stats?.revenueByDay || []).map((entry) => [entry.date, entry]));
    const today = new Date();
    return Array.from({ length: period }, (_, index) => {
      const date = new Date(today);
      date.setUTCDate(today.getUTCDate() - (period - index - 1));
      const key = date.toISOString().slice(0, 10);
      return daily.get(key) || { date: key, revenue: 0, orders: 0 };
    });
  }, [stats, period]);
  const periodRevenue = revenueData.reduce((sum, entry) => sum + entry.revenue, 0);
  const periodOrders = revenueData.reduce((sum, entry) => sum + entry.orders, 0);

  return (
    <Box sx={{ display: 'flex', height: '100dvh', bgcolor: 'background.default', overflow: 'hidden' }}>
      <Sidebar />
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <Header title="Tableau de bord" subtitle="Un regard clair sur votre activité." />
        <Box component="main" sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          {loading && <LinearProgress aria-label="Chargement du tableau de bord" />}
          <div className="dashboard" data-relief={preferences.relief} data-motion={animate}>
            <SalesCompanion
              todayOrders={stats?.todayOrders}
              animate={animate}
              reducedMotion={reduceMotion}
              onMotionChange={(motion) => updatePreferences({ motion })}
            />
            <div className="dashboard-toolbar">
              <div>
                <Typography variant="overline" color="text.secondary">VOTRE ACTIVITÉ, EN PERSPECTIVE</Typography>
                <Typography variant="body2" color="text.secondary">Les chiffres essentiels. Les bonnes décisions.</Typography>
              </div>
              <div className="dashboard-controls">
                <ToggleButtonGroup exclusive value={preferences.mode} onChange={(_, mode: '2d' | '3d' | null) => { if (mode) updatePreferences({ mode }); }} aria-label="Affichage des graphiques">
                  <ToggleButton value="2d" aria-label="Graphiques en 2D">2D</ToggleButton>
                  <ToggleButton value="3d" aria-label="Graphiques en 3D">3D</ToggleButton>
                </ToggleButtonGroup>
                <FormControlLabel sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: '.72rem' } }} control={<Switch size="small" checked={preferences.relief} onChange={(_, relief) => updatePreferences({ relief })} />} label="Cartes en relief" />
                <FormControlLabel sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: '.72rem' } }} control={<Switch size="small" checked={animate} disabled={reduceMotion} onChange={(_, motion) => updatePreferences({ motion })} />} label={reduceMotion ? 'Mouvement réduit' : 'Animations'} />
                <Tooltip title="Actualiser les données"><span><IconButton aria-label="Actualiser les données" size="small" disabled={loading} onClick={() => setRefreshKey((value) => value + 1)}><Refresh sx={{ fontSize: 19 }} /></IconButton></span></Tooltip>
              </div>
            </div>
            {error && <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" onClick={() => setRefreshKey((value) => value + 1)}>Réessayer</Button>}>{error}</Alert>}
            {!loading && !selectedUserId && <Alert severity="info">Sélectionnez une entreprise pour afficher ses données.</Alert>}
            {(loading || stats) && <>
              <div className="dashboard-overview">
                <Card>
                  <CardContent>
                    <div className="dashboard-section-heading">
                      <Typography variant="h6">Vue d’ensemble</Typography>
                      <ToggleButtonGroup exclusive value={period} onChange={(_, value: number | null) => { if (value) setPeriod(value); }} aria-label="Période du graphique">
                        <ToggleButton value={7}>7 jours</ToggleButton>
                        <ToggleButton value={30}>30 jours</ToggleButton>
                      </ToggleButtonGroup>
                    </div>
                    <Box sx={{ mt: 2 }}>
                      <div className="dashboard-section-kicker">Montant des commandes · {period} jours</div>
                      {loading ? <Skeleton width="65%" height={50} /> : <div className="dashboard-amount">{formatDashboardNumber(periodRevenue)}<span className="dashboard-currency">MGA</span></div>}
                      <Typography variant="caption" color="text.secondary">{periodOrders} commande{periodOrders > 1 ? 's' : ''} sur la période · hors annulations</Typography>
                    </Box>
                    {loading ? <Skeleton variant="rounded" height={235} sx={{ mt: 1.5 }} /> : <RevenueChart data={revenueData} mode={preferences.mode} animate={animate} />}
                    <div className="dashboard-section-heading">
                      <Typography variant="caption" color="text.secondary">{periodRevenue === 0 ? 'Aucun montant enregistré sur cette période.' : 'Données issues de vos commandes.'}</Typography>
                      <Button size="small" startIcon={<TableChartOutlined sx={{ fontSize: 15 }} />} onClick={() => setShowData((open) => !open)} aria-expanded={showData} aria-controls="dashboard-data-table">{showData ? 'Masquer les données' : 'Voir les données'}</Button>
                    </div>
                    <Collapse in={showData}>
                      <TableContainer id="dashboard-data-table" sx={{ maxHeight: 240, mt: 2 }}>
                        <Table size="small" stickyHeader aria-label="Données du graphique des commandes">
                          <TableHead><TableRow><TableCell>Date</TableCell><TableCell align="right">Commandes</TableCell><TableCell align="right">Montant</TableCell></TableRow></TableHead>
                          <TableBody>{revenueData.map((entry) => <TableRow key={entry.date}><TableCell>{new Date(`${entry.date}T12:00:00`).toLocaleDateString('fr-FR')}</TableCell><TableCell align="right">{entry.orders}</TableCell><TableCell align="right">{formatDashboardNumber(entry.revenue)} MGA</TableCell></TableRow>)}</TableBody>
                        </Table>
                      </TableContainer>
                    </Collapse>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent>
                    <div className="dashboard-section-heading"><Typography variant="h6">Vos commandes</Typography><Chip size="small" label={preferences.mode === '3d' ? 'Vue en relief' : 'Répartition'} /></div>
                    <Typography variant="caption" color="text.secondary">Tous les statuts · toutes les dates</Typography>
                    {loading ? <Skeleton variant="circular" width={176} height={176} sx={{ mx: 'auto', my: 3 }} /> : <StatusChart data={stats?.ordersByStatus || []} mode={preferences.mode} animate={animate} />}
                    <Button component={Link} href="/orders" size="small" endIcon={<ArrowForward sx={{ fontSize: 15 }} />} sx={{ mt: 2 }}>Gérer les commandes</Button>
                  </CardContent>
                </Card>
              </div>
              <div className="dashboard-kpis">
                <StatCard title="Volume de commandes" value={loading ? '—' : stats?.totalOrdersCount || 0} icon={<ShoppingBagOutlined />} color="#3D7965" bgColor="#EAF3ED" subtitle="Toutes dates · hors annulations" />
                <StatCard title="Montant total" value={loading ? '—' : `${formatDashboardNumber(stats?.expectedRevenue || 0)} MGA`} icon={<ReceiptLongOutlined />} color="#3D7965" bgColor="#EAF3ED" subtitle="Commandes · hors annulations" />
                <StatCard title="Montant du mois" value={loading ? '—' : `${formatDashboardNumber(stats?.monthlyRevenue || 0)} MGA`} icon={<TrendingUp />} color="#3D7965" bgColor="#EAF3ED" subtitle={`${stats?.monthlyOrders || 0} commandes ce mois-ci`} />
                <StatCard title="Votre clientèle" value={loading ? '—' : stats?.totalClients || 0} icon={<PeopleOutline />} color="#3D7965" bgColor="#EAF3ED" subtitle="Clients enregistrés" />
              </div>
              <div className="dashboard-bottom">
                <div className="dashboard-side">
                  <Card><CardContent>
                    <Typography variant="h6" sx={{ mb: 1 }}>Accès rapides</Typography>
                    <Button component={Link} href="/orders" startIcon={<Add />} endIcon={<ArrowForward />} fullWidth sx={{ justifyContent: 'space-between', py: 1.5 }}>Commandes</Button>
                    <Button component={Link} href="/bon-de-commande" startIcon={<ReceiptLongOutlined />} endIcon={<ArrowForward />} fullWidth sx={{ justifyContent: 'space-between', py: 1.5 }}>Factures d’achat</Button>
                    <Button component={Link} href="/stock" startIcon={<Inventory2Outlined />} endIcon={<ArrowForward />} fullWidth sx={{ justifyContent: 'space-between', py: 1.5 }}>Consulter le stock</Button>
                  </CardContent></Card>
                </div>
                <div className="dashboard-side" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
                  <Card><CardContent>
                    <div className="dashboard-section-heading"><Box><Typography variant="h6">Articles les plus commandés</Typography><Typography variant="caption" color="text.secondary">Toutes dates · hors commandes annulées</Typography></Box><Button component={Link} href="/sales/analyse" size="small" endIcon={<ArrowForward sx={{ fontSize: 15 }} />}>Analyse</Button></div>
                    <TableContainer sx={{ mt: 2, maxHeight: 350 }}>
                      <Table size="small" stickyHeader aria-label="Articles les plus commandés">
                        <TableHead><TableRow><TableCell>Article</TableCell><TableCell align="center">Quantité</TableCell><TableCell align="right">Montant</TableCell></TableRow></TableHead>
                        <TableBody>
                          {(stats?.topProducts || []).map((product, index) => <TableRow key={product.productName} hover><TableCell><Box sx={{ display: 'flex', alignItems: 'center' }}><span className="dashboard-rank">{String(index + 1).padStart(2, '0')}</span><Typography variant="body2" fontWeight={650}>{product.productName}</Typography></Box></TableCell><TableCell align="center"><Chip size="small" label={product.totalSold} color="primary" /></TableCell><TableCell align="right" sx={{ fontWeight: 750 }}>{formatDashboardNumber(product.revenue)} MGA</TableCell></TableRow>)}
                          {!stats?.topProducts.length && <TableRow><TableCell colSpan={3} align="center" sx={{ py: 4 }}><Typography variant="body2" color="text.secondary">{loading ? 'Chargement des articles…' : 'Vos articles apparaîtront dès la première commande.'}</Typography></TableCell></TableRow>}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </CardContent></Card>
                  <Card><CardContent>
                    <div className="dashboard-section-heading"><Typography variant="h6">À garder à l’œil</Typography><Button component={Link} href="/stock" size="small" endIcon={<ArrowForward sx={{ fontSize: 15 }} />}>Stock</Button></div>
                    <Typography variant="caption" color="text.secondary">Articles dont le stock est inférieur ou égal à 5</Typography>
                    <Box sx={{ maxHeight: 220, overflowY: 'auto', mt: 1 }}>
                      {(stats?.lowStockProducts || []).map((product, index) => <div className="dashboard-stock-item" key={`${product.productName}-${product.variantInfo}-${index}`}><Inventory2Outlined sx={{ fontSize: 20, color: 'text.secondary' }} /><div><strong>{product.productName}</strong><span>{product.variantInfo}</span></div><Chip label={product.stock === 0 ? 'Rupture' : `${product.stock} restants`} color={product.stock === 0 ? 'error' : 'warning'} size="small" /></div>)}
                      {!loading && !stats?.lowStockProducts.length && <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>Aucune alerte de stock pour le moment.</Typography>}
                    </Box>
                  </CardContent></Card>
                </div>
              </div>
            </>}
          </div>
        </Box>
      </Box>
    </Box>
  );
}
