'use client';

import Header from '@/components/layout/Header';
import Sidebar from '@/components/layout/Sidebar';
import { useAuthStore } from '@/stores/authStore';
import {
  Box,
  Card,
  CardContent,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
  TextField,
  Button,
  LinearProgress,
  alpha,
  useTheme,
  CircularProgress
} from '@mui/material';
import { useEffect, useState } from 'react';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useSnackbar } from 'notistack';

interface InvoiceProfitRow {
  itemId: string;
  productName: string;
  variantSize: string;
  description: string;
  quantityEntered: number;
  quantitySold: number;
  unitCost: number;
  unitRevenue: number;
  productCost: number;
  dtfUsedCost: number;
  laborCost: number;
  cost: number;
  revenue: number;
  profit: number;
}

interface InvoiceProfit {
  invoiceId: string;
  invoiceNumber: string;
  supplier: string;
  invoiceDate: string;
  createdAt: string;
  paidAmount: number;
  rows: InvoiceProfitRow[];
  totalRevenue: number;
  totalProductCost: number;
  totalDtfCost: number;
  totalLaborCost: number;
  totalCost: number;
  profit: number;
}

function formatMoney(value: number) {
  return `${Number(value || 0).toLocaleString('fr-FR')} MGA`;
}

function formatQty(value: number) {
  return Number(value || 0).toLocaleString('fr-FR');
}

