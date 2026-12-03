'use client';

import Header from '@/components/layout/Header';
import Sidebar from '@/components/layout/Sidebar';
import { useDebounce } from '@/hooks/useDebounce';
import type { Product, ProductVariant } from '@/types';
import {
    Add,
    AddCircleOutline,
    AutoDelete,
    Delete,
    Edit,
    Inventory,
    RemoveCircleOutline,
    Search,
} from '@mui/icons-material';
import {
    Alert,
    Box,
    Button,
    Card, CardContent,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    Grid,
    IconButton,
    InputAdornment,
    LinearProgress,
    CircularProgress,
    MenuItem,
    Table, TableBody, TableCell, TableContainer, TableHead,
    TablePagination,
    TableRow,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useAuthStore } from '@/stores/authStore';
import { Tabs, Tab } from '@mui/material';

import JSZip from 'jszip';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';

// Format de nombre avec point comme séparateur de milliers : 1.100.000
function formatDot(value: number) {
  return Math.round(Number(value || 0)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function formatDotMoney(value: number) {
  return `${formatDot(value)} MGA`;
}

function pdfText(value: string) {
  return value.replace(/[\u00a0\u202f]/g, ' ').replace(/œ/g, 'oe').replace(/Œ/g, 'Oe').replace(/[—–]/g, '-').replace(/’/g, "'");
}

function pdfFileName(value: string) {
  return value.replace(/[\\/:*?"<>|]/g, '-').trim() || 'sans_code';
}

interface VariantForm {
  id?: string;
  size: string;
  color: string;
  price: number;
  purchasePrice: number;
  stock: number;
  sku: string;
}

interface SpecialOfferDetails {
  id: string;
  productId: string;
  bundleQuantity: number;
  items: Array<{
    id: string;
    productName: string;
    variantSize: string;
    variantColor: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
  }>;
}

interface DtfUsage {
  percentage: number;
  usedLengthMeters: number;
  totalLengthMeters: number;
  hasLengthData: boolean;
}

interface InvoiceItemApi {
  id: string;
  productId: string;
  productName: string;
  category: string;
  variantSize: string;
  description: string;
  quantity: number;
  lengthMeters: number | null;
  unitCost: number;
  totalCost: number;
  soldQuantity: number;
  currentStock: number;
  dtfUsedPercent?: number;
  dtfTotalLengthMeters?: number | null;
  dtfUsedLengthMeters?: number | null;
}

interface SaleItemApi {
  id: string;
  orderId: string;
  invoiceId: string;
  variantId: string;
  productName: string;
  variantSize: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  deliveryDate: string | null;
  orderStatus: 'paid' | 'delivered' | 'pending';
}

interface PurchaseInvoiceApi {
  id: string;
  invoiceNumber: string;
  supplier: string;
  invoiceDate: string;
  paid: number;
  paidAmount: number;
  salePaymentAllocations?: Record<string, number>;
  laborUnitPrice: number;
  items: InvoiceItemApi[];
  sales?: SaleItemApi[];
}

const emptyVariant: VariantForm = { size: '', color: '', price: 0, purchasePrice: 0, stock: 0, sku: '' };

interface ProductRowProps {
  product: Product;
  totalStock: number;
  minPrice: number;
  variantCount: number;
  dtfUsage?: DtfUsage;
  onEdit: (product: Product) => void;
  onViewSizes: (product: Product) => void;
  onDelete: (product: Product) => void;
}

const ProductRow = memo(function ProductRow({ product, totalStock, minPrice, variantCount, dtfUsage, onEdit, onViewSizes, onDelete }: ProductRowProps) {
  return (
    <TableRow key={product.id} hover>
      <TableCell>
        <Box>
          <Typography variant="body2" fontWeight={600}>{product.name}</Typography>
          <Typography variant="caption" color="text.secondary">{product.description || 'Pas de description'}</Typography>
          {product.category?.trim().toLowerCase() === 'print dtf' && dtfUsage && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.5, flexWrap: 'wrap' }}>
              <Chip
                size="small"
                color="info"
                label={`DTF utilisé : ${dtfUsage.percentage.toLocaleString('fr-FR', { maximumFractionDigits: 2 })}%`}
              />
              {dtfUsage.hasLengthData && (
                <Typography variant="caption" color="text.secondary">
                  {dtfUsage.usedLengthMeters.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} m / {dtfUsage.totalLengthMeters.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} m
                </Typography>
              )}
            </Box>
          )}
        </Box>
      </TableCell>
      <TableCell>
        {product.category ? <Chip label={product.category} size="small" variant="outlined" /> : '-'}
      </TableCell>
      <TableCell align="center">
        <Chip label={variantCount} size="small" color="info" />
      </TableCell>
      <TableCell align="center">
        <Chip
          label={totalStock}
          size="small"
          color={totalStock <= 5 ? (totalStock === 0 ? 'error' : 'warning') : 'success'}
        />
      </TableCell>
      <TableCell align="right">
        {product.category?.trim().toLowerCase() === 'print dtf' ? (
          <Chip size="small" color="info" label="Non vendu" />
        ) : (
          <Typography variant="body2" fontWeight={600}>
            {minPrice.toLocaleString('fr-FR')} MGA
          </Typography>
        )}
      </TableCell>
      <TableCell align="center">
        <Tooltip title="Tailles / stocks"><IconButton size="small" onClick={() => onViewSizes(product)}><Inventory fontSize="small" /></IconButton></Tooltip>
        <Tooltip title="Modifier"><IconButton size="small" onClick={() => onEdit(product)}><Edit fontSize="small" /></IconButton></Tooltip>
        <Tooltip title="Supprimer">
          <IconButton size="small" color="error" onClick={() => onDelete(product)}>
            <Delete fontSize="small" />
          </IconButton>
        </Tooltip>
      </TableCell>
    </TableRow>
  );
});

function CashSalesComparison({ userId }: { userId: string }) {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    dateFrom: string;
    dateTo: string;
    cashTotal: number;
    salesTotal: number;
    invoices: Array<{ id: string; invoiceNumber: string; amount: number }>;
  } | null>(null);

  const compare = async () => {
    if (!dateFrom || !dateTo || dateFrom > dateTo) {
      setError('Choisissez une date de début et une date de fin valides.');
      return;
    }

    setLoading(true);
    setError('');
    setResult(null);
    try {
      const cashParams = new URLSearchParams({ userId, dateFrom, dateTo });
      const invoiceParams = new URLSearchParams({ userId });
      const [cashResponse, invoiceResponse] = await Promise.all([
        fetch(`/api/cash-entries?${cashParams}`, { cache: 'no-store' }),
        fetch(`/api/purchase-invoices?${invoiceParams}`, { cache: 'no-store' }),
      ]);
      const [cashData, invoiceData] = await Promise.all([cashResponse.json(), invoiceResponse.json()]);
      if (!cashResponse.ok || !invoiceResponse.ok) {
        throw new Error(cashData.error || invoiceData.error || 'Impossible de charger les données.');
      }
      if (!Array.isArray(invoiceData.invoices) || !Number.isFinite(Number(cashData.totalAmount))) {
        throw new Error('Les données reçues sont invalides.');
      }
      const invoiceTotals = (invoiceData.invoices as PurchaseInvoiceApi[]).map((invoice) => ({
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber || '(sans code)',
        amount: (invoice.sales || []).reduce((sum, sale) => {
          const deliveryDay = String(sale.deliveryDate || '').slice(0, 10);
          return deliveryDay && deliveryDay >= dateFrom && deliveryDay <= dateTo
            ? sum + Number(sale.totalPrice || 0)
            : sum;
        }, 0),
      }));
      setResult({
        dateFrom,
        dateTo,
        cashTotal: Number(cashData.totalAmount),
        salesTotal: invoiceTotals.reduce((sum, invoice) => sum + invoice.amount, 0),
        invoices: invoiceTotals.filter((invoice) => invoice.amount !== 0),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les données.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card sx={{ mb: 3, border: '1px solid', borderColor: 'divider', boxShadow: 'none' }}>
      <CardContent>
        <Typography variant="h6" fontWeight={700} sx={{ mb: 1 }}>
          Comparaison de l’argent entrant et des ventes
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Choisissez une période commune : date d’ajout pour l’argent entrant et date de livraison pour les ventes.
        </Typography>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
          <TextField type="date" size="small" label="Date début" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} disabled={loading} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField type="date" size="small" label="Date fin" value={dateTo} onChange={(event) => setDateTo(event.target.value)} disabled={loading} slotProps={{ inputLabel: { shrink: true } }} />
          <Button variant="contained" onClick={compare} disabled={loading || !userId}>
            {loading ? 'Comparaison...' : 'Comparer'}
          </Button>
        </Box>
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
        {result && (
          <Box sx={{ mt: 2 }}>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              Période du {result.dateFrom} au {result.dateTo}, dates incluses
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 1.5 }}>
              <Box sx={{ p: 1.5, bgcolor: 'action.hover', borderRadius: 1.5 }}>
                <Typography variant="body2" color="text.secondary">Argent entrant</Typography>
                <Typography fontWeight={800}>{formatDotMoney(result.cashTotal)}</Typography>
              </Box>
              <Box sx={{ p: 1.5, bgcolor: 'action.hover', borderRadius: 1.5 }}>
                <Typography variant="body2" color="text.secondary">Total des ventes par facture</Typography>
                <Typography fontWeight={800}>{formatDotMoney(result.salesTotal)}</Typography>
              </Box>
              <Box sx={{ p: 1.5, bgcolor: 'action.hover', borderRadius: 1.5 }}>
                <Typography variant="body2" color="text.secondary">Écart : argent entrant − ventes</Typography>
                <Typography fontWeight={800}>{formatDotMoney(result.cashTotal - result.salesTotal)}</Typography>
              </Box>
            </Box>
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
              Les entrées sont globales à l’entreprise et ne sont pas attribuées à une facture. Les ventes comprennent les commandes payées, livrées ou en attente de paiement ; celles sans date de livraison sont exclues.
            </Typography>
            {result.invoices.length > 0 && (
              <TableContainer sx={{ mt: 1.5 }}>
                <Table size="small" aria-label="Ventes par facture sur la période">
                  <TableHead><TableRow><TableCell>Facture</TableCell><TableCell align="right">Total vendu</TableCell></TableRow></TableHead>
                  <TableBody>
                    {result.invoices.map((invoice) => (
                      <TableRow key={invoice.id}><TableCell>{invoice.invoiceNumber}</TableCell><TableCell align="right">{formatDotMoney(invoice.amount)}</TableCell></TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Box>
        )}
      </CardContent>
    </Card>
  );
}

const InvoiceSalesReport = memo(function InvoiceSalesReport({ invoice, onPay, isPaying }: {
  invoice: PurchaseInvoiceApi;
  onPay: (invoice: PurchaseInvoiceApi, saleIds: string[], action: 'paySales' | 'reconcileSales') => void;
  isPaying: boolean;
}) {
  const { enqueueSnackbar } = useSnackbar();
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [articleFilter, setArticleFilter] = useState('');
  const [sort, setSort] = useState('article-asc');
  const [showSales, setShowSales] = useState(false);
  const invoiceSales = useMemo(() => invoice.sales || [], [invoice.sales]);
  const articleOptions = useMemo(() => Array.from(
    new Map(invoiceSales.map((sale) => [sale.variantId, sale])).values(),
  ).sort((left, right) => left.productName.localeCompare(right.productName, 'fr', { sensitivity: 'base' })
    || left.variantSize.localeCompare(right.variantSize, 'fr', { numeric: true })), [invoiceSales]);
  const sales = useMemo(() => {
    const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
    return invoiceSales.filter((sale) => {
      const deliveryDay = String(sale.deliveryDate || '').slice(0, 10);
      return (!startDate || deliveryDay >= startDate)
        && (!endDate || deliveryDay <= endDate)
        && (!articleFilter || sale.variantId === articleFilter);
    }).sort((left, right) => {
      const articleComparison = collator.compare(left.productName, right.productName)
        || collator.compare(left.variantSize, right.variantSize);
      const dateComparison = String(left.deliveryDate || '').localeCompare(String(right.deliveryDate || ''));
      const direction = sort.endsWith('desc') ? -1 : 1;
      return (sort.startsWith('article') ? articleComparison : dateComparison) * direction
        || (sort.startsWith('article') ? dateComparison : articleComparison)
        || left.id.localeCompare(right.id);
    });
  }, [invoiceSales, startDate, endDate, articleFilter, sort]);
  const totalQuantity = sales.reduce((sum, sale) => sum + Number(sale.quantity || 0), 0);
  const totalAmount = sales.reduce((sum, sale) => sum + Number(sale.totalPrice || 0), 0);
  const clothingQuantity = invoice.items
    .filter((item) => ['vetement', 'vetements'].includes(String(item.category || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()))
    .reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const dtfItems = invoice.items.filter((item) => String(item.category || '').trim().toLowerCase() === 'print dtf');
  const dtfUsageRatio = clothingQuantity > 0 ? totalQuantity / clothingQuantity : 0;
  const dtfTotalLength = dtfItems.reduce((sum, item) => sum + Number(item.dtfTotalLengthMeters || 0), 0);
  const hasDtfLengthData = dtfItems.some((item) => item.dtfTotalLengthMeters != null);
  const dtfUsedLength = dtfTotalLength * dtfUsageRatio;
  const dtfUsedCost = dtfItems.reduce((sum, item) => sum + Number(item.totalCost || 0), 0) * dtfUsageRatio;
  const laborTotal = totalQuantity * Number(invoice.laborUnitPrice || 0);
  const combinedTotal = totalAmount + dtfUsedCost + laborTotal;
  const invoiceTotal = invoice.items.reduce((sum, item) => sum + Number(item.totalCost || 0), 0);
  const remainingDue = Math.max(0, invoiceTotal - Number(invoice.paidAmount || 0));
  const allocations = invoice.salePaymentAllocations || {};
  const allocatedAmount = Object.values(allocations).reduce((sum, amount) => sum + Number(amount || 0), 0);
  const unallocatedAmount = Math.max(0, Number(invoice.paidAmount || 0) - allocatedAmount);
  const extraPerItem = Number(invoice.laborUnitPrice || 0) + (clothingQuantity > 0
    ? dtfItems.reduce((sum, item) => sum + Number(item.totalCost || 0), 0) / clothingQuantity
    : 0);
  const saleDue = (sale: SaleItemApi) => Math.round((Number(sale.totalPrice || 0) + Number(sale.quantity || 0) * extraPerItem) * 100) / 100;
  const selectedPaid = sales.reduce((sum, sale) => sum + Math.min(saleDue(sale), Number(allocations[sale.id] || 0)), 0);
  const selectedUnpaid = sales.reduce((sum, sale) => sum + Math.max(0, saleDue(sale) - Number(allocations[sale.id] || 0)), 0);
  const payableAmount = Math.min(selectedUnpaid, remainingDue);
  const invalidAllocations = Object.entries(allocations).some(([saleId, amount]) => {
    const sale = invoiceSales.find((item) => item.id === saleId);
    return !sale || Number(amount) > saleDue(sale) + 0.005;
  }) || allocatedAmount > Number(invoice.paidAmount || 0) + 0.005;

  const exportSalesPdf = () => {
    try {
      const doc = new jsPDF({ orientation: 'landscape' });
      doc.setFontSize(15);
      doc.setFont('helvetica', 'bold');
      doc.text(pdfText(`Articles vendus - ${invoice.invoiceNumber || 'sans code'}`), 14, 16);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      const selectedArticle = articleOptions.find(item => item.variantId === articleFilter);
      const articleLabel = selectedArticle ? `${selectedArticle.productName} ${selectedArticle.variantSize || ''}`.trim() : 'Tous les articles';
      autoTable(doc, {
        startY: 20,
        body: [
          ['Livraison du', startDate || 'début', 'au', endDate || 'sans limite', 'Article', articleLabel],
          ['Quantité vendue', String(totalQuantity), 'Total vendu', formatDotMoney(totalAmount), 'DTF utilisé estimé', `${(dtfUsageRatio * 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}%${hasDtfLengthData ? ` - ${dtfUsedLength.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} m` : ''}`],
          ['Coût DTF estimé', formatDotMoney(dtfUsedCost), "Main-d'oeuvre estimée", formatDotMoney(laborTotal), 'Somme demandée', formatDotMoney(combinedTotal)],
          ['Déjà associé aux ventes affichées', formatDotMoney(selectedPaid), 'Paiement non associé', formatDotMoney(unallocatedAmount), '', ''],
        ].map(row => row.map(pdfText)),
        theme: 'plain',
        styles: { fontSize: 8, cellPadding: 2 },
      });
      const summaryEnd = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
      autoTable(doc, {
        startY: summaryEnd + 4,
        head: [['Article', 'Statut commande', 'Date de livraison', 'Quantité', 'Prix unitaire', 'Total vendu', 'Règlement de la vente']],
        body: sales.length ? sales.map(sale => [
          `${sale.productName}${sale.variantSize ? ` - ${sale.variantSize}` : ''}`,
          sale.orderStatus === 'paid' ? 'Payée' : sale.orderStatus === 'delivered' ? 'Livrée' : 'En attente payer',
          sale.deliveryDate ? String(sale.deliveryDate).slice(0, 10) : '-',
          String(sale.quantity), formatDotMoney(Number(sale.unitPrice || 0)), formatDotMoney(Number(sale.totalPrice || 0)),
          Number(allocations[sale.id] || 0) >= saleDue(sale) - 0.005 && saleDue(sale) > 0 ? 'Réglée'
            : Number(allocations[sale.id] || 0) > 0 ? `Partiel : ${formatDotMoney(allocations[sale.id])}`
              : unallocatedAmount > 0.005 ? 'À identifier' : 'Non réglée',
        ].map(pdfText)) : [['Aucune commande sur cette période pour cette facture', '', '', '', '', '', '']],
        theme: 'grid',
        headStyles: { fillColor: [84, 70, 156] },
        styles: { fontSize: 8, cellPadding: 2 },
      });
      doc.save(`Ventes_${pdfFileName(invoice.invoiceNumber || 'sans_code')}.pdf`);
    } catch (error) {
      console.error('Erreur export PDF :', error);
      enqueueSnackbar('Impossible de générer le PDF des ventes', { variant: 'error' });
    }
  };

  return (
    <Box sx={{ mt: 2, p: 2, bgcolor: '#F7F7FA', border: '1px solid #E4E1EE', borderRadius: 2 }}>
      <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 1.5 }}>
        Articles vendus par période — {invoice.invoiceNumber || '(sans code)'}
      </Typography>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, mb: 1.5 }}>
        <TextField
          type="date"
          label="Début livraison"
          size="small"
          value={startDate}
          onChange={(event) => setStartDate(event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={{ minWidth: 175 }}
        />
        <TextField
          type="date"
          label="Fin livraison"
          size="small"
          value={endDate}
          onChange={(event) => setEndDate(event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={{ minWidth: 175 }}
        />
        <TextField
          select
          size="small"
          label="Article"
          value={articleFilter}
          onChange={(event) => setArticleFilter(event.target.value)}
          sx={{ minWidth: 220 }}
        >
          <MenuItem value="">Tous les articles</MenuItem>
          {articleOptions.map((sale) => (
            <MenuItem key={sale.variantId} value={sale.variantId}>
              {sale.productName}{sale.variantSize ? ` — ${sale.variantSize}` : ''}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label="Trier par"
          value={sort}
          onChange={(event) => setSort(event.target.value)}
          sx={{ minWidth: 190 }}
        >
          <MenuItem value="article-asc">Article (A → Z)</MenuItem>
          <MenuItem value="article-desc">Article (Z → A)</MenuItem>
          <MenuItem value="date-asc">Livraison (ancienne → récente)</MenuItem>
          <MenuItem value="date-desc">Livraison (récente → ancienne)</MenuItem>
        </TextField>
        <Box sx={{ flex: 1 }} />
        <Chip label={`${totalQuantity} article(s) vendu(s)`} color="primary" variant="outlined" />
      </Box>
      {invalidAllocations ? (
        <Alert severity="error" sx={{ mb: 1.5 }}>
          Des ventes déjà réglées ont été modifiées ou supprimées. Vérifiez les paiements avant de continuer.
        </Alert>
      ) : unallocatedAmount > 0.005 ? (
        <Alert severity="warning" sx={{ mb: 1.5 }}>
          {formatDotMoney(unallocatedAmount)} déjà payé(s) ne sont pas encore associés à des ventes. Filtrez les ventes concernées, puis confirmez « Associer le paiement existant ». Aucun montant ne sera ajouté.
        </Alert>
      ) : null}
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 1.25, mb: 1.5 }}>
        <Box sx={{ p: 1.5, bgcolor: '#FFFFFF', border: '1px solid #E4E1EE', borderRadius: 1.5 }}>
          <Typography variant="caption" color="text.secondary">Total vendu</Typography>
          <Typography fontWeight={800}>{formatDotMoney(totalAmount)}</Typography>
        </Box>
        <Box sx={{ p: 1.5, bgcolor: '#FFFFFF', border: '1px solid #E4E1EE', borderRadius: 1.5 }}>
          <Typography variant="caption" color="text.secondary">DTF utilisé estimé</Typography>
          <Typography fontWeight={800}>
            {hasDtfLengthData
              ? `${dtfUsedLength.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} m — ${(dtfUsageRatio * 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}%`
              : `${(dtfUsageRatio * 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}%`}
          </Typography>
          <Typography variant="caption" color="text.secondary">Coût estimé : {formatDotMoney(dtfUsedCost)}</Typography>
        </Box>
        <Box sx={{ p: 1.5, bgcolor: '#FFFFFF', border: '1px solid #E4E1EE', borderRadius: 1.5 }}>
          <Typography variant="caption" color="text.secondary">Main-d’œuvre estimée ({totalQuantity} × {formatDotMoney(Number(invoice.laborUnitPrice || 0))})</Typography>
          <Typography fontWeight={800}>{formatDotMoney(laborTotal)}</Typography>
        </Box>
        <Box sx={{ p: 1.5, bgcolor: '#54469C', color: '#FFFFFF', borderRadius: 1.5 }}>
          <Typography variant="caption" sx={{ color: 'rgba(255,255,255,0.8)' }}>Somme demandée</Typography>
          <Typography fontWeight={800}>{formatDotMoney(combinedTotal)}</Typography>
          <Typography variant="caption" sx={{ color: 'rgba(255,255,255,0.8)' }}>Ventes + coût DTF consommé + main-d’œuvre</Typography>
          <Typography variant="caption" display="block" sx={{ color: 'rgba(255,255,255,0.8)' }}>
            Déjà associé aux ventes affichées : {formatDotMoney(selectedPaid)}
          </Typography>
          {unallocatedAmount > 0.005 && !invalidAllocations ? (
            <Button
              size="small"
              variant="contained"
              onClick={() => onPay(invoice, sales.map((sale) => sale.id), 'reconcileSales')}
              disabled={isPaying || selectedUnpaid <= 0}
              sx={{ mt: 1, bgcolor: '#FFFFFF', color: '#54469C', '&:hover': { bgcolor: '#F1EFFA' } }}
            >
              Associer le paiement existant
            </Button>
          ) : (
            <Button
              size="small"
              variant="contained"
              onClick={() => onPay(invoice, sales.map((sale) => sale.id), 'paySales')}
              disabled={isPaying || payableAmount <= 0.005 || invalidAllocations}
              startIcon={isPaying ? <CircularProgress size={16} color="inherit" /> : undefined}
              sx={{ mt: 1, bgcolor: '#FFFFFF', color: '#54469C', '&:hover': { bgcolor: '#F1EFFA' } }}
            >
              {isPaying ? 'Enregistrement...' : `Payer ${formatDotMoney(payableAmount)}`}
            </Button>
          )}
          {selectedUnpaid > remainingDue && remainingDue > 0 && (
            <Typography variant="caption" display="block" sx={{ mt: 0.75, color: 'rgba(255,255,255,0.8)' }}>
              Paiement limité au reste dû : {formatDotMoney(remainingDue)}
            </Typography>
          )}
          {unallocatedAmount <= 0.005 && selectedUnpaid <= 0.005 && sales.length > 0 && (
            <Typography variant="caption" display="block" sx={{ mt: 0.75, color: 'rgba(255,255,255,0.8)' }}>
              Ces ventes sont déjà réglées.
            </Typography>
          )}
          {remainingDue === 0 && (
            <Typography variant="caption" display="block" sx={{ mt: 0.75, color: 'rgba(255,255,255,0.8)' }}>
              Facture entièrement réglée
            </Typography>
          )}
        </Box>
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, flexWrap: 'wrap', mb: showSales ? 1.5 : 0 }}>
        <Button size="small" variant="outlined" startIcon={<DownloadRoundedIcon />} onClick={exportSalesPdf}>
          Exporter les ventes en PDF
        </Button>
        <Button size="small" variant={showSales ? 'outlined' : 'contained'} onClick={() => setShowSales((visible) => !visible)}>
          {showSales ? 'Masquer les articles vendus' : 'Voir tous les articles vendus'}
        </Button>
      </Box>
      {showSales && <TableContainer sx={{ border: '1px solid #E4E1EE', borderRadius: 1, overflowX: 'auto' }}>
        <Table size="small" sx={{ minWidth: 760, '& .MuiTableCell-root': { border: '1px solid #E5E7EB' }, '& thead .MuiTableCell-root': { bgcolor: '#54469C', color: '#FFFFFF', fontWeight: 700, whiteSpace: 'nowrap' }, '& tbody .MuiTableRow-root:nth-of-type(even)': { bgcolor: '#F5F5F7' } }}>
          <TableHead>
            <TableRow>
              <TableCell>Article</TableCell>
              <TableCell>Statut commande</TableCell>
              <TableCell>Date de livraison</TableCell>
              <TableCell align="right">Quantité</TableCell>
              <TableCell align="right">Prix unitaire</TableCell>
              <TableCell align="right">Total vendu</TableCell>
              <TableCell>Règlement de la vente</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {sales.map((sale) => (
              <TableRow key={sale.id} hover>
                <TableCell>{sale.productName}{sale.variantSize ? ` — ${sale.variantSize}` : ''}</TableCell>
                <TableCell>
                  <Chip
                    size="small"
                    variant="outlined"
                    color={sale.orderStatus === 'paid' ? 'success' : sale.orderStatus === 'delivered' ? 'info' : 'warning'}
                    label={sale.orderStatus === 'paid' ? 'Payée' : sale.orderStatus === 'delivered' ? 'Livrée' : 'En attente payer'}
                  />
                </TableCell>
                <TableCell>{sale.deliveryDate ? new Date(`${String(sale.deliveryDate).slice(0, 10)}T12:00:00`).toLocaleDateString('fr-FR') : '-'}</TableCell>
                <TableCell align="right">{sale.quantity}</TableCell>
                <TableCell align="right">{formatDotMoney(Number(sale.unitPrice || 0))}</TableCell>
                <TableCell align="right">{formatDotMoney(Number(sale.totalPrice || 0))}</TableCell>
                <TableCell>
                  {Number(allocations[sale.id] || 0) >= saleDue(sale) - 0.005 && saleDue(sale) > 0
                    ? 'Réglée'
                    : Number(allocations[sale.id] || 0) > 0
                      ? `Partiel : ${formatDotMoney(allocations[sale.id])}`
                      : unallocatedAmount > 0.005 ? 'À identifier' : 'Non réglée'}
                </TableCell>
              </TableRow>
            ))}
            {sales.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} align="center">Aucune commande sur cette période pour cette facture</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>}
    </Box>
  );
});

export default function ProductsPage() {
  const { enqueueSnackbar } = useSnackbar();
  const { user, selectedUserId, enterprises, startDataLoading, endDataLoading, setDataError } = useAuthStore();
  const companyName = enterprises.find(e => e.id === selectedUserId)?.name || 'Entreprise';
  const [products, setProducts] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [search, setSearch] = useState('');
  const [importLoading, setImportLoading] = useState(false);
  const debouncedSearch = useDebounce(search, 400);
  const [filterCategory, setFilterCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [variants, setVariants] = useState<VariantForm[]>([{ ...emptyVariant }]);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [cleanupDialogOpen, setCleanupDialogOpen] = useState(false);
  const [cleanupLoading, setCleanupLoading] = useState(false);
  const [sizeDialogOpen, setSizeDialogOpen] = useState(false);
  const [sizeDialogProduct, setSizeDialogProduct] = useState<Product | null>(null);
  const [specialOfferByProductId, setSpecialOfferByProductId] = useState<Record<string, SpecialOfferDetails>>({});
  const [invoices, setInvoices] = useState<PurchaseInvoiceApi[]>([]);
  const [exportingInvoiceId, setExportingInvoiceId] = useState<string | null>(null);
  const [payingInvoiceId, setPayingInvoiceId] = useState<string | null>(null);

  const handleExportOneInvoicePdf = async (inv: PurchaseInvoiceApi) => {
    setExportingInvoiceId(inv.id);
    try {
      const invTotal = inv.items.reduce((s, it) => s + (it.totalCost || 0), 0);
      const paidAmount = Number(inv.paidAmount || 0);
      const isPaid = invTotal > 0 && paidAmount >= invTotal;
      const status = isPaid ? 'Payé' : paidAmount > 0 ? 'Payer en cours' : 'Non payé';

      const doc = new jsPDF({ orientation: 'landscape' });
      doc.setFontSize(16);
      doc.setFont('helvetica', 'bold');
      doc.text(pdfText(companyName), 14, 15);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(14);
      doc.text(pdfText(`Facture : ${inv.invoiceNumber || '(sans code)'}`), 14, 23);
      doc.setFontSize(10);
      const addedOn = (inv.invoiceDate || '').replace('T', ' ').slice(0, 16);
      doc.text(pdfText(`Ajoutée le : ${addedOn || '-'}${inv.supplier ? ` - Fournisseur : ${inv.supplier}` : ''}`), 14, 30, { maxWidth: 265 });
      doc.text(pdfText(`Statut : ${status} - Total : ${formatDotMoney(invTotal)} - Payé : ${formatDotMoney(paidAmount)} - Reste : ${formatDotMoney(Math.max(0, invTotal - paidAmount))}`), 14, 36, { maxWidth: 265 });

      const tableData = inv.items.map((it) => {
        const soldQty = Number(it.soldQuantity || 0);
        const stockQty = Number(it.currentStock || 0);
        return [
          pdfText(`${it.productName}${it.category?.trim().toLowerCase() === 'print dtf' ? `\nDTF utilisé : ${Number(it.dtfUsedPercent || 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}%${it.dtfTotalLengthMeters != null ? ` - ${Number(it.dtfUsedLengthMeters || 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} m / ${Number(it.dtfTotalLengthMeters).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} m` : ''}` : ''}`),
          pdfText(it.variantSize || '-'),
          pdfText(it.description || '-'),
          String(it.quantity),
          String(soldQty),
          String(stockQty),
          formatDotMoney(it.quantity * it.unitCost),
          formatDotMoney(soldQty * it.unitCost),
          formatDotMoney(stockQty * it.unitCost),
          formatDotMoney(it.unitCost),
          formatDotMoney(it.totalCost),
        ];
      });
      const totalRow = [
        'TOTAL', '-', '-',
        formatDot(inv.items.reduce((s, it) => s + it.quantity, 0)),
        formatDot(inv.items.reduce((s, it) => s + Number(it.soldQuantity || 0), 0)),
        formatDot(inv.items.reduce((s, it) => s + Number(it.currentStock || 0), 0)),
        formatDotMoney(inv.items.reduce((s, it) => s + it.quantity * it.unitCost, 0)),
        formatDotMoney(inv.items.reduce((s, it) => s + Number(it.soldQuantity || 0) * it.unitCost, 0)),
        formatDotMoney(inv.items.reduce((s, it) => s + Number(it.currentStock || 0) * it.unitCost, 0)),
        '-',
        formatDotMoney(invTotal),
      ];

      autoTable(doc, {
        startY: 42,
        head: [[
          'Produit', 'Variante', 'Description',
          'Qté entrée', 'Qté vendue', 'Stock actuel',
          'Valeur stock entré', 'Valeur stock vendu', 'Valeur stock actuel',
          'Prix unitaire', 'Montant HT',
        ]],
        body: tableData,
        foot: [totalRow],
        theme: 'grid',
        headStyles: { fillColor: [84, 70, 156], fontSize: 7 },
        footStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'bold', fontSize: 7 },
        bodyStyles: { fontSize: 7 },
      });

      const laborTotal = inv.items
        .filter(item => ['vetement', 'vetements'].includes(String(item.category || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()))
        .reduce((sum, item) => sum + Number(item.quantity || 0) * Number(inv.laborUnitPrice || 0), 0);
      const tableEnd = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
      autoTable(doc, {
        startY: tableEnd + 5,
        margin: { left: 165, right: 14 },
        body: [
          ['Sous-total', formatDotMoney(invTotal)],
          ["Total main-d'oeuvre (hors facture)", formatDotMoney(laborTotal)],
          ['Déjà payé', formatDotMoney(paidAmount)],
          ['Reste à payer', formatDotMoney(Math.max(0, invTotal - paidAmount))],
          ['TOTAL FACTURE', formatDotMoney(invTotal)],
        ].map(row => row.map(pdfText)),
        theme: 'plain',
        styles: { fontSize: 9, cellPadding: 2 },
        columnStyles: { 1: { halign: 'right' } },
      });
      doc.save(`Stock_${pdfFileName(inv.invoiceNumber || 'sans_code')}.pdf`);
    } catch (error) {
      console.error('Export error:', error);
      enqueueSnackbar('Impossible de générer le PDF du stock', { variant: 'error' });
    } finally {
      setExportingInvoiceId(null);
    }
  };
  const [tabIndex, setTabIndex] = useState(0);

  const getErrorMessage = useCallback((error: unknown, fallback: string) => {
    if (error instanceof Error) return error.message;
    return fallback;
  }, []);

  const fetchProducts = useCallback(async () => {
    if (!selectedUserId) return;
    setLoading(true);
    startDataLoading();
    try {
      const [productsRes, offersRes] = await Promise.all([
        fetch(`/api/products?search=${debouncedSearch}&category=${filterCategory}&page=${page + 1}&limit=${rowsPerPage}&userId=${selectedUserId}`),
        fetch(`/api/special-offers?mode=offers&userId=${selectedUserId}`),
      ]);
      const data = await productsRes.json();
      const offersData = await offersRes.json();
      if (!productsRes.ok || !offersRes.ok) {
        throw new Error(data?.error || offersData?.error || 'Erreur serveur');
      }
      setProducts(Array.isArray(data.products) ? data.products : []);
      setTotal(typeof data.total === 'number' ? data.total : 0);
      const offers = Array.isArray(offersData.offers) ? (offersData.offers as SpecialOfferDetails[]) : [];
      const byProductId: Record<string, SpecialOfferDetails> = {};
      offers.forEach((offer) => {
        byProductId[offer.productId] = offer;
      });
      setSpecialOfferByProductId(byProductId);
      setDataError(null);
    } catch (error) {
      enqueueSnackbar('Erreur de chargement', { variant: 'error' });
      setDataError(getErrorMessage(error, 'Erreur chargement produits'));
    } finally {
      setLoading(false);
      endDataLoading();
    }
  }, [debouncedSearch, filterCategory, page, rowsPerPage, enqueueSnackbar, selectedUserId, startDataLoading, endDataLoading, setDataError, getErrorMessage]);

  useEffect(() => { fetchProducts(); }, [fetchProducts]);

  // Factures d'achat pour l'onglet "Produits par facture"
  useEffect(() => {
    if (!selectedUserId) return;
    let cancelled = false;
    fetch(`/api/purchase-invoices?userId=${selectedUserId}`)
      .then((r) => r.json())
      .then((d) => { if (!cancelled) setInvoices(Array.isArray(d.invoices) ? d.invoices : []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [selectedUserId]);

  const handleInvoicePayment = async (invoice: PurchaseInvoiceApi, saleIds: string[], action: 'paySales' | 'reconcileSales') => {
    if (!selectedUserId || saleIds.length === 0 || payingInvoiceId) return;
    if (action === 'reconcileSales' && !window.confirm(
      'Confirmez-vous que les ventes affichées correspondent au paiement déjà enregistré ? Cette opération n’ajoute aucun nouveau paiement.'
    )) return;
    setPayingInvoiceId(invoice.id);
    try {
      const response = await fetch('/api/purchase-invoices', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: invoice.id, userId: selectedUserId, action, saleIds }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Erreur lors de l’enregistrement du paiement');

      setInvoices((current) => current.map((item) => item.id === invoice.id
        ? { ...item, paidAmount: Number(result.paidAmount || 0), paid: Number(result.paid || 0), salePaymentAllocations: result.salePaymentAllocations }
        : item));
      enqueueSnackbar(
        action === 'reconcileSales'
          ? `${formatDotMoney(Number(result.allocated || 0))} du paiement existant associé aux ventes sélectionnées.`
          : `${formatDotMoney(Number(result.allocated || 0))} ajouté à « Déjà payé » sur la facture.`,
        { variant: 'success' },
      );
    } catch (error) {
      enqueueSnackbar(getErrorMessage(error, 'Erreur lors de l’enregistrement du paiement'), { variant: 'error' });
    } finally {
      setPayingInvoiceId(null);
    }
  };

  const resetForm = () => {
    setName(''); setDescription(''); setCategory(''); setImageUrl('');
    setVariants([{ ...emptyVariant }]); setEditingProduct(null);
  };

  const openEdit = (product: Product) => {
    setEditingProduct(product);
    setName(product.name); setDescription(product.description); setCategory(product.category); setImageUrl(product.imageUrl || '');
    const pv = product.variants || [];
    setVariants(pv.length > 0
      ? pv.map((v: ProductVariant) => ({ id: v.id, size: v.size, color: v.color || '', price: v.price, purchasePrice: v.purchasePrice || 0, stock: v.stock, sku: v.sku }))
      : [{ ...emptyVariant }]);
    setDialogOpen(true);
  };

  const handleImportZip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!selectedUserId) {
      enqueueSnackbar('Veuillez sélectionner une entreprise', { variant: 'error' });
      return;
    }

    setImportLoading(true);
    try {
      const zip = await JSZip.loadAsync(file);
      const jsonFile = Object.values(zip.files).find(f => f.name.endsWith('.json'));
      
      if (!jsonFile) {
        throw new Error("Aucun fichier JSON trouvé dans le ZIP.");
      }

      const jsonContent = await jsonFile.async("string");
      const data = JSON.parse(jsonContent);

      if (!data.produits || !Array.isArray(data.produits)) {
         throw new Error("Format JSON invalide. Le champ 'produits' est manquant.");
      }

      const res = await fetch('/api/products/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: selectedUserId,
          username: user?.username,
          importData: data
        })
      });

      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Erreur lors de l'importation");

      enqueueSnackbar(result.message || "Importation réussie", { variant: 'success' });
      fetchProducts();
    } catch (err: any) {
      console.error(err);
      enqueueSnackbar(err.message || "Erreur lors de l'importation", { variant: 'error' });
    } finally {
      setImportLoading(false);
      e.target.value = ''; // Reset input
    }
  };

  const handleSave = async () => {
    if (!name.trim()) { enqueueSnackbar('Le nom est requis', { variant: 'warning' }); return; }
    if (!category.trim()) { enqueueSnackbar('La catégorie est requise', { variant: 'warning' }); return; }
    if (!selectedUserId) { enqueueSnackbar('Utilisateur requis', { variant: 'error' }); return; }
    const validVariants = variants.filter(v => v.size || v.sku || v.price > 0 || v.stock > 0);
    try {
      const method = editingProduct ? 'PUT' : 'POST';
      const body = editingProduct
        ? { id: editingProduct.id, name, description, category, imageUrl, isActive: true, variants: validVariants, userId: selectedUserId, username: user?.username }
        : { name, description, category, imageUrl, variants: validVariants, userId: selectedUserId, username: user?.username };
      const res = await fetch('/api/products', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (res.ok) {
        enqueueSnackbar(editingProduct ? 'Produit modifié' : 'Produit ajouté', { variant: 'success' });
        setDialogOpen(false); resetForm(); fetchProducts();
      } else {
        const errorBody = await res.json().catch(() => null);
        enqueueSnackbar(errorBody?.error || 'Erreur lors de la sauvegarde', { variant: 'error' });
      }
    } catch { enqueueSnackbar('Erreur lors de la sauvegarde', { variant: 'error' }); }
  };

  const handleDelete = async () => {
    if (!productToDelete) return;
    if (!selectedUserId) { enqueueSnackbar('Utilisateur requis', { variant: 'error' }); return; }
    try {
      const res = await fetch(`/api/products?id=${productToDelete.id}&userId=${selectedUserId}&username=${encodeURIComponent(user?.username || '')}`, { method: 'DELETE' });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.mode === 'archived') {
          enqueueSnackbar('Produit archivé et stock remis à 0 (commandes conservées)', { variant: 'success' });
        } else {
          enqueueSnackbar('Produit supprimé', { variant: 'success' });
        }
        setDeleteDialogOpen(false); setProductToDelete(null); fetchProducts();
      } else {
        const data = await res.json().catch(() => null);
        enqueueSnackbar(data?.error || 'Erreur lors de la suppression', { variant: 'error' });
      }
    } catch { enqueueSnackbar('Erreur lors de la suppression', { variant: 'error' }); }
  };

  const handleCleanupStock = async () => {
    if (!selectedUserId) {
      enqueueSnackbar('Utilisateur requis', { variant: 'error' });
      return;
    }
    setCleanupLoading(true);
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'cleanupStock',
          userId: selectedUserId,
          username: user?.username || '',
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        enqueueSnackbar(data?.error || 'Erreur pendant le nettoyage', { variant: 'error' });
        return;
      }
      enqueueSnackbar(
        `Nettoyage terminé: ${data.deletedCount || 0} supprimés, ${data.archivedCount || 0} archivés`,
        { variant: 'success' }
      );
      setCleanupDialogOpen(false);
      fetchProducts();
    } catch {
      enqueueSnackbar('Erreur pendant le nettoyage', { variant: 'error' });
    } finally {
      setCleanupLoading(false);
    }
  };


  const addVariant = () => setVariants([...variants, { ...emptyVariant }]);
  const removeVariant = (index: number) => setVariants(variants.filter((_, i) => i !== index));
  const updateVariant = (index: number, field: keyof VariantForm, value: string | number) => {
    const updated = [...variants];
    updated[index] = { ...updated[index], [field]: value };
    setVariants(updated);
  };

  const productStats = useMemo(() => {
    const map = new Map<string, { totalStock: number; minPrice: number; variantCount: number }>();
    for (const product of products) {
      const variants = product.variants || [];
      let totalStock = 0;
      let minPrice = 0;
      if (variants.length > 0) {
        minPrice = variants[0].price || 0;
        for (const v of variants) {
          totalStock += v.stock;
          if (v.price < minPrice) minPrice = v.price;
        }
      }
      map.set(product.id, { totalStock, minPrice, variantCount: variants.length });
    }
    return map;
  }, [products]);

  const dtfUsageByProduct = useMemo(() => {
    const usageTotals = new Map<string, {
      weightedPercent: number;
      weight: number;
      usedLengthMeters: number;
      totalLengthMeters: number;
      hasLengthData: boolean;
    }>();

    for (const invoice of invoices) {
      for (const item of invoice.items) {
        if (item.category?.trim().toLowerCase() !== 'print dtf' || !item.productId) continue;
        const totalLength = Number(item.dtfTotalLengthMeters || 0);
        const usedLength = Number(item.dtfUsedLengthMeters || 0);
        const weight = totalLength > 0 ? totalLength : Number(item.quantity || 0);
        const totals = usageTotals.get(item.productId) || {
          weightedPercent: 0,
          weight: 0,
          usedLengthMeters: 0,
          totalLengthMeters: 0,
          hasLengthData: true,
        };
        totals.weightedPercent += Number(item.dtfUsedPercent || 0) * weight;
        totals.weight += weight;
        if (totalLength > 0) {
          totals.usedLengthMeters += usedLength;
          totals.totalLengthMeters += totalLength;
        } else {
          totals.hasLengthData = false;
        }
        usageTotals.set(item.productId, totals);
      }
    }

    return new Map(Array.from(usageTotals, ([productId, totals]) => [productId, {
      percentage: totals.weight > 0 ? totals.weightedPercent / totals.weight : 0,
      usedLengthMeters: totals.usedLengthMeters,
      totalLengthMeters: totals.totalLengthMeters,
      hasLengthData: totals.hasLengthData,
    }]));
  }, [invoices]);

  const productsByInvoice = useMemo(() => {
    const productById = new Map(products.map((product) => [product.id, product]));
    const invoiceProductIds = new Set<string>();
    const groups: Array<{
      id: string;
      invoiceNumber: string;
      supplier: string;
      products: Array<{ product: Product; totalStock: number | null }>;
    }> = invoices.map((invoice) => {
      const productIds = Array.from(new Set(invoice.items.map((item) => item.productId).filter(Boolean)));
      productIds.forEach((productId) => invoiceProductIds.add(productId));
      return {
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber?.trim() || 'Facture sans numéro',
        supplier: invoice.supplier,
        products: productIds.flatMap((productId) => {
          const product = productById.get(productId);
          if (!product) return [];
          const totalStock = invoice.items
            .filter((item) => item.productId === productId)
            .reduce((sum, item) => sum + Number(item.currentStock || 0), 0);
          return [{ product, totalStock }];
        }),
      };
    }).filter((group) => group.products.length > 0);
    const unassignedProducts = products.filter((product) => !invoiceProductIds.has(product.id));
    if (unassignedProducts.length > 0) {
      groups.push({
        id: 'unassigned',
        invoiceNumber: 'Sans facture',
        supplier: '',
        products: unassignedProducts.map((product) => ({ product, totalStock: null })),
      });
    }
    return groups;
  }, [invoices, products]);

  return (
    <Box sx={{ display: 'flex', height: '100vh', bgcolor: 'background.default', overflow: 'hidden' }}>
      <Sidebar />
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <Header title="Gestion du Stock" subtitle={`${total} produits enregistrés`} />
        
        <Box sx={{ borderBottom: 1, borderColor: 'divider', px: 3, pt: 1, bgcolor: 'background.paper' }}>
          <Tabs value={tabIndex} onChange={(e, v) => setTabIndex(v)}>
            <Tab label="Liste des produits" />
            <Tab label="Produits par facture" />
          </Tabs>
        </Box>

        <Box sx={{ flex: 1, overflow: 'auto' }}>
          {loading && <LinearProgress />}
          
          {tabIndex === 0 && (
            <Box sx={{ p: 3 }}>
            {/* Actions Bar */}
          <Card sx={{ mb: 3 }}>
            <CardContent sx={{ display: 'flex', gap: 2, alignItems: 'center', py: 2, '&:last-child': { pb: 2 } }}>
              <TextField placeholder="Rechercher un produit..." size="small" value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(0); }}
                slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search /></InputAdornment> } }}
                sx={{ minWidth: 280 }}
              />
              <TextField
                size="small"
                label="Catégorie"
                value={filterCategory}
                onChange={(e) => { setFilterCategory(e.target.value); setPage(0); }}
                sx={{ minWidth: 180 }}
              />
              <Box sx={{ flex: 1 }} />
              <Button
                variant="outlined"
                color="warning"
                startIcon={<AutoDelete />}
                onClick={() => setCleanupDialogOpen(true)}
              >
                Nettoyer stock
              </Button>
              <Button
                  variant="contained"
                  component="label"
                  startIcon={importLoading ? <CircularProgress size={20} color="inherit" /> : <Add />}
                  disabled={importLoading}
                >
                  {importLoading ? 'Importation...' : 'Importer (.zip)'}
                  <input type="file" hidden accept=".zip" onChange={handleImportZip} />
                </Button>
              </CardContent>
          </Card>

          {/* Table */}
          <Card>
            <TableContainer sx={{ maxHeight: 520 }}>
              <Table stickyHeader>
                <TableHead>
                  <TableRow>
                    <TableCell>Produit</TableCell>
                    <TableCell>Catégorie</TableCell>
                    <TableCell align="center">Tailles</TableCell>
                    <TableCell align="center">Stock facture</TableCell>
                    <TableCell align="right">Prix à partir de</TableCell>
                    <TableCell align="center">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {productsByInvoice.flatMap((invoiceGroup) => [
                    <TableRow key={`invoice-${invoiceGroup.id}`}>
                      <TableCell colSpan={6} sx={{ bgcolor: 'action.hover', py: 1 }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                          <Typography variant="subtitle2" fontWeight={700}>{invoiceGroup.invoiceNumber}</Typography>
                          {invoiceGroup.supplier && <Chip size="small" variant="outlined" label={`Fournisseur : ${invoiceGroup.supplier}`} />}
                          <Typography variant="caption" color="text.secondary">{invoiceGroup.products.length} produit(s)</Typography>
                        </Box>
                      </TableCell>
                    </TableRow>,
                    ...invoiceGroup.products.map(({ product, totalStock: invoiceStock }) => {
                      const stats = productStats.get(product.id) || { totalStock: 0, minPrice: 0, variantCount: 0 };
                      return (
                        <ProductRow
                          key={`${invoiceGroup.id}-${product.id}`}
                          product={product}
                          totalStock={invoiceStock ?? stats.totalStock}
                          minPrice={stats.minPrice}
                          variantCount={stats.variantCount}
                          dtfUsage={dtfUsageByProduct.get(product.id)}
                          onEdit={openEdit}
                          onViewSizes={(p) => { setSizeDialogProduct(p); setSizeDialogOpen(true); }}
                          onDelete={(p) => { setProductToDelete(p); setDeleteDialogOpen(true); }}
                        />
                      );
                    }),
                  ])}
                  {products.length === 0 && !loading && (
                    <TableRow><TableCell colSpan={6} align="center" sx={{ py: 6 }}>
                      <Inventory sx={{ fontSize: 48, color: 'text.secondary', mb: 1 }} />
                      <Typography color="text.secondary">Aucun produit trouvé</Typography>
                    </TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePagination component="div" count={total} page={page} onPageChange={(_, p) => setPage(p)}
              rowsPerPage={rowsPerPage} onRowsPerPageChange={(e) => { setRowsPerPage(parseInt(e.target.value)); setPage(0); }}
              rowsPerPageOptions={[10, 25, 50, 100]} labelRowsPerPage="Lignes par page"
            />
          </Card>
          </Box>
          )}

          {tabIndex === 1 && (
            <Box sx={{ p: 3 }}>
              <Typography variant="h6" fontWeight={700} sx={{ mb: 2 }}>
                Produits par facture
              </Typography>
              <CashSalesComparison key={selectedUserId || ''} userId={selectedUserId || ''} />
              {(() => {
                let paidCount = 0, paidValue = 0, unpaidCount = 0, unpaidValue = 0, totalRemaining = 0;
                for (const inv of invoices) {
                  const invTotal = inv.items.reduce((s, it) => s + (it.totalCost || 0), 0);
                  const paidAmount = Number(inv.paidAmount || 0);
                  const remaining = Math.max(0, invTotal - paidAmount);
                  if (invTotal > 0 && paidAmount >= invTotal) {
                    paidCount += 1;
                    paidValue += invTotal;
                  } else {
                    unpaidCount += 1;
                    unpaidValue += invTotal;
                  }
                  totalRemaining += remaining;
                }
                const stats = [
                  { label: 'Factures payées', count: paidCount, value: paidValue, color: 'success.main' },
                  { label: 'Factures non payées', count: unpaidCount, value: unpaidValue, color: 'warning.main' },
                  { label: 'Total reste à payer', count: null, value: totalRemaining, color: 'error.main' },
                ];
                return (
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, mb: 3 }}>
                    {stats.map((s) => (
                      <Card key={s.label} sx={{ flex: '1 1 220px', border: '1px solid', borderColor: 'divider', boxShadow: 'none' }}>
                        <CardContent sx={{ py: 2 }}>
                          <Typography variant="body2" color="text.secondary" fontWeight={700}>{s.label}</Typography>
                          <Typography variant="h6" fontWeight={900} sx={{ color: s.color }}>{formatDotMoney(s.value)}</Typography>
                          {s.count !== null && (
                            <Chip size="small" label={`${s.count} facture${s.count > 1 ? 's' : ''}`} sx={{ mt: 0.5 }} />
                          )}
                        </CardContent>
                      </Card>
                    ))}
                  </Box>
                );
              })()}
              {invoices.map((inv) => {
                const invTotal = inv.items.reduce((sum, item) => sum + Number(item.totalCost || 0), 0);
                const columnTotals = inv.items.reduce((totals, item) => {
                  const soldQuantity = Number(item.soldQuantity || 0);
                  const currentStock = Number(item.currentStock || 0);
                  return {
                    enteredQuantity: totals.enteredQuantity + Number(item.quantity || 0),
                    soldQuantity: totals.soldQuantity + soldQuantity,
                    currentStock: totals.currentStock + currentStock,
                    entryValue: totals.entryValue + Number(item.quantity || 0) * Number(item.unitCost || 0),
                    soldValue: totals.soldValue + soldQuantity * Number(item.unitCost || 0),
                    currentValue: totals.currentValue + currentStock * Number(item.unitCost || 0),
                  };
                }, { enteredQuantity: 0, soldQuantity: 0, currentStock: 0, entryValue: 0, soldValue: 0, currentValue: 0 });
                const laborTotal = inv.items
                  .filter((item) => ['vetement', 'vetements'].includes(String(item.category || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()))
                  .reduce((sum, item) => sum + Number(item.quantity || 0) * Number(inv.laborUnitPrice || 0), 0);
                const paidAmount = Number(inv.paidAmount || 0);
                const isPaid = invTotal > 0 && paidAmount >= invTotal;
                const status = isPaid ? 'Payé' : paidAmount > 0 ? 'Payer en cours' : 'Non payé';
                const statusColor: 'success' | 'info' | 'warning' = isPaid ? 'success' : paidAmount > 0 ? 'info' : 'warning';
                const addedOn = (inv.invoiceDate || '').replace('T', ' ').slice(0, 16);
                return (
                  <Card key={inv.id} sx={{ mb: 3, border: '1px solid', borderColor: '#E5E1EF', boxShadow: '0 8px 24px rgba(39,31,72,0.08)', overflow: 'hidden' }}>
                    <CardContent>
                      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, mb: 1.5 }}>
                        <Typography variant="subtitle1" fontWeight={700}>
                          {inv.invoiceNumber || '(sans code)'}
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                          {addedOn ? `ajoutée le ${addedOn}` : ''}{inv.supplier ? ` — Fournisseur : ${inv.supplier}` : ''}
                        </Typography>
                        <Chip size="small" color={statusColor} label={status} />
                        <IconButton
                          size="small"
                          title="Exporter le stock de cette facture en PDF"
                          aria-label="Exporter le stock de cette facture en PDF"
                          onClick={() => handleExportOneInvoicePdf(inv)}
                          disabled={exportingInvoiceId === inv.id}
                        >
                          {exportingInvoiceId === inv.id
                            ? <CircularProgress size={18} />
                            : <DownloadRoundedIcon sx={{ fontSize: 20 }} />}
                        </IconButton>
                        <Box sx={{ flex: 1 }} />
                        <Typography variant="body2">
                          Total : <strong>{formatDotMoney(invTotal)}</strong>
                          {' '}— Payé : {formatDotMoney(paidAmount)}
                          {!isPaid ? ` — Reste : ${formatDotMoney(invTotal - paidAmount)}` : ''}
                        </Typography>
                      </Box>
                      <TableContainer sx={{ border: '1px solid #E4E1EE', borderRadius: 2, overflowX: 'auto' }}>
                        <Table
                          size="small"
                          sx={{
                            width: '100%',
                            minWidth: 1400,
                            tableLayout: 'fixed',
                            borderCollapse: 'separate',
                            borderSpacing: 0,
                            '& .MuiTableCell-root': { borderBottom: '1px solid #E5E7EB', borderRight: '1px solid #E5E7EB', px: 1.25, py: 1.25 },
                            '& .MuiTableCell-root:last-child': { borderRight: 0 },
                            '& thead .MuiTableCell-root': { bgcolor: '#54469C', color: '#FFFFFF', fontWeight: 700, borderColor: 'rgba(255,255,255,0.2)', whiteSpace: 'nowrap', fontSize: '0.7rem', lineHeight: 1.35 },
                            '& tbody .MuiTableCell-root:nth-of-type(n+4)': { whiteSpace: 'nowrap' },
                            '& tbody .MuiTableRow-root:nth-of-type(even)': { bgcolor: '#F5F5F7' },
                            '& tbody .MuiTableRow-root:hover': { bgcolor: '#EEECF7' },
                          }}
                        >
                          <colgroup>
                            <col style={{ width: 165 }} />
                            <col style={{ width: 100 }} />
                            <col style={{ width: 135 }} />
                            <col style={{ width: 90 }} />
                            <col style={{ width: 90 }} />
                            <col style={{ width: 105 }} />
                            <col style={{ width: 155 }} />
                            <col style={{ width: 155 }} />
                            <col style={{ width: 155 }} />
                            <col style={{ width: 125 }} />
                            <col style={{ width: 125 }} />
                          </colgroup>
                          <TableHead>
                            <TableRow>
                              <TableCell>Produit</TableCell>
                              <TableCell>Variante</TableCell>
                              <TableCell>Description</TableCell>
                              <TableCell align="right">Entrée</TableCell>
                              <TableCell align="right">Vendue</TableCell>
                              <TableCell align="right">Stock actuel</TableCell>
                              <TableCell align="right">Valeur entrée</TableCell>
                              <TableCell align="right">Valeur vendue</TableCell>
                              <TableCell align="right">Valeur actuelle</TableCell>
                              <TableCell align="right">Prix unitaire</TableCell>
                              <TableCell align="right">Montant HT</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {inv.items.map((it) => {
                              const soldQty = Number(it.soldQuantity || 0);
                              const stockQty = Number(it.currentStock || 0);
                              return (
                                <TableRow key={it.id}>
                                  <TableCell>
                                    {it.productName}
                                    {it.category?.trim().toLowerCase() === 'print dtf' && (
                                      <Typography variant="caption" display="block" color="text.secondary">
                                        DTF utilisé : {Number(it.dtfUsedPercent || 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}%
                                        {it.dtfTotalLengthMeters != null && ` — ${Number(it.dtfUsedLengthMeters || 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} m / ${Number(it.dtfTotalLengthMeters).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} m`}
                                      </Typography>
                                    )}
                                  </TableCell>
                                  <TableCell>{it.variantSize || '-'}</TableCell>
                                  <TableCell>{it.description || '-'}</TableCell>
                                  <TableCell align="right">{it.quantity}</TableCell>
                                  <TableCell align="right">{soldQty}</TableCell>
                                  <TableCell align="right">{stockQty}</TableCell>
                                  <TableCell align="right">{formatDotMoney(it.quantity * it.unitCost)}</TableCell>
                                  <TableCell align="right">{formatDotMoney(soldQty * it.unitCost)}</TableCell>
                                  <TableCell align="right">{formatDotMoney(stockQty * it.unitCost)}</TableCell>
                                  <TableCell align="right">{formatDotMoney(it.unitCost)}</TableCell>
                                  <TableCell align="right">{formatDotMoney(it.totalCost)}</TableCell>
                                </TableRow>
                              );
                            })}
                            {inv.items.length > 0 && (
                              <TableRow sx={{ bgcolor: '#EEECF7', '& .MuiTableCell-root': { fontWeight: 800, borderTop: '2px solid #54469C' } }}>
                                <TableCell>TOTAL</TableCell>
                                <TableCell>—</TableCell>
                                <TableCell>—</TableCell>
                                <TableCell align="right">{formatDot(columnTotals.enteredQuantity)}</TableCell>
                                <TableCell align="right">{formatDot(columnTotals.soldQuantity)}</TableCell>
                                <TableCell align="right">{formatDot(columnTotals.currentStock)}</TableCell>
                                <TableCell align="right">{formatDotMoney(columnTotals.entryValue)}</TableCell>
                                <TableCell align="right">{formatDotMoney(columnTotals.soldValue)}</TableCell>
                                <TableCell align="right">{formatDotMoney(columnTotals.currentValue)}</TableCell>
                                <TableCell align="right">—</TableCell>
                                <TableCell align="right">{formatDotMoney(invTotal)}</TableCell>
                              </TableRow>
                            )}
                            {inv.items.length === 0 && (
                              <TableRow>
                                <TableCell colSpan={11} align="center">
                                  <Typography color="text.secondary">Aucun article sur cette facture</Typography>
                                </TableCell>
                              </TableRow>
                            )}
                          </TableBody>
                        </Table>
                      </TableContainer>
                      <InvoiceSalesReport
                        invoice={inv}
                        onPay={handleInvoicePayment}
                        isPaying={payingInvoiceId === inv.id}
                      />
                      <Box sx={{ display: 'flex', justifyContent: 'flex-end', py: 2 }}>
                        <Box sx={{ width: 'min(100%, 460px)', display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                          <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                            <Typography color="text.secondary">Sous-total</Typography>
                            <Typography fontWeight={700}>{formatDotMoney(invTotal)}</Typography>
                          </Box>
                          <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                            <Typography color="text.secondary">Total main-d’œuvre (hors facture)</Typography>
                            <Typography fontWeight={700}>{formatDotMoney(laborTotal)}</Typography>
                          </Box>
                          <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                            <Typography color="text.secondary">Déjà payé</Typography>
                            <Typography fontWeight={700}>{formatDotMoney(paidAmount)}</Typography>
                          </Box>
                          <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                            <Typography color="text.secondary">Reste à payer</Typography>
                            <Typography fontWeight={700}>{formatDotMoney(Math.max(0, invTotal - paidAmount))}</Typography>
                          </Box>
                          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, mt: 0.5, p: 1.5, borderRadius: 1.5, bgcolor: '#54469C', color: '#FFFFFF' }}>
                            <Typography fontWeight={700}>TOTAL FACTURE</Typography>
                            <Typography fontWeight={800}>{formatDotMoney(invTotal)}</Typography>
                          </Box>
                        </Box>
                      </Box>
                    </CardContent>
                  </Card>
                );
              })}
              {invoices.length === 0 && !loading && (
                <Typography color="text.secondary">Aucune facture enregistrée</Typography>
              )}
            </Box>
          )}
        </Box>

        {/* Edit Dialog */}
        <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="md" fullWidth>
          <DialogTitle>Détail stock</DialogTitle>
          <DialogContent>
            <Grid container spacing={2} sx={{ mt: 0.5 }}>
              <Grid size={8}>
                <TextField fullWidth label="Nom du produit" value={name} onChange={(e) => setName(e.target.value)} required disabled />
              </Grid>
              <Grid size={4}>
                <TextField fullWidth label="Catégorie" value={category} onChange={(e) => setCategory(e.target.value)} required disabled />
              </Grid>
              <Grid size={12}>
                <TextField fullWidth label="Description" value={description} onChange={(e) => setDescription(e.target.value)} multiline rows={2} disabled />
              </Grid>

              {editingProduct && specialOfferByProductId[editingProduct.id] && (
                <Grid size={12}>
                  <Alert severity="info" sx={{ mb: 1 }}>
                    Cette offre spéciale contient {specialOfferByProductId[editingProduct.id].bundleQuantity} articles au total.
                  </Alert>
                  <TableContainer sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell>Article du pack</TableCell>
                          <TableCell align="center">Qté</TableCell>
                          <TableCell align="right">P.U</TableCell>
                          <TableCell align="right">Total</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {specialOfferByProductId[editingProduct.id].items.map((item) => (
                          <TableRow key={item.id}>
                            <TableCell>{item.productName} ({item.variantSize} {item.variantColor})</TableCell>
                            <TableCell align="center">{item.quantity}</TableCell>
                            <TableCell align="right">{Number(item.unitPrice || 0).toLocaleString('fr-FR')} MGA</TableCell>
                            <TableCell align="right">{Number(item.totalPrice || 0).toLocaleString('fr-FR')} MGA</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </Grid>
              )}

              <Grid size={12}>
                <Divider sx={{ my: 1 }} />
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                  <Typography variant="subtitle1" fontWeight={600}>Tailles du produit</Typography>
                </Box>

                {variants.map((variant, index) => (
                  <Box key={index} sx={{ display: 'flex', gap: 1.5, mb: 2, alignItems: 'center' }}>
                    <TextField label="Taille" value={variant.size} onChange={(e) => updateVariant(index, 'size', e.target.value)} size="small" sx={{ flex: 1 }} disabled />
                    <TextField label="Couleur" value={variant.color} onChange={(e) => updateVariant(index, 'color', e.target.value)} size="small" sx={{ flex: 1 }} disabled />
                    <TextField label="Valeur Envoyée" type="number" value={variant.purchasePrice} size="small" sx={{ flex: 1 }} disabled />
                    {editingProduct?.category?.trim().toLowerCase() !== 'print dtf' && (
                      <TextField label="Prix à revendre" type="number" value={variant.price} onChange={(e) => updateVariant(index, 'price', parseFloat(e.target.value) || 0)} size="small" sx={{ flex: 1 }} />
                    )}
                    <TextField label="Stock" type="number" value={variant.stock} size="small" sx={{ width: 90 }} disabled />
                    <TextField label="Code" value={variant.sku} onChange={(e) => updateVariant(index, 'sku', e.target.value)} size="small" sx={{ flex: 1 }} disabled />
                  </Box>
                ))}
              </Grid>
            </Grid>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setDialogOpen(false)}>Annuler</Button>
            <Button variant="contained" onClick={handleSave}>Modifier</Button>
          </DialogActions>
        </Dialog>

        <Dialog open={sizeDialogOpen} onClose={() => setSizeDialogOpen(false)} maxWidth="sm" fullWidth>
          <DialogTitle>Détails du produit</DialogTitle>
          <DialogContent>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Produit (Couleur) (Taille) (Code)</TableCell>
                  <TableCell align="right">Stock</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(sizeDialogProduct?.variants || []).map((v) => (
                  <TableRow key={v.id}>
                    <TableCell>
                      {sizeDialogProduct?.name} ({v.color || '-'}) ({v.size || '-'}) {v.sku ? `(${v.sku})` : ''}
                    </TableCell>
                    <TableCell align="right">{v.stock}</TableCell>
                  </TableRow>
                ))}
                {(!sizeDialogProduct?.variants || sizeDialogProduct.variants.length === 0) && (
                  <TableRow>
                    <TableCell colSpan={2} align="center">
                      <Typography color="text.secondary">Aucun détail disponible</Typography>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setSizeDialogOpen(false)}>Fermer</Button>
          </DialogActions>
        </Dialog>

        {/* Delete Dialog */}
        <Dialog open={deleteDialogOpen} onClose={() => setDeleteDialogOpen(false)}>
          <DialogTitle>Retirer ce produit du stock</DialogTitle>
          <DialogContent>
            <Typography>
              Le produit <strong>{productToDelete?.name}</strong> sera retiré du stock. S&apos;il existe dans des commandes déjà passées,
              il sera archivé automatiquement avec stock à 0 pour conserver l&apos;historique des ventes et des lives.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteDialogOpen(false)}>Annuler</Button>
            <Button variant="contained" color="warning" onClick={handleDelete}>Retirer du stock</Button>
          </DialogActions>
        </Dialog>

        <Dialog open={cleanupDialogOpen} onClose={() => !cleanupLoading && setCleanupDialogOpen(false)}>
          <DialogTitle>Nettoyer le stock</DialogTitle>
          <DialogContent>
            <Typography>
              Cette action supprime les produits non utilisés, archive automatiquement les produits liés à des commandes
              et met leur stock à 0. Les produits archivés ne s&apos;affichent plus dans les écrans de vente.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button disabled={cleanupLoading} onClick={() => setCleanupDialogOpen(false)}>Annuler</Button>
            <Button
              variant="contained"
              color="warning"
              disabled={cleanupLoading}
              onClick={handleCleanupStock}
            >
              {cleanupLoading ? 'Nettoyage...' : 'Confirmer'}
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Box>
  );
}
