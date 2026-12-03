'use client';

import Header from '@/components/layout/Header';
import Sidebar from '@/components/layout/Sidebar';
import {
  Add,
  Delete,
  Payments,
} from '@mui/icons-material';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  Grid,
  IconButton,
  InputLabel,
  LinearProgress,
  MenuItem,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableFooter,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuthStore } from '@/stores/authStore';

type CashEntry = {
  id: string;
  userId: string;
  amount: number;
  paymentMethod: string;
  entryDate: string;
  note: string;
  createdAt: string;
};

const PAYMENT_METHODS = [
  { value: 'espece', label: 'Espèce' },
  { value: 'mvola', label: 'MVola' },
  { value: 'orange_money', label: 'Orange Money' },
  { value: 'airtel_money', label: 'Airtel Money' },
] as const;

const getPaymentLabel = (method: string) =>
  PAYMENT_METHODS.find((m) => m.value === method)?.label || method || '-';

const METHOD_COLORS: Record<string, 'success' | 'info' | 'warning' | 'secondary'> = {
  espece: 'success',
  mvola: 'info',
  orange_money: 'warning',
  airtel_money: 'secondary',
};

const formatMoney = (amount: number) => amount.toLocaleString('fr-FR').replace(/\s/g, '.');

export default function CashEntriesPage() {
  const { enqueueSnackbar } = useSnackbar();
  const { selectedUserId, startDataLoading, endDataLoading, setDataError } = useAuthStore();

  const getToday = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  // Formulaire
  const [formAmount, setFormAmount] = useState('');
  const [formMethod, setFormMethod] = useState('espece');
  const [formDate, setFormDate] = useState(getToday);
  const [formNote, setFormNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Filtres
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [filterMethod, setFilterMethod] = useState('');

  // Données
  const [entries, setEntries] = useState<CashEntry[]>([]);
  const [totalAmount, setTotalAmount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<CashEntry | null>(null);

  const getErrorMessage = useCallback((error: unknown, fallback: string) => {
    if (error instanceof Error) return error.message;
    return fallback;
  }, []);

  const fetchEntries = useCallback(async () => {
    if (!selectedUserId) return;
    try {
      startDataLoading();
      const params = new URLSearchParams({ userId: selectedUserId });
      if (filterFrom) params.set('dateFrom', filterFrom);
      if (filterTo) params.set('dateTo', filterTo);
      if (filterMethod) params.set('paymentMethod', filterMethod);
      const res = await fetch(`/api/cash-entries?${params.toString()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `Erreur serveur (${res.status})`);
      setEntries(data.entries || []);
      setTotalAmount(Number(data.totalAmount || 0));
      setDataError(null);
    } catch (error) {
      console.error('Error fetching cash entries:', error);
      setDataError(getErrorMessage(error, 'Erreur chargement des entrées'));
    } finally {
      setLoading(false);
      endDataLoading();
    }
  }, [selectedUserId, filterFrom, filterTo, filterMethod, startDataLoading, endDataLoading, setDataError, getErrorMessage]);

  useEffect(() => {
    fetchEntries();
  }, [fetchEntries]);

  const handleSubmit = async () => {
    if (!selectedUserId) return;
    const amount = Number(formAmount);
    if (!formAmount.trim() || !Number.isFinite(amount) || amount <= 0) {
      enqueueSnackbar('Veuillez saisir un montant valide', { variant: 'warning' });
      return;
    }
    if (!formDate) {
      enqueueSnackbar('Veuillez choisir une date', { variant: 'warning' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/cash-entries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: selectedUserId,
          amount,
          paymentMethod: formMethod,
          entryDate: formDate,
          note: formNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Erreur lors de l\'ajout');
      enqueueSnackbar('Argent entrant ajouté', { variant: 'success' });
      setFormAmount('');
      setFormNote('');
      setFormDate(getToday);
      setFilterFrom('');
      setFilterTo('');
      setFilterMethod('');
      await fetchEntries();
    } catch (error) {
      enqueueSnackbar(getErrorMessage(error, 'Erreur lors de l\'ajout'), { variant: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedUserId || !deleteTarget) return;
    try {
      const res = await fetch(`/api/cash-entries?id=${deleteTarget.id}&userId=${encodeURIComponent(selectedUserId)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Erreur lors de la suppression');
      enqueueSnackbar('Entrée supprimée', { variant: 'success' });
      setDeleteTarget(null);
      await fetchEntries();
    } catch (error) {
      enqueueSnackbar(getErrorMessage(error, 'Erreur lors de la suppression'), { variant: 'error' });
    }
  };

  const formatDateFr = (d: string) => {
    if (!d) return '-';
    const date = new Date(d);
    if (Number.isNaN(date.getTime())) return d;
    return date.toLocaleDateString('fr-FR');
  };

  const formatDateTimeFr = (d: string) => {
    if (!d) return '-';
    const date = new Date(d.includes('T') ? d : d.replace(' ', 'T'));
    if (Number.isNaN(date.getTime())) return d;
    return `${date.toLocaleDateString('fr-FR')} ${date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
  };

  const totalByMethod = useMemo(() => {
    const acc: Record<string, number> = {};
    entries.forEach((e) => {
      acc[e.paymentMethod] = (acc[e.paymentMethod] || 0) + Number(e.amount || 0);
    });
    return acc;
  }, [entries]);

  return (
    <Box sx={{ display: 'flex', height: '100vh', bgcolor: 'background.default', overflow: 'hidden' }}>
      <Sidebar />
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <Header title="Argent entrant" subtitle="Enregistrement de l'argent entré par mode de paiement" />
        <Box sx={{ flex: 1, overflow: 'auto' }}>
          {loading && <LinearProgress />}
          <Box sx={{ p: 3 }}>
            {/* Formulaire d'ajout */}
            <Card sx={{ mb: 3 }}>
              <CardContent>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                  <Payments color="primary" />
                  <Typography variant="h6" fontWeight={700}>
                    Ajouter de l'argent entrant
                  </Typography>
                </Box>
                <Grid container spacing={2} alignItems="flex-end">
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <TextField
                      fullWidth
                      size="small"
                      label="Date d'ajout"
                      type="date"
                      value={formDate}
                      onChange={(e) => setFormDate(e.target.value)}
                      slotProps={{ inputLabel: { shrink: true } }}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 2 }}>
                    <FormControl fullWidth size="small">
                      <InputLabel>Mode de paiement</InputLabel>
                      <Select
                        value={formMethod}
                        label="Mode de paiement"
                        onChange={(e) => setFormMethod(String(e.target.value))}
                      >
                        {PAYMENT_METHODS.map((m) => (
                          <MenuItem key={m.value} value={m.value}>{m.label}</MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 2 }}>
                    <TextField
                      fullWidth
                      size="small"
                      label="Montant (MGA)"
                      type="number"
                      value={formAmount}
                      onChange={(e) => setFormAmount(e.target.value)}
                      inputProps={{ min: 0 }}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <TextField
                      fullWidth
                      size="small"
                      label="Note (optionnel)"
                      value={formNote}
                      onChange={(e) => setFormNote(e.target.value)}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, md: 2 }}>
                    <Button
                      fullWidth
                      variant="contained"
                      startIcon={<Add />}
                      onClick={handleSubmit}
                      disabled={submitting}
                    >
                      {submitting ? <CircularProgress size={22} /> : 'Ajouter'}
                    </Button>
                  </Grid>
                </Grid>
              </CardContent>
            </Card>

            {/* Filtres */}
            <Card sx={{ mb: 3 }}>
              <CardContent>
                <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 2 }}>
                  Filtres
                </Typography>
                <Grid container spacing={2} alignItems="flex-end">
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <TextField
                      fullWidth
                      size="small"
                      label="Date début"
                      type="date"
                      value={filterFrom}
                      onChange={(e) => setFilterFrom(e.target.value)}
                      slotProps={{ inputLabel: { shrink: true } }}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <TextField
                      fullWidth
                      size="small"
                      label="Date fin"
                      type="date"
                      value={filterTo}
                      onChange={(e) => setFilterTo(e.target.value)}
                      slotProps={{ inputLabel: { shrink: true } }}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <FormControl fullWidth size="small">
                      <InputLabel>Mode de paiement</InputLabel>
                      <Select
                        value={filterMethod}
                        label="Mode de paiement"
                        onChange={(e) => setFilterMethod(String(e.target.value))}
                      >
                        <MenuItem value="">Tous</MenuItem>
                        {PAYMENT_METHODS.map((m) => (
                          <MenuItem key={m.value} value={m.value}>{m.label}</MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <Button
                      fullWidth
                      variant="outlined"
                      onClick={() => {
                        setFilterFrom('');
                        setFilterTo('');
                        setFilterMethod('');
                      }}
                    >
                      Réinitialiser
                    </Button>
                  </Grid>
                </Grid>
              </CardContent>
            </Card>

            {/* Liste */}
            <Card>
              <CardContent>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2, flexWrap: 'wrap', gap: 1 }}>
                  <Typography variant="h6" fontWeight={700}>
                    Entrées d'argent ({entries.length})
                  </Typography>
                  <Typography variant="h6" fontWeight={700} color="primary">
                    Total : {formatMoney(totalAmount)} MGA
                  </Typography>
                </Box>
                {Object.keys(totalByMethod).length > 0 && (
                  <Box sx={{ display: 'flex', gap: 1, mb: 2, flexWrap: 'wrap' }}>
                    {Object.entries(totalByMethod).map(([method, total]) => (
                      <Chip
                        key={method}
                        color={METHOD_COLORS[method] || 'default'}
                        size="small"
                        label={`${getPaymentLabel(method)} : ${formatMoney(total)} MGA`}
                      />
                    ))}
                  </Box>
                )}
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Date d'ajout</TableCell>
                        <TableCell>Mode de paiement</TableCell>
                        <TableCell align="right">Montant</TableCell>
                        <TableCell>Note</TableCell>
                        <TableCell align="center">Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {entries.map((entry) => (
                        <TableRow key={entry.id} hover>
                          <TableCell>
                            <Typography variant="body2" fontWeight={600}>
                              {formatDateFr(entry.entryDate)}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              Ajouté le {formatDateTimeFr(entry.createdAt)}
                            </Typography>
                          </TableCell>
                          <TableCell>
                            <Chip
                              label={getPaymentLabel(entry.paymentMethod)}
                              size="small"
                              color={METHOD_COLORS[entry.paymentMethod] || 'default'}
                              variant="outlined"
                            />
                          </TableCell>
                          <TableCell align="right">
                            <Typography variant="body2" fontWeight={700}>
                              {formatMoney(Number(entry.amount || 0))} MGA
                            </Typography>
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2" color="text.secondary">
                              {entry.note || '-'}
                            </Typography>
                          </TableCell>
                          <TableCell align="center">
                            <IconButton size="small" color="error" onClick={() => setDeleteTarget(entry)}>
                              <Delete fontSize="small" />
                            </IconButton>
                          </TableCell>
                        </TableRow>
                      ))}
                      {entries.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={5} align="center">
                            <Typography color="text.secondary" variant="body2" sx={{ py: 3 }}>
                              {loading ? 'Chargement...' : 'Aucune entrée d\'argent enregistrée'}
                            </Typography>
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                    {entries.length > 0 && (
                      <TableFooter>
                        <TableRow>
                          <TableCell colSpan={2}>
                            <Typography variant="subtitle2" fontWeight={700}>TOTAL</Typography>
                          </TableCell>
                          <TableCell align="right">
                            <Typography variant="subtitle2" fontWeight={700} color="primary">
                              {formatMoney(totalAmount)} MGA
                            </Typography>
                          </TableCell>
                          <TableCell colSpan={2} />
                        </TableRow>
                      </TableFooter>
                    )}
                  </Table>
                </TableContainer>
              </CardContent>
            </Card>
          </Box>
        </Box>
      </Box>

      {/* Confirmation suppression */}
      <Dialog open={!!deleteTarget} onClose={() => setDeleteTarget(null)}>
        <DialogTitle>Supprimer cette entrée ?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Montant de {formatMoney(Number(deleteTarget?.amount || 0))} MGA ({getPaymentLabel(deleteTarget?.paymentMethod || '')} — {formatDateFr(deleteTarget?.entryDate || '')}) sera définitivement supprimé.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteTarget(null)}>Annuler</Button>
          <Button color="error" variant="contained" onClick={handleDelete}>Supprimer</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