export default function ProfitPage() {
  const theme = useTheme();
  const { enqueueSnackbar } = useSnackbar();
  const { selectedUserId } = useAuthStore();
  const [invoices, setInvoices] = useState<InvoiceProfit[]>([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const fetchProfitByInvoice = () => {
    if (!selectedUserId) return;
    setLoading(true);
    let url = `/api/profit/by-invoice?userId=${selectedUserId}`;
    if (dateFrom) url += `&dateFrom=${dateFrom}`;
    if (dateTo) url += `&dateTo=${dateTo}`;

    fetch(url)
      .then(res => res.json())
      .then(data => {
        setInvoices(Array.isArray(data.invoices) ? data.invoices : []);
      })
      .catch(err => console.error(err))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchProfitByInvoice();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedUserId, dateFrom, dateTo]);

  const exportInvoiceProfitPdf = (inv: InvoiceProfit) => {
    try {
      const pdfText = (value: string) => value.replace(/[\u00a0\u202f]/g, ' ').replace(/œ/g, 'oe').replace(/Œ/g, 'Oe').replace(/[—–]/g, '-').replace(/’/g, "'");
      const money = (value: number) => pdfText(formatMoney(value));
      const doc = new jsPDF({ orientation: 'landscape' });
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(15);
      doc.text(pdfText(`Bénéfices - ${inv.invoiceNumber || 'sans code'}`), 14, 16);
      autoTable(doc, {
        startY: 21,
        body: [
          ['Fournisseur', inv.supplier || 'Non renseigné', 'Facture ajoutée le', String(inv.createdAt || '').replace('T', ' ').slice(0, 16) || '-'],
          ['Ventes du', dateFrom || 'début', 'au', dateTo || 'sans limite'],
          ['CA vendu', money(inv.totalRevenue), 'Coût vendu', money(inv.totalCost)],
          ['Articles', money(inv.totalProductCost), 'DTF utilisé estimé', money(inv.totalDtfCost)],
          ["Main-d'oeuvre", money(inv.totalLaborCost), 'Bénéfice', money(inv.profit)],
        ].map(row => row.map(pdfText)),
        theme: 'plain',
        styles: { fontSize: 9, cellPadding: 2 },
      });
      const summaryEnd = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
      autoTable(doc, {
        startY: summaryEnd + 5,
        head: [['Produit', 'Variante', 'Qté entrée', 'Qté vendue', 'Prix achat U.', 'Prix vente U.', 'Coût total vendu', "Chiffre d'affaires", 'Bénéfice']],
        body: inv.rows.map(row => [row.productName, row.variantSize || '-', formatQty(row.quantityEntered), formatQty(row.quantitySold), money(row.unitCost), money(row.unitRevenue), money(row.cost), money(row.revenue), money(row.profit)].map(pdfText)),
        foot: [['TOTAL', '-', '-', '-', '-', '-', money(inv.totalCost), money(inv.totalRevenue), money(inv.profit)]],
        theme: 'grid',
        headStyles: { fillColor: [165, 0, 32] },
        footStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'bold' },
        styles: { fontSize: 8, cellPadding: 2 },
      });
      const tableEnd = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
      autoTable(doc, {
        startY: tableEnd + 4,
        body: [[pdfText('Le coût du DTF est estimé proportionnellement aux vêtements vendus de cette facture.')]],
        theme: 'plain',
        styles: { fontSize: 8 },
      });
      const safeName = (inv.invoiceNumber || 'sans_code').replace(/[\\/:*?"<>|]/g, '-').trim() || 'sans_code';
      doc.save(`Benefices_${safeName}.pdf`);
    } catch (error) {
      console.error('Erreur export PDF :', error);
      enqueueSnackbar('Impossible de générer le PDF des bénéfices', { variant: 'error' });
    }
  };

  const handleExportPdfZip = async () => {
    if (invoices.length === 0) return;
    setExporting(true);
    try {
      const doc = new jsPDF();
      doc.text("Étude des Bénéfices par facture", 14, 15);
      if (dateFrom || dateTo) {
        doc.setFontSize(10);
        doc.text(`Ventes du ${dateFrom || 'Début'} au ${dateTo || 'Aujourd\'hui'}`, 14, 22);
      }

      let startY = 30;
      for (const inv of invoices) {
        const tableData = inv.rows.map(r => [
          r.productName,
          r.variantSize || '-',
          formatQty(r.quantityEntered),
          formatQty(r.quantitySold),
          formatMoney(r.unitCost),
          formatMoney(r.unitRevenue),
          formatMoney(r.cost),
          formatMoney(r.revenue),
          formatMoney(r.profit),
        ]);
        const totalRow = [
          'TOTAL', '-', '-', '-',
          '-', '-',
          formatMoney(inv.totalCost),
          formatMoney(inv.totalRevenue),
          formatMoney(inv.profit),
        ];

        autoTable(doc, {
          startY,
          head: [[
            `Facture : ${inv.invoiceNumber || '(sans code)'} — ${inv.supplier || 'Fournisseur inconnu'}`,
            '', '', '', '', '', '', '', ''
          ]],
          body: tableData,
          theme: 'grid',
          headStyles: { fillColor: [211, 47, 47], halign: 'left' },
          foot: [totalRow],
          footStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'bold' },
          didDrawPage: () => {},
        });
        startY = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12;
        if (startY > 260) {
          doc.addPage();
          startY = 20;
        }
      }

      const pdfBlob = doc.output('blob');
      const zip = new JSZip();
      zip.file(`Benefices_par_facture_${new Date().toISOString().split('T')[0]}.pdf`, pdfBlob);
      const content = await zip.generateAsync({ type: 'blob' });
      saveAs(content, `Export_Benefices_par_facture_${new Date().toISOString().split('T')[0]}.zip`);
    } catch (error) {
      console.error('Export error:', error);
    } finally {
      setExporting(false);
    }
  };

  return (
    <Box sx={{ display: 'flex', height: '100vh', bgcolor: 'background.default', overflow: 'hidden' }}>
      <Sidebar />
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <Header title="Étude des Bénéfices" subtitle="Bénéfice par facture d'achat (ventes réalisées)" />

        <Box sx={{ flex: 1, overflow: 'auto', p: 3 }}>
          <Stack spacing={3}>
            {/* Filtres */}
            <Card sx={{ borderRadius: 0, border: '1px solid', borderColor: 'divider', boxShadow: 'none' }}>
              <CardContent sx={{ display: 'flex', gap: 2, alignItems: 'center', py: 2, flexWrap: 'wrap' }}>
                <TextField
                  label="Ventes du"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  InputLabelProps={{ shrink: true }}
                  size="small"
                />
                <TextField
                  label="au"
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  InputLabelProps={{ shrink: true }}
                  size="small"
                />
                <Box sx={{ flex: 1 }} />
                <Button
                  variant="contained"
                  color="primary"
                  onClick={handleExportPdfZip}
                  disabled={exporting || invoices.length === 0}
                  startIcon={exporting ? <CircularProgress size={20} color="inherit" /> : <DownloadRoundedIcon />}
                  sx={{ borderRadius: 2.5, fontWeight: 700 }}
                >
                  {exporting ? 'Exportation...' : 'Exporter PDF (.zip)'}
                </Button>
              </CardContent>
            </Card>

            {loading && <LinearProgress />}

            {/* Étude des bénéfices par facture */}
            {invoices.map((inv) => {
              const addedOn = String(inv.createdAt || '').replace('T', ' ').slice(0, 16);
              const profitColor = inv.profit > 0 ? 'success.main' : inv.profit < 0 ? 'error.main' : 'text.secondary';
              return (
                <Card key={inv.invoiceId} sx={{ borderRadius: 0, border: '1px solid', borderColor: 'divider', boxShadow: 'none' }}>
                  <CardContent>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, mb: 1.5 }}>
                      <Typography variant="subtitle1" fontWeight={800}>
                        {inv.invoiceNumber || '(sans code)'}
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        {inv.supplier ? `— ${inv.supplier}` : ''}
                        {addedOn ? ` — ajoutée le ${addedOn}` : ''}
                      </Typography>
                      <Button size="small" variant="outlined" startIcon={<DownloadRoundedIcon />} onClick={() => exportInvoiceProfitPdf(inv)}>
                        Exporter en PDF
                      </Button>
                      <Box sx={{ flex: 1 }} />
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ xs: 'flex-start', sm: 'center' }} sx={{ flexWrap: 'wrap' }}>
                        <Typography variant="body2">
                          CA vendu : <strong>{formatMoney(inv.totalRevenue)}</strong>
                        </Typography>
                        <Typography variant="body2">
                          Coût vendu : <strong>{formatMoney(inv.totalCost)}</strong>
                        </Typography>
                        <Typography variant="body1" sx={{ color: profitColor, fontWeight: 900 }}>
                          Bénéfice : {formatMoney(inv.profit)}
                        </Typography>
                      </Stack>
                    </Box>

                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                      Coût vendu : articles {formatMoney(inv.totalProductCost)} + DTF utilisé {formatMoney(inv.totalDtfCost)} + main-d’œuvre {formatMoney(inv.totalLaborCost)}.
                      Le coût du DTF est estimé proportionnellement aux vêtements vendus de cette facture.
                    </Typography>

                    <TableContainer sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                      <Table size="small">
                        <TableHead>
                          <TableRow sx={{ bgcolor: alpha(theme.palette.error.main, 0.06) }}>
                            <TableCell sx={{ fontWeight: 800 }}>Produit</TableCell>
                            <TableCell sx={{ fontWeight: 800 }}>Variante</TableCell>
                            <TableCell align="center" sx={{ fontWeight: 800 }}>Qté entrée</TableCell>
                            <TableCell align="center" sx={{ fontWeight: 800 }}>Qté vendue</TableCell>
                            <TableCell align="right" sx={{ fontWeight: 800 }}>Prix achat U.</TableCell>
                            <TableCell align="right" sx={{ fontWeight: 800 }}>Prix vente U.</TableCell>
                            <TableCell align="right" sx={{ fontWeight: 800 }}>Coût total vendu</TableCell>
                            <TableCell align="right" sx={{ fontWeight: 800 }}>Chiffre d&apos;affaires</TableCell>
                            <TableCell align="right" sx={{ fontWeight: 800 }}>Bénéfice</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {inv.rows.map((r) => (
                            <TableRow key={r.itemId} hover>
                              <TableCell sx={{ fontWeight: 700 }}>{r.productName}</TableCell>
                              <TableCell>{r.variantSize || '-'}</TableCell>
                              <TableCell align="center">{formatQty(r.quantityEntered)}</TableCell>
                              <TableCell align="center">{formatQty(r.quantitySold)}</TableCell>
                              <TableCell align="right" sx={{ color: 'text.secondary' }}>{formatMoney(r.unitCost)}</TableCell>
                              <TableCell align="right" sx={{ color: 'text.secondary' }}>{formatMoney(r.unitRevenue)}</TableCell>
                              <TableCell align="right" sx={{ color: 'error.main' }}>{formatMoney(r.cost)}</TableCell>
                              <TableCell align="right">{formatMoney(r.revenue)}</TableCell>
                              <TableCell align="right" sx={{ fontWeight: 900, color: r.profit > 0 ? 'success.main' : r.profit < 0 ? 'error.main' : 'text.secondary' }}>
                                {formatMoney(r.profit)}
                              </TableCell>
                            </TableRow>
                          ))}
                          {inv.rows.length === 0 && (
                            <TableRow>
                              <TableCell colSpan={9} align="center">Aucun article sur cette facture</TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </CardContent>
                </Card>
              );
            })}

            {!loading && invoices.length === 0 && (
              <Typography color="text.secondary">Aucune facture d&apos;achat enregistrée.</Typography>
            )}
          </Stack>
        </Box>
      </Box>
    </Box>
  );
}
