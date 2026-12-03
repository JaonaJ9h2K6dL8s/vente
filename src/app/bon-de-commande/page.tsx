'use client';

import Header from '@/components/layout/Header';
import Sidebar from '@/components/layout/Sidebar';
import { useAuthStore } from '@/stores/authStore';
import { useDepartmentStore } from '@/stores/departmentStore';
import { useThemeStore } from '@/stores/themeStore';
import {
    Add,
    Close,
    Delete,
    Edit,
    Download,
    ExpandLess,
    ExpandMore,
    ReceiptLong,
    Visibility,
} from '@mui/icons-material';
import {
    Box,
    Button,
    Card,
    CardContent,
    Chip,
    Collapse,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    Grid,
    IconButton,
    LinearProgress,
    ListSubheader,
    MenuItem,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TextField,
    Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import { Fragment, useCallback, useEffect, useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface ProductVariant {
  id: string;
  size: string;
  color: string;
  price: number;
  purchasePrice: number;
  stock: number;
}

interface ProductItem {
  id: string;
  name: string;
  category: string;
  unit: string;
  variants: ProductVariant[];
}

interface InvoiceItemRow {
  productId: string;
  variantId: string;
  category: string;
  lengthMeters: number | null;
  description: string;
  quantity: number;
  unitPrice: number;
}

interface InvoiceApiItem {
  id: string;
  productId: string;
  variantId: string;
  productName: string;
  category: string;
  variantSize: string;
  description: string;
  quantity: number;
  unitCost: number;
  lengthMeters: number | null;
  pricePerMeter: number | null;
  dtfUsedPercent?: number;
  dtfTotalLengthMeters?: number | null;
  dtfUsedLengthMeters?: number | null;
  totalCost: number;
}

interface InvoiceApi {
  id: string;
  invoiceDate: string;
  supplier: string;
  invoiceNumber: string;
  reference: string;
  notes?: string;
  paid: number;
  paidAmount: number;
  laborUnitPrice: number;
  items: InvoiceApiItem[];
}

function isClothing(category: string | undefined): boolean {
  const normalized = (category || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  return normalized === 'vetement' || normalized === 'vetements';
}

function isPrintDtf(category: string | undefined): boolean {
  return (category || '').trim().toLowerCase() === 'print dtf';
}

function getDtfLengthMeters(size: string | undefined): number | null {
  const match = (size || '').match(/[×x]\s*(\d+(?:[.,]\d+)?)\s*(cm|m)\s*$/i);
  if (!match) return null;
  const length = Number(match[1].replace(',', '.')) / (match[2].toLowerCase() === 'cm' ? 100 : 1);
  return Number.isFinite(length) && length > 0 ? length : null;
}

function getInvoiceTotal(inv: InvoiceApi): number {
  return inv.items.reduce((sum, it) => sum + (it.totalCost || 0), 0);
}

function getPaymentStatus(inv: InvoiceApi): 'paid' | 'partial' | 'unpaid' {
  const total = getInvoiceTotal(inv);
  const paidAmount = Number(inv.paidAmount || 0);
  if (total > 0 && paidAmount >= total) return 'paid';
  if (paidAmount > 0) return 'partial';
  return 'unpaid';
}

function nowLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDateTime(value: string): string {
  if (!value) return '-';
  const v = value.replace('T', ' ');
  return v.length > 16 ? v.slice(0, 16) : v;
}

function formatMoney(value: number): string {
  return `${value.toLocaleString('fr-FR')} MGA`;
}

function formatDtfUsage(item: Pick<InvoiceApiItem, 'dtfUsedPercent' | 'dtfTotalLengthMeters' | 'dtfUsedLengthMeters'>): string {
  const percentage = Number(item.dtfUsedPercent || 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
  if (item.dtfTotalLengthMeters == null) return `DTF utilisé : ${percentage}%`;
  const usedLength = Number(item.dtfUsedLengthMeters || 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
  const totalLength = Number(item.dtfTotalLengthMeters).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
  return `DTF utilisé : ${percentage}% — ${usedLength} m / ${totalLength} m`;
}

const emptyItem = (): InvoiceItemRow => ({
  productId: '',
  variantId: '',
  category: '',
  lengthMeters: null,
  description: '',
  quantity: 1,
  unitPrice: 0,
});

export default function BonDeCommandePage() {
  const { enqueueSnackbar } = useSnackbar();
  const { selectedUserId, user, startDataLoading, endDataLoading, setDataError } = useAuthStore();
  const { selectedDepartmentId } = useDepartmentStore();
  const { company } = useThemeStore();
  const activeDepartmentId = selectedDepartmentId !== 'all' ? selectedDepartmentId : '';

  const [products, setProducts] = useState<ProductItem[]>([]);
  const [invoices, setInvoices] = useState<InvoiceApi[]>([]);
  const [loading, setLoading] = useState(true);

  const [invoiceDate, setInvoiceDate] = useState(nowLocal);
  const [supplier, setSupplier] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [reference, setReference] = useState('');
  const [laborUnitPrice, setLaborUnitPrice] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [items, setItems] = useState<InvoiceItemRow[]>([emptyItem()]);
  const [submitting, setSubmitting] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  const [detailInvoice, setDetailInvoice] = useState<InvoiceApi | null>(null);

  // Paiement de facture (partiel ou total)
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [paymentInvoice, setPaymentInvoice] = useState<InvoiceApi | null>(null);

  // Renommage du code de facture
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [renameInvoice, setRenameInvoice] = useState<InvoiceApi | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameSaving, setRenameSaving] = useState(false);

  // Nouveau produit
  const [newProductOpen, setNewProductOpen] = useState(false);
  const [newProductName, setNewProductName] = useState('');
  const [newProductCategory, setNewProductCategory] = useState('');
  const [newProductVariants, setNewProductVariants] = useState<Array<{ size: string; color: string }>>([]);
  const [savingNewProduct, setSavingNewProduct] = useState(false);

  const fetchData = useCallback(async () => {
    if (!selectedUserId) return;
    setLoading(true);
    startDataLoading();
    try {
      const deptParam = activeDepartmentId ? `&departmentId=${activeDepartmentId}` : '';
      const [invRes, prodRes] = await Promise.all([
        fetch(`/api/purchase-invoices?userId=${selectedUserId}`),
        fetch(`/api/products?limit=1000&userId=${selectedUserId}${deptParam}`),
      ]);
      const invData = await invRes.json();
      const prodData = await prodRes.json();
      if (!invRes.ok || !prodRes.ok) {
        throw new Error(invData?.error || prodData?.error || 'Erreur serveur');
      }
      setInvoices(invData.invoices || []);
      setProducts(prodData.products || []);
      setDataError(null);
    } catch (error) {
      enqueueSnackbar('Erreur de chargement', { variant: 'error' });
      setDataError(error instanceof Error ? error.message : 'Erreur de chargement');
    } finally {
      setLoading(false);
      endDataLoading();
    }
  }, [selectedUserId, activeDepartmentId, startDataLoading, endDataLoading, enqueueSnackbar, setDataError]);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    setDepartmentId(activeDepartmentId);
  }, [activeDepartmentId]);

  const updateItem = (index: number, patch: Partial<InvoiceItemRow>) => {
    setItems((prev) => prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)));
  };

  const getItemLengthMeters = (item: InvoiceItemRow) => {
    if (!isPrintDtf(item.category)) return null;
    if (item.lengthMeters != null) return item.lengthMeters;
    const variant = products.find((product) => product.id === item.productId)?.variants.find((entry) => entry.id === item.variantId);
    return getDtfLengthMeters(variant?.size);
  };

  const selectProduct = (index: number, productId: string) => {
    const product = products.find((p) => p.id === productId);
    const firstVariant = product?.variants?.[0];
    const length = isPrintDtf(product?.category) ? getDtfLengthMeters(firstVariant?.size) : null;
    updateItem(index, {
      productId,
      category: product?.category || '',
      lengthMeters: length,
      variantId: firstVariant?.id || '',
      unitPrice: firstVariant ? (firstVariant.purchasePrice || firstVariant.price || 0) / (length || 1) : 0,
    });
  };

  const selectVariant = (index: number, variantId: string) => {
    const product = products.find((p) => p.id === items[index].productId);
    const variant = product?.variants?.find((v) => v.id === variantId);
    const length = isPrintDtf(items[index].category) ? getDtfLengthMeters(variant?.size) : null;
    updateItem(index, {
      variantId,
      lengthMeters: length,
      unitPrice: variant ? (variant.purchasePrice || variant.price || 0) / (length || 1) : items[index].unitPrice,
    });
  };

  const totalHT = items.reduce((sum, item) => {
    const length = getItemLengthMeters(item);
    if (isPrintDtf(item.category) && item.variantId && !length) return sum;
    return sum + (item.quantity || 0) * (item.unitPrice || 0) * (length || 1);
  }, 0);

  const laborRate = Number(laborUnitPrice) || 0;
  const laborItems = items.filter((item) => item.variantId && item.quantity > 0 && isClothing(item.category));
  const laborTotal = laborItems.reduce((sum, item) => sum + item.quantity * laborRate, 0);
  const productsByCategory = products.reduce((groups, product) => {
    const category = product.category?.trim() || 'Sans catégorie';
    const categoryProducts = groups.get(category) || [];
    categoryProducts.push(product);
    groups.set(category, categoryProducts);
    return groups;
  }, new Map<string, ProductItem[]>());
  const sortedProductGroups = Array.from(productsByCategory.entries()).sort(([left], [right]) => left.localeCompare(right, 'fr'));

  const addNewProduct = async () => {
    if (!selectedUserId) return;
    const productName = newProductCategory === 'Print DTF' ? invoiceNumber.trim() : newProductName.trim();
    if (!productName) {
      enqueueSnackbar(newProductCategory === 'Print DTF' ? 'Renseignez le code de facture pour nommer le produit DTF' : 'Nom du produit requis', { variant: 'warning' });
      return;
    }
    if (!newProductCategory) {
      enqueueSnackbar('Choisissez une catégorie', { variant: 'warning' });
      return;
    }
    if (newProductCategory === 'Print DTF' && (newProductVariants.length === 0 || newProductVariants.some((variant) => !variant.size.trim() || !Number.isFinite(Number(variant.size)) || Number(variant.size) <= 0))) {
      enqueueSnackbar('Ajoutez au moins une variante DTF avec une longueur positive en mètres', { variant: 'warning' });
      return;
    }
    setSavingNewProduct(true);
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: selectedUserId,
          name: productName,
          category: newProductCategory.trim(),
          unit: 'pièce',
          departmentId: activeDepartmentId,
          variants: newProductVariants.length > 0
            ? newProductVariants.map((v) => ({
                size: newProductCategory === 'Print DTF' ? `60 cm × ${Number(v.size)} m` : v.size.trim(),
                color: newProductCategory === 'Print DTF' ? '' : v.color.trim(),
                price: 0,
                purchasePrice: 0,
                stock: 0,
              }))
            : [{ size: '', color: '', price: 0, purchasePrice: 0, stock: 0 }],
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Erreur');
      }
      const created = await res.json();
      setNewProductName('');
      setNewProductCategory('');
      setNewProductVariants([]);
      setNewProductOpen(false);
      await fetchData();
      // Pré-sélectionner le produit créé dans la dernière ligne d'article
      setItems((prev) => {
        const next = [...prev];
        const last = next[next.length - 1];
        if (last && !last.productId && created.id) {
          next[next.length - 1] = { ...last, productId: created.id, category: created.category || '', variantId: created.variants?.[0]?.id || '', unitPrice: last.unitPrice };
        }
        return next;
      });
      enqueueSnackbar('Produit créé', { variant: 'success' });
    } catch {
      enqueueSnackbar('Erreur lors de la création du produit', { variant: 'error' });
    } finally {
      setSavingNewProduct(false);
    }
  };

  const submitInvoice = async () => {
    if (!selectedUserId) return;
    if (laborUnitPrice !== '' && (!Number.isFinite(Number(laborUnitPrice)) || Number(laborUnitPrice) < 0)) {
      enqueueSnackbar('Le prix de main-d’œuvre doit être positif ou nul', { variant: 'warning' });
      return;
    }
    const validItems = items.filter((item) => item.variantId && item.quantity > 0);
    if (validItems.length === 0) {
      enqueueSnackbar('Au moins un article avec produit et quantité est requis', { variant: 'warning' });
      return;
    }
    if (validItems.some((item) => isPrintDtf(item.category) && !getItemLengthMeters(item))) {
      enqueueSnackbar('La longueur de la variante DTF est introuvable. Corrigez la variante avant de continuer.', { variant: 'warning' });
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        userId: selectedUserId,
        username: user?.username || '',
        invoiceDate,
        supplier,
        invoiceNumber,
        reference,
        departmentId,
        laborUnitPrice: laborRate,
        items: validItems.map((item) => ({
          variantId: item.variantId,
          quantity: item.quantity,
          unitCost: item.unitPrice * (getItemLengthMeters(item) || 1),
          ...(getItemLengthMeters(item) ? { pricePerMeter: item.unitPrice, lengthMeters: getItemLengthMeters(item) } : {}),
          description: item.description,
        })),
      };
      const res = editingInvoiceId
        ? await fetch('/api/purchase-invoices', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...payload, id: editingInvoiceId }),
          })
        : await fetch('/api/purchase-invoices', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Erreur');
      }
      setItems([emptyItem()]);
      setSupplier('');
      setInvoiceNumber('');
      setReference('');
      setLaborUnitPrice('');
      setInvoiceDate(nowLocal());
      setEditingInvoiceId(null);
      await fetchData();
      enqueueSnackbar(
        editingInvoiceId
          ? 'Facture modifiée : stock ajusté'
          : `Facture enregistrée : ${validItems.length} article(s) entré(s) en stock`,
        { variant: 'success' }
      );
    } catch {
      enqueueSnackbar('Erreur lors de l\'enregistrement de la facture', { variant: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const startEditInvoice = (inv: InvoiceApi) => {
    setEditingInvoiceId(inv.id);
    setInvoiceDate(inv.invoiceDate ? inv.invoiceDate.slice(0, 16) : nowLocal());
    setSupplier(inv.supplier || '');
    setInvoiceNumber(inv.invoiceNumber || '');
    setReference(inv.reference || '');
    setLaborUnitPrice(inv.laborUnitPrice ? String(inv.laborUnitPrice) : '');
    setItems(
      inv.items.length > 0
        ? inv.items.map((it) => {
            const category = it.category || products.find((product) => product.id === it.productId)?.category || '';
            const length = isPrintDtf(category) ? getDtfLengthMeters(it.variantSize) : null;
            return {
              productId: it.productId || '',
              variantId: it.variantId || '',
              category,
              lengthMeters: it.lengthMeters != null ? Number(it.lengthMeters) : length,
              description: it.description || '',
              quantity: it.quantity || 0,
              unitPrice: it.pricePerMeter != null ? Number(it.pricePerMeter) : (it.unitCost || 0) / (length || 1),
            };
          })
        : [emptyItem()]
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
    enqueueSnackbar('Modification de la facture — ajustez puis enregistrez', { variant: 'info' });
  };

  const cancelEditInvoice = () => {
    setEditingInvoiceId(null);
    setItems([emptyItem()]);
    setSupplier('');
    setInvoiceNumber('');
    setReference('');
    setLaborUnitPrice('');
    setInvoiceDate(nowLocal());
  };

  const removeInvoice = async (id: string) => {
    if (!selectedUserId) return;
    try {
      const res = await fetch(`/api/purchase-invoices?id=${id}&userId=${selectedUserId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error();
      fetchData();
      enqueueSnackbar('Facture supprimée', { variant: 'success' });
    } catch {
      enqueueSnackbar('Erreur lors de la suppression', { variant: 'error' });
    }
  };

  const invoiceTotal = (inv: InvoiceApi) =>
    inv.items.reduce((sum, it) => sum + (it.totalCost || 0), 0);
  const detailTotal = detailInvoice ? getInvoiceTotal(detailInvoice) : 0;
  const detailPaid = Number(detailInvoice?.paidAmount || 0);
  const detailRemaining = Math.max(0, detailTotal - detailPaid);
  const detailLaborItems = detailInvoice?.items.filter((item) => isClothing(item.category)) || [];
  const detailLaborTotal = detailLaborItems.reduce(
    (sum, item) => sum + Number(item.quantity || 0) * Number(detailInvoice?.laborUnitPrice || 0),
    0,
  );

  const exportInvoicePdf = () => {
    if (!detailInvoice) return;
    try {
      const pdfText = (value: string) => value.replace(/[\u00a0\u202f]/g, ' ').replace(/œ/g, 'oe').replace(/Œ/g, 'Oe').replace(/[—–]/g, '-').replace(/’/g, "'");
      const money = (value: number) => pdfText(formatMoney(value));
      const status = getPaymentStatus(detailInvoice);
      const doc = new jsPDF();
      doc.setTextColor(81, 68, 154);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.text(pdfText(company.name || 'Entreprise'), 14, 17);
      doc.text('FACTURE', 196, 17, { align: 'right' });
      doc.setTextColor(60, 60, 60);
      autoTable(doc, {
        startY: 24,
        body: [
          ['Facture', detailInvoice.invoiceNumber || 'Sans numéro', 'Date', formatDateTime(detailInvoice.invoiceDate)],
          ['Fournisseur', detailInvoice.supplier || 'Non renseigné', 'Référence', detailInvoice.reference || '-'],
          ['Statut', status === 'paid' ? 'Payée' : status === 'partial' ? 'Partiellement payée' : 'Non payée', '', ''],
        ].map(row => row.map(pdfText)),
        theme: 'plain',
        styles: { fontSize: 9, cellPadding: 2 },
      });
      const metadataEnd = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
      autoTable(doc, {
        startY: metadataEnd + 6,
        head: [['Article et description', 'Variante', 'Qté', 'Prix unitaire', 'Total']],
        body: detailInvoice.items.map(item => {
          const lines = [item.productName];
          if (item.description) lines.push(item.description);
          if (isPrintDtf(item.category)) lines.push(formatDtfUsage(item));
          if (isClothing(item.category) && Number(detailInvoice.laborUnitPrice || 0) > 0) {
            lines.push(`Main-d'oeuvre : ${item.quantity} pcs x ${money(Number(detailInvoice.laborUnitPrice))} = ${money(Number(item.quantity || 0) * Number(detailInvoice.laborUnitPrice))}`);
          }
          return [lines.join('\n'), item.variantSize || '-', String(item.quantity), item.pricePerMeter != null ? `${money(Number(item.pricePerMeter))}/m` : money(Number(item.unitCost || 0)), money(Number(item.totalCost || 0))].map(pdfText);
        }),
        theme: 'grid',
        headStyles: { fillColor: [81, 68, 154] },
        styles: { fontSize: 8, cellPadding: 3 },
        columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
      });
      const itemsEnd = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
      const summary = [
        ['Sous-total', money(detailTotal)],
        ...(Number(detailInvoice.laborUnitPrice || 0) > 0 && detailLaborItems.length > 0 ? [["Total main-d'oeuvre (hors facture)", money(detailLaborTotal)]] : []),
        ['Déjà payé', money(detailPaid)],
        ['Reste à payer', money(detailRemaining)],
        ['TOTAL FACTURE', money(detailTotal)],
      ];
      autoTable(doc, {
        startY: itemsEnd + 6,
        margin: { left: 100, right: 14 },
        body: summary.map(row => row.map(pdfText)),
        theme: 'plain',
        styles: { fontSize: 9, cellPadding: 2 },
        columnStyles: { 1: { halign: 'right' } },
        didParseCell: data => {
          if (data.row.index === summary.length - 1) {
            data.cell.styles.fillColor = [81, 68, 154];
            data.cell.styles.textColor = 255;
            data.cell.styles.fontStyle = 'bold';
          }
        },
      });
      if (detailInvoice.notes) {
        const summaryEnd = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
        autoTable(doc, { startY: summaryEnd + 5, head: [['Note']], body: [[pdfText(detailInvoice.notes)]], theme: 'plain', styles: { fontSize: 9 } });
      }
      const safeName = (detailInvoice.invoiceNumber || 'sans_code').replace(/[\\/:*?"<>|]/g, '-').trim() || 'sans_code';
      doc.save(`Facture_${safeName}.pdf`);
    } catch (error) {
      console.error('Erreur export PDF :', error);
      enqueueSnackbar('Impossible de générer le PDF de la facture', { variant: 'error' });
    }
  };

  const openPaymentDialog = (inv: InvoiceApi) => {
    setPaymentInvoice(inv);
    setPaymentDialogOpen(true);
  };

  const openRenameDialog = (inv: InvoiceApi) => {
    setRenameInvoice(inv);
    setRenameValue(inv.invoiceNumber || '');
    setRenameDialogOpen(true);
  };

  const saveRename = async () => {
    if (!selectedUserId || !renameInvoice) return;
    setRenameSaving(true);
    try {
      const res = await fetch('/api/purchase-invoices', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: renameInvoice.id, userId: selectedUserId, invoiceNumber: renameValue.trim() }),
      });
      if (!res.ok) throw new Error();
      setRenameDialogOpen(false);
      setRenameInvoice(null);
      fetchData();
      enqueueSnackbar('Code de facture renommé', { variant: 'success' });
    } catch {
      enqueueSnackbar('Erreur lors du renommage', { variant: 'error' });
    } finally {
      setRenameSaving(false);
    }
  };

  return (
    <Box sx={{ display: 'flex', height: '100vh', bgcolor: 'background.default', overflow: 'hidden' }}>
      <Sidebar />
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <Header title="Bon de commande" subtitle="Factures d'achat — les vêtements entrent en stock pour la vente ; le Print DTF reste un consommable de production" />
        <Box sx={{ flex: 1, overflow: 'auto' }}>
          {loading && <LinearProgress />}
          <Box sx={{ p: 3 }}>
            <Grid container spacing={3}>
              {/* Formulaire facture */}
              <Grid size={12}>
                <Card>
                  <CardContent>
                    <Typography variant="h6" sx={{ mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
                      <ReceiptLong /> Facture d&apos;achat (bon de commande)
                    </Typography>
                    <Grid container spacing={2}>
                      <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                        <TextField
                          fullWidth
                          size="small"
                          label="Date"
                          type="datetime-local"
                          value={invoiceDate}
                          onChange={(e) => setInvoiceDate(e.target.value)}
                          slotProps={{ inputLabel: { shrink: true } }}
                        />
                      </Grid>
                      <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                        <TextField
                          fullWidth
                          size="small"
                          label="Fournisseur"
                          value={supplier}
                          onChange={(e) => setSupplier(e.target.value)}
                          placeholder="Nom du fournisseur"
                        />
                      </Grid>
                      <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                        <TextField
                          fullWidth
                          size="small"
                          label="Code de facture (bon de commande)"
                          value={invoiceNumber}
                          onChange={(e) => setInvoiceNumber(e.target.value)}
                          placeholder="Ex : BC-2026-001"
                        />
                      </Grid>
                      <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                        <TextField
                          fullWidth
                          size="small"
                          label="Référence du bon de commande"
                          value={reference}
                          onChange={(e) => setReference(e.target.value)}
                        />
                      </Grid>
                      <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                        <TextField
                          fullWidth
                          size="small"
                          label="Entreprise"
                          value={company.name || ''}
                          InputProps={{ readOnly: true }}
                        />
                      </Grid>
                      <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                        <TextField
                          fullWidth
                          size="small"
                          type="number"
                          label="Main-d’œuvre par vêtement (MGA)"
                          value={laborUnitPrice}
                          onChange={(e) => setLaborUnitPrice(e.target.value)}
                          slotProps={{ htmlInput: { min: 0, step: 'any' } }}
                          helperText="Les articles Print DTF sont exclus."
                        />
                      </Grid>
                    </Grid>

                    {/* Articles */}
                    <Typography variant="subtitle1" fontWeight={700} sx={{ mt: 3, mb: 1 }}>
                      Articles
                    </Typography>
                    {items.map((item, index) => {
                      const product = products.find((p) => p.id === item.productId);
                      const lengthMeters = getItemLengthMeters(item);
                      return (
                        <Box key={index} sx={{ mb: 2, p: 2, bgcolor: 'action.hover', borderRadius: 3 }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                            <Typography variant="caption" color="text.secondary">
                              Article {index + 1}
                            </Typography>
                            {items.length > 1 && (
                              <IconButton size="small" color="error" onClick={() => setItems((prev) => prev.filter((_, idx) => idx !== index))}>
                                <Delete fontSize="small" />
                              </IconButton>
                            )}
                          </Box>
                          <Grid container spacing={2}>
                            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                              <TextField
                                fullWidth
                                size="small"
                                select
                                label="Produit"
                                value={item.productId}
                                onChange={(e) => selectProduct(index, e.target.value)}
                              >
                                <MenuItem value="">— Choisir un produit —</MenuItem>
                                {sortedProductGroups.flatMap(([category, categoryProducts]) => [
                                  <ListSubheader key={`category-${category}`} sx={{ fontWeight: 700, color: 'primary.main', bgcolor: 'background.default' }}>
                                    {category}
                                  </ListSubheader>,
                                  ...categoryProducts.map((p) => (
                                    <MenuItem key={p.id} value={p.id} sx={{ pl: 3 }}>{p.name}</MenuItem>
                                  )),
                                ])}
                              </TextField>
                            </Grid>
                            {product && (product.variants.length > 1 || product.variants.some((variant) => variant.size || variant.color)) && (
                              <Grid size={{ xs: 12, sm: 6, md: 2 }}>
                                <TextField
                                  fullWidth
                                  size="small"
                                  select
                                  label="Variante"
                                  value={item.variantId}
                                  onChange={(e) => selectVariant(index, e.target.value)}
                                >
                                  {product.variants.map((v) => (
                                    <MenuItem key={v.id} value={v.id}>
                                      {[v.size, v.color].filter(Boolean).join(' / ') || 'Standard'} (stock : {v.stock})
                                    </MenuItem>
                                  ))}
                                </TextField>
                              </Grid>
                            )}
                            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                              <TextField
                                fullWidth
                                size="small"
                                label="Description"
                                value={item.description}
                                onChange={(e) => updateItem(index, { description: e.target.value })}
                                placeholder="Description du produit"
                              />
                            </Grid>
                            <Grid size={{ xs: 6, sm: 3, md: 1.5 }}>
                              <TextField
                                fullWidth
                                size="small"
                                label="Quantité"
                                type="number"
                                value={item.quantity}
                                onChange={(e) => updateItem(index, { quantity: parseInt(e.target.value) || 0 })}
                              />
                            </Grid>
                            <Grid size={{ xs: 6, sm: 3, md: 1.5 }}>
                              <TextField
                                fullWidth
                                size="small"
                                label={isPrintDtf(item.category) ? 'Prix par mètre' : 'Prix unitaire'}
                                type="number"
                                value={item.unitPrice}
                                onChange={(e) => updateItem(index, { unitPrice: parseFloat(e.target.value) || 0 })}
                              />
                            </Grid>
                            <Grid size={{ xs: 12, md: 2 }} sx={{ display: 'flex', alignItems: 'center' }}>
                              <Typography variant="body2" color="text.secondary">
                                {isPrintDtf(item.category) && item.variantId && !lengthMeters ? 'Longueur DTF non reconnue' : <>Montant HT : <strong>{formatMoney((item.quantity || 0) * (item.unitPrice || 0) * (lengthMeters || 1))}</strong></>}
                                {lengthMeters && ` (${item.quantity} × ${lengthMeters} m × ${formatMoney(item.unitPrice)}/m)`}
                              </Typography>
                            </Grid>
                          </Grid>
                        </Box>
                      );
                    })}

                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 1 }}>
                      <Button
                        variant="outlined"
                        size="small"
                        startIcon={<Add />}
                        onClick={() => setItems((prev) => [...prev, emptyItem()])}
                      >
                        Ajouter un autre article
                      </Button>
                      <Button
                        variant="outlined"
                        size="small"
                        startIcon={<Add />}
                        onClick={() => setNewProductOpen(true)}
                      >
                        Autre produit
                      </Button>
                    </Box>

                    {laborItems.length > 0 && laborRate > 0 && (
                      <Box sx={{ mt: 2 }}>
                        <Typography variant="subtitle2">Main-d’œuvre des vêtements</Typography>
                        {laborItems.map((item, index) => {
                          const product = products.find((entry) => entry.id === item.productId);
                          const variant = product?.variants.find((entry) => entry.id === item.variantId);
                          return (
                            <Typography key={`${item.variantId}-${index}`} variant="body2">
                              {item.quantity} ({product?.name || 'Vêtement'}{variant?.size ? ` — ${variant.size}` : ''}) × {formatMoney(laborRate)} = {formatMoney(item.quantity * laborRate)}
                            </Typography>
                          );
                        })}
                        <Typography variant="body2" fontWeight={700}>Total main-d’œuvre : {formatMoney(laborTotal)}</Typography>
                      </Box>
                    )}
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                      La main-d’œuvre est affichée séparément et ne modifie pas le total ni le paiement de la facture d’achat.
                    </Typography>

                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mt: 3, flexWrap: 'wrap', gap: 2 }}>
                      <Typography variant="h6">
                        Total : {formatMoney(totalHT)}
                      </Typography>
                      <Box sx={{ display: 'flex', gap: 1 }}>
                        {editingInvoiceId && (
                          <Button variant="outlined" color="inherit" onClick={cancelEditInvoice} disabled={submitting}>
                            Annuler la modification
                          </Button>
                        )}
                        <Button
                          variant="contained"
                          size="large"
                          startIcon={<Add />}
                          onClick={submitInvoice}
                          disabled={submitting}
                        >
                          {editingInvoiceId ? 'Enregistrer les modifications' : 'Ajouter la facture'}
                        </Button>
                      </Box>
                    </Box>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                      À l&apos;enregistrement, chaque article entre en stock à la date d&apos;insertion et sera prêt à vendre dans la page Vente.
                    </Typography>
                  </CardContent>
                </Card>
              </Grid>

              {/* Factures enregistrées */}
              <Grid size={12}>
                <Card>
                  <CardContent>
                    <Typography variant="h6" sx={{ mb: 2 }}>Factures enregistrées</Typography>
                    <TableContainer>
                    <Table size="small" sx={{ minWidth: 780 }}>
                      <TableHead>
                        <TableRow>
                          <TableCell>Date</TableCell>
                          <TableCell>Code de facture</TableCell>
                          <TableCell>Fournisseur</TableCell>
                          <TableCell>Référence</TableCell>
                          <TableCell align="right">Articles</TableCell>
                          <TableCell align="right">Total HT</TableCell>
                          <TableCell>Statut</TableCell>
                          <TableCell align="right">Actions</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {invoices.map((inv) => (
                          <FragmentForInvoices
                            key={inv.id}
                            inv={inv}
                            expanded={expandedId === inv.id}
                            onToggle={() => setExpandedId(expandedId === inv.id ? null : inv.id)}
                            onRemove={() => removeInvoice(inv.id)}
                            onEdit={() => startEditInvoice(inv)}
                            onRename={() => openRenameDialog(inv)}
                            onOpenPayment={() => openPaymentDialog(inv)}
                            onOpenDetail={() => setDetailInvoice(inv)}
                            invoiceTotal={invoiceTotal(inv)}
                          />
                        ))}
                        {invoices.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={8} align="center">
                              <Typography color="text.secondary">Aucune facture enregistrée</Typography>
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                    </TableContainer>
                  </CardContent>
                </Card>
              </Grid>
            </Grid>
          </Box>
        </Box>
      </Box>

      <Dialog open={Boolean(detailInvoice)} onClose={() => setDetailInvoice(null)} maxWidth="md" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        {detailInvoice && (
          <>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: { xs: 2, sm: 4 }, py: 2, bgcolor: '#f1effa', borderBottom: '1px solid #dfd9f2' }}>
              <Box>
                <Typography variant="overline" sx={{ color: '#51449a', fontWeight: 800, letterSpacing: 2 }}>Détail de facture</Typography>
                <Typography variant="h5" fontWeight={800} sx={{ color: '#29234d' }}>{detailInvoice.invoiceNumber || 'Sans numéro'}</Typography>
              </Box>
              <IconButton aria-label="Fermer le détail de facture" onClick={() => setDetailInvoice(null)}>
                <Close />
              </IconButton>
            </Box>
            <DialogContent sx={{ p: { xs: 1.5, sm: 4 }, bgcolor: '#f7f6fb' }}>
              <Box sx={{ maxWidth: 880, mx: 'auto', p: { xs: 2, sm: 4 }, bgcolor: '#fff', borderRadius: 2, boxShadow: '0 12px 36px rgba(50, 38, 100, 0.12)' }}>
                <Grid container spacing={3} sx={{ mb: 3 }}>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <Typography variant="h6" fontWeight={800} sx={{ color: '#51449a' }}>{company.name || 'Entreprise'}</Typography>
                    <Typography variant="body2" color="text.secondary">{company.subtitle || 'Facture d’achat'}</Typography>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }} sx={{ textAlign: { sm: 'right' } }}>
                    <Typography variant="h4" fontWeight={900} sx={{ color: '#51449a', letterSpacing: 1 }}>FACTURE</Typography>
                    <Typography variant="body2" color="text.secondary">Date : {formatDateTime(detailInvoice.invoiceDate)}</Typography>
                    <Typography variant="body2" color="text.secondary">Référence : {detailInvoice.reference || '—'}</Typography>
                  </Grid>
                </Grid>
                <Divider sx={{ mb: 2, borderColor: '#e4e0f1' }} />
                <Grid container spacing={2} sx={{ mb: 3 }}>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <Typography variant="overline" color="text.secondary">FOURNISSEUR</Typography>
                    <Typography fontWeight={700}>{detailInvoice.supplier || 'Non renseigné'}</Typography>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }} sx={{ textAlign: { sm: 'right' } }}>
                    <Typography variant="overline" color="text.secondary">STATUT</Typography>
                    <Box><Chip size="small" color={getPaymentStatus(detailInvoice) === 'paid' ? 'success' : getPaymentStatus(detailInvoice) === 'partial' ? 'info' : 'warning'} label={getPaymentStatus(detailInvoice) === 'paid' ? 'Payée' : getPaymentStatus(detailInvoice) === 'partial' ? 'Partiellement payée' : 'Non payée'} /></Box>
                  </Grid>
                </Grid>
                <TableContainer sx={{ border: '1px solid #e8e5f0', borderRadius: 1.5 }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow sx={{ bgcolor: '#51449a' }}>
                        <TableCell sx={{ color: '#fff', backgroundColor: '#51449a !important', fontWeight: 700 }}>Article et description</TableCell>
                        <TableCell sx={{ color: '#fff', backgroundColor: '#51449a !important', fontWeight: 700 }}>Variante</TableCell>
                        <TableCell align="right" sx={{ color: '#fff', backgroundColor: '#51449a !important', fontWeight: 700 }}>Qté</TableCell>
                        <TableCell align="right" sx={{ color: '#fff', backgroundColor: '#51449a !important', fontWeight: 700 }}>Prix unitaire</TableCell>
                        <TableCell align="right" sx={{ color: '#fff', backgroundColor: '#51449a !important', fontWeight: 700 }}>Total</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {detailInvoice.items.map((item) => (
                        <TableRow key={item.id} sx={{ '&:last-child td': { borderBottom: 0 } }}>
                          <TableCell>
                            <Typography variant="body2" fontWeight={700}>{item.productName}</Typography>
                            {item.description && <Typography variant="caption" color="text.secondary">{item.description}</Typography>}
                            {isPrintDtf(item.category) && (
                              <Typography variant="caption" display="block" color="text.secondary">{formatDtfUsage(item)}</Typography>
                            )}
                            {isClothing(item.category) && Number(detailInvoice.laborUnitPrice || 0) > 0 && (
                              <Typography variant="caption" display="block" color="text.secondary">
                                Main-d’œuvre : {item.quantity} pcs × {formatMoney(Number(detailInvoice.laborUnitPrice))} = {formatMoney(Number(item.quantity || 0) * Number(detailInvoice.laborUnitPrice))}
                              </Typography>
                            )}
                          </TableCell>
                          <TableCell>{item.variantSize || '—'}</TableCell>
                          <TableCell align="right">{item.quantity}</TableCell>
                          <TableCell align="right">{item.pricePerMeter != null ? `${formatMoney(Number(item.pricePerMeter))}/m` : formatMoney(Number(item.unitCost || 0))}</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700 }}>{formatMoney(Number(item.totalCost || 0))}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
                <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 3 }}>
                  <Box sx={{ width: { xs: '100%', sm: 360 } }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75 }}>
                      <Typography color="text.secondary">Sous-total</Typography>
                      <Typography fontWeight={700}>{formatMoney(detailTotal)}</Typography>
                    </Box>
                    {Number(detailInvoice.laborUnitPrice || 0) > 0 && detailLaborItems.length > 0 && (
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75 }}>
                        <Typography color="text.secondary">Total main-d’œuvre (hors facture)</Typography>
                        <Typography fontWeight={700}>{formatMoney(detailLaborTotal)}</Typography>
                      </Box>
                    )}
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75 }}>
                      <Typography color="text.secondary">Déjà payé</Typography>
                      <Typography fontWeight={700}>{formatMoney(detailPaid)}</Typography>
                    </Box>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75, mb: 1.5 }}>
                      <Typography color="text.secondary">Reste à payer</Typography>
                      <Typography fontWeight={700}>{formatMoney(detailRemaining)}</Typography>
                    </Box>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, p: 1.5, bgcolor: '#51449a', color: '#fff', borderRadius: 1.5 }}>
                      <Typography fontWeight={800}>TOTAL FACTURE</Typography>
                      <Typography variant="h6" fontWeight={900}>{formatMoney(detailTotal)}</Typography>
                    </Box>
                  </Box>
                </Box>
                {detailInvoice.notes && (
                  <Box sx={{ mt: 3, p: 2, bgcolor: '#f7f6fb', borderRadius: 1.5 }}>
                    <Typography variant="subtitle2" fontWeight={700}>Note</Typography>
                    <Typography variant="body2" color="text.secondary">{detailInvoice.notes}</Typography>
                  </Box>
                )}
              </Box>
            </DialogContent>
            <DialogActions sx={{ px: { xs: 2, sm: 4 }, py: 2 }}>
              <Button onClick={exportInvoicePdf} startIcon={<Download />} variant="outlined" sx={{ color: '#51449a', borderColor: '#51449a' }}>Exporter en PDF</Button>
              <Button onClick={() => setDetailInvoice(null)} variant="contained" sx={{ bgcolor: '#51449a', '&:hover': { bgcolor: '#41377e' } }}>Fermer</Button>
            </DialogActions>
          </>
        )}
      </Dialog>

      {/* Boîte de dialogue : nouveau produit */}
      <Dialog open={newProductOpen} onClose={() => !savingNewProduct && setNewProductOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Ajouter un nouveau produit</DialogTitle>
        <DialogContent>
          <Grid container spacing={2} sx={{ mt: 0.5 }}>
            <Grid size={12}>
              <TextField
                fullWidth
                size="small"
                label={newProductCategory === 'Print DTF' ? 'Nom du produit (code de facture)' : 'Nom du produit *'}
                value={newProductCategory === 'Print DTF' ? invoiceNumber.trim() : newProductName}
                onChange={(e) => setNewProductName(e.target.value)}
                slotProps={newProductCategory === 'Print DTF' ? { input: { readOnly: true } } : undefined}
                helperText={newProductCategory === 'Print DTF' ? 'Le nom reprend automatiquement le code de facture.' : undefined}
                autoFocus
              />
            </Grid>
            <Grid size={12}>
              <TextField
                fullWidth
                size="small"
                select
                label="Catégorie *"
                value={newProductCategory}
                onChange={(e) => {
                  setNewProductCategory(e.target.value);
                  setNewProductVariants([]);
                }}
              >
                <MenuItem value="">— Choisir une catégorie —</MenuItem>
                <MenuItem value="Vêtement">Vêtement</MenuItem>
                <MenuItem value="Print DTF">Print DTF</MenuItem>
              </TextField>
            </Grid>
            {newProductCategory && <Grid size={12}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                <Typography variant="subtitle2">{newProductCategory === 'Print DTF' ? 'Variantes (longueur linéaire)' : 'Variantes (taille / couleur)'}</Typography>
                <Button
                  size="small"
                  startIcon={<Add />}
                  onClick={() => setNewProductVariants((prev) => [...prev, { size: '', color: '' }])}
                >
                  Ajouter une variante
                </Button>
              </Box>
              {newProductVariants.length === 0 && (
                <Typography variant="caption" color="text.secondary">
                  {newProductCategory === 'Print DTF' ? 'Largeur fixe : 60 cm. Ajoutez une longueur en mètres pour chaque variante.' : 'Aucune variante — une variante standard sera créée.'}
                </Typography>
              )}
              {newProductVariants.map((variant, index) => (
                <Box key={index} sx={{ display: 'flex', gap: 1, alignItems: 'center', mb: 1 }}>
                  {newProductCategory === 'Print DTF' && <TextField size="small" label="Largeur (cm)" value="60" slotProps={{ input: { readOnly: true } }} />}
                  <TextField
                    fullWidth
                    size="small"
                    label={newProductCategory === 'Print DTF' ? 'Longueur (m) *' : 'Taille'}
                    type={newProductCategory === 'Print DTF' ? 'number' : 'text'}
                    slotProps={newProductCategory === 'Print DTF' ? { htmlInput: { min: 0, step: 'any' } } : undefined}
                    value={variant.size}
                    onChange={(e) =>
                      setNewProductVariants((prev) =>
                        prev.map((v, idx) => (idx === index ? { ...v, size: e.target.value } : v))
                      )
                    }
                  />
                  {newProductCategory === 'Vêtement' && <TextField
                    fullWidth
                    size="small"
                    label="Couleur"
                    value={variant.color}
                    onChange={(e) =>
                      setNewProductVariants((prev) =>
                        prev.map((v, idx) => (idx === index ? { ...v, color: e.target.value } : v))
                      )
                    }
                  />}
                  <IconButton
                    size="small"
                    color="error"
                    onClick={() => setNewProductVariants((prev) => prev.filter((_, idx) => idx !== index))}
                  >
                    <Delete fontSize="small" />
                  </IconButton>
                </Box>
              ))}
            </Grid>}
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNewProductOpen(false)} disabled={savingNewProduct}>
            Annuler
          </Button>
          <Button onClick={addNewProduct} variant="contained" disabled={savingNewProduct} startIcon={<Add />}>
            Créer le produit
          </Button>
        </DialogActions>
      </Dialog>

      {/* Boîte de dialogue : paiement de facture (partiel ou total) */}
      <Dialog open={paymentDialogOpen} onClose={() => setPaymentDialogOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Paiement de la facture</DialogTitle>
        <DialogContent>
          {paymentInvoice && (
            <>
              <Typography variant="body2" sx={{ mt: 1 }}>
                <strong>{paymentInvoice.invoiceNumber || 'Sans code'}</strong>
                {paymentInvoice.supplier ? ` — ${paymentInvoice.supplier}` : ''}
              </Typography>
              <Grid container spacing={1.5} sx={{ mt: 1 }}>
                <Grid size={4}>
                  <Typography variant="caption" color="text.secondary">Total facture</Typography>
                  <Typography fontWeight={700}>{formatMoney(getInvoiceTotal(paymentInvoice))}</Typography>
                </Grid>
                <Grid size={4}>
                  <Typography variant="caption" color="text.secondary">Déjà payé</Typography>
                  <Typography fontWeight={700} color="success.main">
                    {formatMoney(Number(paymentInvoice.paidAmount || 0))}
                  </Typography>
                </Grid>
                <Grid size={4}>
                  <Typography variant="caption" color="text.secondary">Reste à payer</Typography>
                  <Typography fontWeight={700} color="error.main">
                    {formatMoney(getInvoiceTotal(paymentInvoice) - Number(paymentInvoice.paidAmount || 0))}
                  </Typography>
                </Grid>
              </Grid>
              <Typography variant="body2" sx={{ mt: 2 }}>
                Les paiements sont limités aux articles vendus. Ouvrez « Produits par facture » dans la page Stock pour identifier les ventes et enregistrer leur paiement.
              </Typography>
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPaymentDialogOpen(false)}>Fermer</Button>
          <Button href="/stock" variant="contained">Ouvrir le stock</Button>
        </DialogActions>
      </Dialog>

      {/* Boîte de dialogue : renommage du code de facture */}
      <Dialog open={renameDialogOpen} onClose={() => !renameSaving && setRenameDialogOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Renommer le code de facture</DialogTitle>
        <DialogContent>
          {renameInvoice && (
            <Typography variant="body2" sx={{ mt: 1, mb: 2 }}>
              Facture du {formatDateTime(renameInvoice.invoiceDate)}
              {renameInvoice.supplier ? ` — ${renameInvoice.supplier}` : ''}
            </Typography>
          )}
          <TextField
            fullWidth
            size="small"
            label="Code de facture (bon de commande)"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            placeholder="Ex : BC-2026-001"
            autoFocus
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRenameDialogOpen(false)} disabled={renameSaving}>Annuler</Button>
          <Button onClick={saveRename} variant="contained" disabled={renameSaving}>
            Enregistrer
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

function FragmentForInvoices({
  inv,
  expanded,
  onToggle,
  onRemove,
  onEdit,
  onRename,
  onOpenPayment,
  onOpenDetail,
  invoiceTotal,
}: {
  inv: InvoiceApi;
  expanded: boolean;
  onToggle: () => void;
  onRemove: () => void;
  onEdit: () => void;
  onRename: () => void;
  onOpenPayment: () => void;
  onOpenDetail: () => void;
  invoiceTotal: number;
}) {
  const status = getPaymentStatus(inv);
  const remaining = invoiceTotal - Number(inv.paidAmount || 0);
  const laborRate = Number(inv.laborUnitPrice || 0);
  const laborItems = inv.items.filter((item) => isClothing(item.category));
  const laborTotal = laborItems.reduce((sum, item) => sum + Number(item.quantity || 0) * laborRate, 0);
  return (
    <Fragment>
      <TableRow hover>
        <TableCell>{formatDateTime(inv.invoiceDate)}</TableCell>
        <TableCell>
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.25 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Typography variant="body2" component="span">{inv.invoiceNumber || '-'}</Typography>
              <IconButton size="small" title="Renommer le code de facture" onClick={onRename}>
                <Edit sx={{ fontSize: 16 }} />
              </IconButton>
            </Box>
            <Button aria-label="Voir le détail de la facture" size="small" startIcon={<Visibility fontSize="small" />} onClick={onOpenDetail} sx={{ px: 0.5, whiteSpace: 'nowrap' }}>
              Voir le détail
            </Button>
          </Box>
        </TableCell>
        <TableCell>{inv.supplier || '-'}</TableCell>
        <TableCell>{inv.reference || '-'}</TableCell>
        <TableCell align="right">{inv.items.length}</TableCell>
        <TableCell align="right">
          {formatMoney(invoiceTotal)}
          {laborRate > 0 && <Typography variant="caption" display="block" color="text.secondary">Main-d’œuvre séparée : {formatMoney(laborTotal)}</Typography>}
        </TableCell>
        <TableCell>
          <Chip
            size="small"
            clickable
            color={status === 'paid' ? 'success' : status === 'partial' ? 'info' : 'warning'}
            label={status === 'paid' ? 'Payé' : status === 'partial' ? 'Payer en cours' : 'Non payé'}
            onClick={onOpenPayment}
            title="Cliquer pour payer"
          />
          {remaining > 0 && (
            <Typography variant="caption" display="block" color="text.secondary">
              Reste : {formatMoney(remaining)}
            </Typography>
          )}
        </TableCell>
        <TableCell align="right">
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 0.5 }}>
            <IconButton size="small" color="primary" title="Modifier" onClick={onEdit}>
              <Edit fontSize="small" />
            </IconButton>
            <IconButton size="small" onClick={onToggle} title={expanded ? 'Masquer les articles' : 'Afficher les articles'}>
              {expanded ? <ExpandLess fontSize="small" /> : <ExpandMore fontSize="small" />}
            </IconButton>
            <IconButton size="small" color="error" onClick={onRemove} title="Supprimer la facture">
              <Delete fontSize="small" />
            </IconButton>
          </Box>
        </TableCell>
      </TableRow>
      <TableRow>
        <TableCell colSpan={8} sx={{ py: 0, border: 0 }}>
          <Collapse in={expanded} unmountOnExit>
            <Box sx={{ py: 2 }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Produit</TableCell>
                    <TableCell>Variante</TableCell>
                    <TableCell>Description</TableCell>
                    <TableCell align="right">Quantité</TableCell>
                    <TableCell align="right">Prix unitaire</TableCell>
                    <TableCell align="right">Montant HT</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {inv.items.map((it) => (
                    <TableRow key={it.id}>
                      <TableCell>
                        {it.productName}
                        {isPrintDtf(it.category) && (
                          <Typography variant="caption" display="block" color="text.secondary">{formatDtfUsage(it)}</Typography>
                        )}
                        {isClothing(it.category) && laborRate > 0 && (
                          <Typography variant="caption" display="block" color="text.secondary">
                            Main-d’œuvre : {it.quantity} pcs × {formatMoney(laborRate)} = {formatMoney(Number(it.quantity || 0) * laborRate)}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>{it.variantSize || '-'}</TableCell>
                      <TableCell>{it.description || '-'}</TableCell>
                      <TableCell align="right">{it.quantity}</TableCell>
                      <TableCell align="right">{it.pricePerMeter != null ? `${formatMoney(Number(it.pricePerMeter))}/m` : formatMoney(it.unitCost)}</TableCell>
                      <TableCell align="right">{formatMoney(it.totalCost)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {laborRate > 0 && (
                <Box sx={{ mt: 2 }}>
                  <Typography variant="subtitle2">Main-d’œuvre des vêtements</Typography>
                  {laborItems.length === 0 && <Typography variant="body2" color="text.secondary">Aucun vêtement dans cette facture.</Typography>}
                  {laborItems.map((item) => (
                    <Typography key={item.id} variant="body2">
                      {item.quantity} ({item.productName}{item.variantSize ? ` — ${item.variantSize}` : ''}) × {formatMoney(laborRate)} = {formatMoney(item.quantity * laborRate)}
                    </Typography>
                  ))}
                  <Typography variant="body2" fontWeight={700}>Total main-d’œuvre : {formatMoney(laborTotal)}</Typography>
                  <Typography variant="caption" color="text.secondary">Montant séparé du total et du paiement de la facture d’achat. Les articles Print DTF sont exclus.</Typography>
                </Box>
              )}
            </Box>
          </Collapse>
        </TableCell>
      </TableRow>
    </Fragment>
  );
}
