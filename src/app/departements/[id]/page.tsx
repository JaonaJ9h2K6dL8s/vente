'use client';

import Header from '@/components/layout/Header';
import Sidebar from '@/components/layout/Sidebar';
import { useAuthStore } from '@/stores/authStore';
import { Apartment, Payments } from '@mui/icons-material';
import {
    Box,
    Card,
    CardContent,
    Grid,
    LinearProgress,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

interface OrderFormDepartment {
  id: string;
  name: string;
  activity: string;
}

interface OrderFormPayment {
  id: string;
  departmentId: string;
  amount: number;
  paymentDate: string;
  note: string;
}

function formatDateTime(value: string): string {
  if (!value) return '-';
  return value.replace('T', ' ');
}

function formatMoney(value: number): string {
  return `${value.toLocaleString('fr-FR')} MGA`;
}

export default function DepartementDetailPage() {
  const params = useParams<{ id: string }>();
  const deptId = params?.id || '';
  const { selectedUserId, startDataLoading, endDataLoading, setDataError } = useAuthStore();
  const { enqueueSnackbar } = useSnackbar();
  const [loading, setLoading] = useState(true);
  const [department, setDepartment] = useState<OrderFormDepartment | null>(null);
  const [payments, setPayments] = useState<OrderFormPayment[]>([]);

  const fetchData = useCallback(async () => {
    if (!selectedUserId || !deptId) return;
    setLoading(true);
    startDataLoading();
    try {
      const res = await fetch(`/api/order-form?userId=${selectedUserId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Erreur serveur');
      const found = (data.departments || []).find((d: OrderFormDepartment) => d.id === deptId) || null;
      setDepartment(found);
      setPayments((data.payments || []).filter((p: OrderFormPayment) => p.departmentId === deptId));
      setDataError(null);
    } catch (error) {
      enqueueSnackbar('Erreur de chargement du département', { variant: 'error' });
      setDataError(error instanceof Error ? error.message : 'Erreur de chargement');
    } finally {
      setLoading(false);
      endDataLoading();
    }
  }, [selectedUserId, deptId, startDataLoading, endDataLoading, enqueueSnackbar, setDataError]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const totalReceived = payments.reduce((sum, p) => sum + (p.amount || 0), 0);

  return (
    <Box sx={{ display: 'flex', height: '100vh', bgcolor: 'background.default', overflow: 'hidden' }}>
      <Sidebar />
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <Header
          title={department ? department.name : 'Département'}
          subtitle={department?.activity ? `Activité : ${department.activity}` : 'Département'}
        />
        <Box sx={{ flex: 1, overflow: 'auto' }}>
          {loading && <LinearProgress />}
          <Box sx={{ p: 3 }}>
            <Grid container spacing={3}>
              <Grid size={{ xs: 12, md: 6 }}>
                <Card>
                  <CardContent>
                    <Typography variant="h6" sx={{ mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Apartment /> Département
                    </Typography>
                    <Typography variant="h5" fontWeight={700}>
                      {department?.name || '-'}
                    </Typography>
                    <Typography variant="body1" color="text.secondary" sx={{ mt: 1 }}>
                      Activité : {department?.activity || '-'}
                    </Typography>
                  </CardContent>
                </Card>

                <Card sx={{ mt: 3 }}>
                  <CardContent>
                    <Typography variant="h6" sx={{ mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Payments /> Argent comptable reçu
                    </Typography>
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell>Date</TableCell>
                          <TableCell align="right">Montant</TableCell>
                          <TableCell>Note</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {payments.map((payment) => (
                          <TableRow key={payment.id} hover>
                            <TableCell>{formatDateTime(payment.paymentDate)}</TableCell>
                            <TableCell align="right">{formatMoney(payment.amount)}</TableCell>
                            <TableCell>{payment.note || '-'}</TableCell>
                          </TableRow>
                        ))}
                        {payments.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={3} align="center">
                              <Typography color="text.secondary">
                                Aucun argent enregistré pour ce département
                              </Typography>
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                    {payments.length > 0 && (
                      <Typography variant="subtitle1" fontWeight={700} sx={{ mt: 2 }}>
                        Total reçu : {formatMoney(totalReceived)}
                      </Typography>
                    )}
                  </CardContent>
                </Card>
              </Grid>
            </Grid>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
