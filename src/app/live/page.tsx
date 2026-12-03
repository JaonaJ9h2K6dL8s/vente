'use client';

import StatCard from '@/components/common/StatCard';
import StatusChip from '@/components/common/StatusChip';
import Header from '@/components/layout/Header';
import Sidebar from '@/components/layout/Sidebar';
import { useAuthStore } from '@/stores/authStore';
import { useThemeStore, THEME_COLORS, type ReceiptTemplate, type ThemeColor } from '@/stores/themeStore';
import { Client, Order, Product } from '@/types';
import {
  Add,
  AttachMoney,
  CheckCircle,
  Delete,
  LiveTv,
  PlayArrow,
  Receipt,
  ShoppingCart,
  Stop,
  Timer,
  ExpandMore,
  ExpandLess,
  History as HistoryIcon,
  LocalOffer,
  Download,
  PictureAsPdf,
  Edit,
  MoreVert as MoreVertIcon,
} from '@mui/icons-material';
import {
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  Grid,
  IconButton,
  InputLabel,
  LinearProgress,
  ListSubheader,
  Menu,
  MenuItem,
  Select,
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
import { useCallback, useEffect, useState, useRef, useMemo, Fragment } from 'react';
import html2canvas from 'html2canvas';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import jsPDF from 'jspdf';

interface LiveSession {
  id: string;
  title: string;
  isActive: boolean;
  startedAt: string;
  endedAt?: string;
  totalOrders: number;
  totalRevenue: number;
}

interface OrderItemForm {
  productId: string;
  variantId: string;
  quantity: number;
  codes?: string[];
  invoiceId?: string;
  specialOfferId?: string;
}

interface PurchaseInvoiceOption {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  items: Array<{ productId: string; variantId: string; currentStock: number }>;
}

interface SpecialOfferItem {
  productId: string;
  productName: string;
  variantId: string;
  variantSize: string;
  variantColor: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

interface SpecialOfferRow {
  id: string;
  productId: string;
  variantId: string;
  name: string;
  sourceInvoiceId: string;
  subtotalAmount: number;
  discountAmount: number;
  finalAmount: number;
  availableQuantity: number;
  items: SpecialOfferItem[];
}

interface SpecialOfferFormItem {
  variantId: string;
  quantity: number;
}

const DELIVERY_FEE = 4000;

const RECEIPT_TEMPLATE_STYLES: Record<ReceiptTemplate, {
  headerBg: string;
  headerText: string;
  tableHeaderBg: string;
  tableHeaderText: string;
  borderColor: string;
  rowAltBg: string;
  totalColor: string;
}> = {
  'blue-grid': {
    headerBg: '#0B4F9C',
    headerText: '#FFFFFF',
    tableHeaderBg: '#2980B9',
    tableHeaderText: '#FFFFFF',
    borderColor: '#94A3B8',
    rowAltBg: '#F1F5F9',
    totalColor: '#0B4F9C',
  },
  'clean-light': {
    headerBg: '#F8FAFC',
    headerText: '#0F172A',
    tableHeaderBg: '#E2E8F0',
    tableHeaderText: '#1E293B',
    borderColor: '#CBD5E1',
    rowAltBg: '#F8FAFC',
    totalColor: '#4F46E5',
  },
  'emerald-pro': {
    headerBg: '#065F46',
    headerText: '#ECFDF5',
    tableHeaderBg: '#10B981',
    tableHeaderText: '#ECFDF5',
    borderColor: '#6EE7B7',
    rowAltBg: '#ECFDF5',
    totalColor: '#047857',
  },
  'mono-dark': {
    headerBg: '#111827',
    headerText: '#F9FAFB',
    tableHeaderBg: '#1F2937',
    tableHeaderText: '#F9FAFB',
    borderColor: '#4B5563',
    rowAltBg: '#F3F4F6',
    totalColor: '#111827',
  },
  'delivery-sheet': {
    headerBg: '#0B4F9C',
    headerText: '#FFFFFF',
    tableHeaderBg: '#1B9AD7',
    tableHeaderText: '#FFFFFF',
    borderColor: '#94A3B8',
    rowAltBg: '#F8FAFC',
    totalColor: '#0B4F9C',
  },
  'pink-invoice': {
    headerBg: '#D979A8',
    headerText: '#FFFFFF',
    tableHeaderBg: '#D979A8',
    tableHeaderText: '#FFFFFF',
    borderColor: '#E9B6CC',
    rowAltBg: '#FFF0F7',
    totalColor: '#C06091',
  }
} as Record<ReceiptTemplate, any>;

Object.keys(THEME_COLORS).forEach(colorKey => {
  const color = THEME_COLORS[colorKey as ThemeColor];
  RECEIPT_TEMPLATE_STYLES[`color-${colorKey}` as ReceiptTemplate] = {
    headerBg: color.main,
    headerText: '#FFFFFF',
    tableHeaderBg: color.main,
    tableHeaderText: '#FFFFFF',
    borderColor: color.light,
    rowAltBg: `${color.main}10`,
    totalColor: color.dark,
  };
});

export default function LiveSalesPage() {
  const { user, selectedUserId } = useAuthStore();
  const company = useThemeStore((state) => state.company);
  const companyName = company.name || "Joy's K boutique";
  const receiptTemplate: ReceiptTemplate = company.receiptTemplate || 'blue-grid';
  const receiptAccent = company.receiptAccentColor || '#D979A8';
  const receiptStyle = receiptTemplate === 'pink-invoice'
    ? {
        ...RECEIPT_TEMPLATE_STYLES['pink-invoice'],
        headerBg: receiptAccent,
        tableHeaderBg: receiptAccent,
        totalColor: receiptAccent,
      }
    : RECEIPT_TEMPLATE_STYLES[receiptTemplate];
  const { enqueueSnackbar } = useSnackbar();
  
  // Session state
  const [session, setSession] = useState<LiveSession | null>(null);
  const [pastSessions, setPastSessions] = useState<LiveSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [startDialogOpen, setStartDialogOpen] = useState(false);
  const [endDialogOpen, setEndDialogOpen] = useState(false);

  // Data state
  const [clients, setClients] = useState<Client[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [allowedVariantIds, setAllowedVariantIds] = useState<Set<string>>(new Set());
  const [allowedOutQuantities, setAllowedOutQuantities] = useState<Record<string, number>>({});
  const [sessionOrders, setSessionOrders] = useState<Order[]>([]);
  const [offerBundleQtyByProductId, setOfferBundleQtyByProductId] = useState<Record<string, number>>({});

  // Form state
  const [selectedClient, setSelectedClient] = useState<Client | string | null>(null);
  const [orderItems, setOrderItems] = useState<OrderItemForm[]>([{ productId: '', variantId: '', quantity: 1 }]);
  const [purchaseInvoices, setPurchaseInvoices] = useState<PurchaseInvoiceOption[]>([]);
  const [specialOffers, setSpecialOffers] = useState<SpecialOfferRow[]>([]);
  const [offerDialogOpen, setOfferDialogOpen] = useState(false);
  const [offerInvoiceId, setOfferInvoiceId] = useState('');
  const [offerName, setOfferName] = useState('');
  const [offerDiscount, setOfferDiscount] = useState(0);
  const [offerItems, setOfferItems] = useState<SpecialOfferFormItem[]>([{ variantId: '', quantity: 1 }]);
  const [isSavingOffer, setIsSavingOffer] = useState(false);
  const [clientInputValue, setClientInputValue] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [elapsedTime, setElapsedTime] = useState('00:00:00');
  const [filterStartTime, setFilterStartTime] = useState<string>('');
  const [filterEndTime, setFilterEndTime] = useState<string>('');
  const lastSilentRefreshRef = useRef(0);
  const getRealItemQuantity = useCallback((productId: string, quantity: number) => {
    const bundleQty = Number(offerBundleQtyByProductId[productId] || 0);
    return bundleQty > 0 ? quantity * bundleQty : quantity;
  }, [offerBundleQtyByProductId]);

  const filteredSessionOrders = useMemo(() => {
    return sessionOrders.filter(order => {
      if (!filterStartTime && !filterEndTime) return true;
      const orderDate = new Date(order.createdAt);
      const h = orderDate.getHours().toString().padStart(2, '0');
      const m = orderDate.getMinutes().toString().padStart(2, '0');
      const orderTime = `${h}:${m}`;
      
      if (filterStartTime && orderTime < filterStartTime) return false;
      if (filterEndTime && orderTime > filterEndTime) return false;
      return true;
    });
  }, [sessionOrders, filterStartTime, filterEndTime]);

  const filteredTotalRevenue = useMemo(() => {
    return filteredSessionOrders.reduce((sum, order) => sum + order.totalAmount, 0);
  }, [filteredSessionOrders]);

  const totalItemsLive = useMemo(() => {
    return filteredSessionOrders.reduce((sum, order) => {
      const items = order.items || [];
      return sum + items.reduce((acc, item) => acc + getRealItemQuantity(item.productId, item.quantity), 0);
    }, 0);
  }, [filteredSessionOrders, getRealItemQuantity]);
  const clientOptions = useMemo(() => {
    const seen = new Set<string>();
    const uniqueClients: Client[] = [];
    for (const client of clients) {
      const key = `${client.name.trim().toLowerCase()}|${(client.facebookPseudo || '').trim().toLowerCase()}|${(client.phone || '').trim().toLowerCase()}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      uniqueClients.push(client);
    }
    return uniqueClients;
  }, [clients]);

  const fetchAllSessionOrders = useCallback(async (liveSessionId: string) => {
    if (!selectedUserId) return [] as Order[];
    const pageSize = 200;
    let page = 1;
    let total = 0;
    const allOrders: Order[] = [];

    while (true) {
      const res = await fetch(
        `/api/orders?liveSessionId=${liveSessionId}&userId=${selectedUserId}&page=${page}&limit=${pageSize}`
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erreur chargement commandes live');
      }
      const batch = Array.isArray(data.orders) ? (data.orders as Order[]) : [];
      total = Number(data.total || 0);
      allOrders.push(...batch);
      if (batch.length === 0 || allOrders.length >= total) {
        break;
      }
      page += 1;
    }

    return allOrders;
  }, [selectedUserId]);

  // Fetch initial data
  const fetchData = useCallback(async (options?: { silent?: boolean }) => {
    if (!selectedUserId) return;
    const silent = options?.silent ?? false;
    try {
      if (!silent) {
        setLoading(true);
      }
      const [sessionRes, clientsRes, productsRes, pastSessionsRes, specialOffersRes, invoicesRes] = await Promise.all([
        fetch(`/api/live-sales?active=true&userId=${selectedUserId}`),
        fetch(`/api/clients?limit=1000&userId=${selectedUserId}`),
        fetch(`/api/products?limit=1000&userId=${selectedUserId}`),
        fetch(`/api/live-sales?active=false&userId=${selectedUserId}`),
        fetch(`/api/special-offers?mode=offers&userId=${selectedUserId}`),
        fetch(`/api/purchase-invoices?userId=${selectedUserId}`),
      ]);

      const sessionData = await sessionRes.json();
      
      if (sessionRes.ok && Array.isArray(sessionData) && sessionData.length > 0) {
        setSession(sessionData[0]);
        // If active session, fetch its orders
        const allLiveOrders = await fetchAllSessionOrders(sessionData[0].id);
        setSessionOrders(allLiveOrders);
      } else {
        setSession(null);
      }

      const clientsData = await clientsRes.json();
      const productsData = await productsRes.json();
      const productList = (Array.isArray(productsData.products) ? productsData.products : [])
        .filter((product: Product) => product.category?.trim().toLowerCase() !== 'print dtf');
      const pastSessionsData = await pastSessionsRes.json();
      const specialOffersData = await specialOffersRes.json();
      if (clientsRes.ok) setClients(clientsData.clients || []);
      if (productsRes.ok) setProducts(productList);
      if (pastSessionsRes.ok) setPastSessions(pastSessionsData || []);
      if (invoicesRes.ok) {
        const invoicesData = await invoicesRes.json().catch(() => ({}));
        setPurchaseInvoices(
          Array.isArray(invoicesData?.invoices)
            ? invoicesData.invoices.map((inv: any) => ({
                id: inv.id,
                invoiceNumber: inv.invoiceNumber || '',
                invoiceDate: inv.invoiceDate || '',
                items: Array.isArray(inv.items) ? inv.items.map((it: { productId: string; variantId: string; currentStock: number }) => ({ productId: it.productId, variantId: it.variantId, currentStock: Number(it.currentStock || 0) })) : [],
              }))
            : []
        );
      }
      if (specialOffersRes.ok) {
        const offers = Array.isArray(specialOffersData.offers) ? (specialOffersData.offers as SpecialOfferRow[]) : [];
        setSpecialOffers(offers);
        const map: Record<string, number> = {};
        offers.forEach((offer) => {
          map[offer.productId] = Math.max(1, Number(offer.items?.reduce((sum, offerItem) => sum + Number(offerItem.quantity || 0), 0) || 0));
        });
        setOfferBundleQtyByProductId(map);
      }
      const availableMap: Record<string, number> = {};
      const variantIds: string[] = [];
      productList.forEach((product: Product) => {
        if (!product.isActive) return;
        (product.variants || []).forEach((variant) => {
          variantIds.push(variant.id);
          availableMap[variant.id] = Number(variant.stock || 0);
        });
      });
      if (Array.isArray(specialOffersData.offers)) {
        (specialOffersData.offers as SpecialOfferRow[]).forEach((offer) => {
          availableMap[offer.variantId] = Number(offer.availableQuantity || 0);
        });
      }
      setAllowedVariantIds(new Set(variantIds));
      setAllowedOutQuantities(availableMap);

    } catch (error) {
      console.error('Error fetching data:', error);
      // Avoid excessive error popups during silent refresh
      if (!silent) {
        enqueueSnackbar('Erreur de chargement des données', { variant: 'error' });
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [selectedUserId, enqueueSnackbar, fetchAllSessionOrders]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    const handler = () => {
      const now = Date.now();
      if (now - lastSilentRefreshRef.current < 15000) return;
      lastSilentRefreshRef.current = now;
      fetchData({ silent: true });
    };
    window.addEventListener('focus', handler);
    return () => window.removeEventListener('focus', handler);
  }, [fetchData]);

  // Timer effect
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (session?.isActive && session.startedAt) {
      interval = setInterval(() => {
        const start = new Date(session.startedAt).getTime();
        const now = new Date().getTime();
        const diff = now - start;
        
        const hours = Math.floor(diff / (1000 * 60 * 60));
        const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((diff % (1000 * 60)) / 1000);
        
        setElapsedTime(
          `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
        );
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [session]);



  const [deleteOrderOpen, setDeleteOrderOpen] = useState(false);
  const [orderToDelete, setOrderToDelete] = useState<Order | null>(null);

  const confirmDeleteOrder = (order: Order) => {
    setOrderToDelete(order);
    setDeleteOrderOpen(true);
  };

  const handleDeleteOrder = async () => {
    if (!selectedUserId || !orderToDelete) return;
    try {
      const res = await fetch(`/api/orders?id=${orderToDelete.id}&userId=${selectedUserId}`, {
        method: 'DELETE',
      });
      
      if (!res.ok) throw new Error('Erreur suppression');
      
      setSessionOrders(sessionOrders.filter(o => o.id !== orderToDelete.id));
      if (session && session.id === orderToDelete.liveSessionId) {
        setSession({
          ...session,
          totalOrders: session.totalOrders - 1,
          totalRevenue: session.totalRevenue - orderToDelete.totalAmount
        });
      }

      // Update past sessions list
      setPastSessions(pastSessions.map(ps => {
        if (ps.id === orderToDelete.liveSessionId) {
          return {
            ...ps,
            totalOrders: ps.totalOrders - 1,
            totalRevenue: ps.totalRevenue - orderToDelete.totalAmount
          };
        }
        return ps;
      }));

      // Update view details list
      if (viewSessionDetails) {
        setViewSessionOrders(viewSessionOrders.filter(o => o.id !== orderToDelete.id));
      }

      setDeleteOrderOpen(false);
      setOrderToDelete(null);
      enqueueSnackbar('Commande supprimée', { variant: 'success' });
      fetch(`/api/products?limit=1000&userId=${selectedUserId}`)
        .then(res => res.json())
        .then(data => setProducts(data.products || []));
    } catch {
      enqueueSnackbar('Erreur lors de la suppression', { variant: 'error' });
    }
  };

  const [viewSessionDetails, setViewSessionDetails] = useState<LiveSession | null>(null);
  const [viewSessionOrders, setViewSessionOrders] = useState<Order[]>([]);
  const [viewSessionLoading, setViewSessionLoading] = useState(false);
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingJson, setIsExportingJson] = useState(false);
  const receiptRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Edit order state
  const [editOrderOpen, setEditOrderOpen] = useState(false);
  const [editingOrder, setEditOrder] = useState<Order | null>(null);
  const [editOrderItems, setEditOrderItems] = useState<OrderItemForm[]>([]);
  const [isUpdatingOrder, setIsUpdatingOrder] = useState(false);

  const handleOpenEditOrder = (order: Order) => {
    setEditOrder(order);
    setEditOrderItems(order.items.map(item => {
      let codeMatch = item.variantSize ? item.variantSize.match(/\(Code:\s*(.+)\)/) : null;
      let codes = codeMatch ? [codeMatch[1]] : [];
      return {
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
        codes
      };
    }));
    setEditOrderOpen(true);
  };

  const handleUpdateOrder = async () => {
    if (!selectedUserId || !editingOrder) return;
    
    const expandedItems: Array<{productId: string; variantId: string; quantity: number; code?: string}> = [];
    for (const item of editOrderItems) {
      if (!item.productId || !item.variantId) continue;
      if (item.codes && item.codes.length > 0) {
        for (const code of item.codes) {
          if (code.trim()) {
            expandedItems.push({
              productId: item.productId,
              variantId: item.variantId,
              quantity: 1,
              code: code.trim()
            });
          }
        }
      } else if (item.quantity > 0) {
        expandedItems.push({
          productId: item.productId,
          variantId: item.variantId,
          quantity: item.quantity
        });
      }
    }

    if (expandedItems.length === 0) {
      enqueueSnackbar('Veuillez ajouter au moins un article', { variant: 'warning' });
      return;
    }

    setIsUpdatingOrder(true);
    try {
      const res = await fetch(`/api/orders`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingOrder.id,
          userId: selectedUserId,
          status: editingOrder.status,
          paymentMethod: editingOrder.paymentMethod,
          deliveryPerson: editingOrder.deliveryPerson,
          notes: editingOrder.notes,
          shippingAddress: editingOrder.shippingAddress,
          deliveryDate: editingOrder.deliveryDate,
          items: expandedItems,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      // Refresh session orders locally
      setSessionOrders(sessionOrders.map(o => o.id === editingOrder.id ? data : o));
      
      // Update session stats if it's the active one
      if (session && session.id === editingOrder.liveSessionId) {
        const amountDiff = data.totalAmount - editingOrder.totalAmount;
        setSession({
          ...session,
          totalRevenue: session.totalRevenue + amountDiff
        });
      }

      // Update past sessions list
      setPastSessions(pastSessions.map(ps => {
        if (ps.id === editingOrder.liveSessionId) {
          return {
            ...ps,
            totalRevenue: ps.totalRevenue + (data.totalAmount - editingOrder.totalAmount)
          };
        }
        return ps;
      }));

      setEditOrderOpen(false);
      enqueueSnackbar('Commande mise à jour !', { variant: 'success' });
      fetch(`/api/products?limit=1000&userId=${selectedUserId}`)
        .then(res => res.json())
        .then(data => setProducts(data.products || []));
      
      // If we are viewing session details, update that too
      if (viewSessionDetails) {
        setViewSessionOrders(viewSessionOrders.map(o => o.id === editingOrder.id ? data : o));
      }
    } catch {
      enqueueSnackbar('Erreur lors de la mise à jour', { variant: 'error' });
    } finally {
      setIsUpdatingOrder(false);
    }
  };

  const handleViewSession = async (session: LiveSession) => {
    setViewSessionDetails(session);
    setViewSessionLoading(true);
    try {
      const allLiveOrders = await fetchAllSessionOrders(session.id);
      setViewSessionOrders(allLiveOrders);
    } catch {
      enqueueSnackbar('Erreur chargement détails session', { variant: 'error' });
    } finally {
      setViewSessionLoading(false);
    }
  };

  const groupedViewOrders = useMemo(() => {
    const groups: Record<string, {
      key: string;
      clientNumber: number;
      clientName: string;
      clientFacebook?: string;
      clientPhone?: string;
      shippingAddress?: string;
      orders: Order[];
      totalAmount: number;
      lastOrderTime: string;
      firstOrderTime: string;
      itemCount: number;
    }> = {};

    viewSessionOrders.forEach(order => {
      const key = order.clientId || order.clientName;
      if (!groups[key]) {
        groups[key] = {
          key,
          clientNumber: 0,
          clientName: order.clientName,
          clientFacebook: order.clientFacebook,
          clientPhone: order.clientPhone,
          shippingAddress: order.shippingAddress,
          orders: [],
          totalAmount: 0,
          lastOrderTime: order.createdAt,
          firstOrderTime: order.createdAt,
          itemCount: 0,
        };
      }
      groups[key].orders.push(order);
      groups[key].totalAmount += order.totalAmount;
      groups[key].itemCount += (order.items || []).reduce((sum, item) => sum + getRealItemQuantity(item.productId, item.quantity), 0);
      if (new Date(order.createdAt) > new Date(groups[key].lastOrderTime)) {
        groups[key].lastOrderTime = order.createdAt;
      }
      if (new Date(order.createdAt) < new Date(groups[key].firstOrderTime)) {
        groups[key].firstOrderTime = order.createdAt;
      }
      // Update info if missing
      if (!groups[key].clientPhone && order.clientPhone) groups[key].clientPhone = order.clientPhone;
      if (!groups[key].shippingAddress && order.shippingAddress) groups[key].shippingAddress = order.shippingAddress;
    });

    const allGroups = Object.values(groups);
    const numbering = [...allGroups].sort((a, b) => {
      const timeDiff = new Date(a.firstOrderTime).getTime() - new Date(b.firstOrderTime).getTime();
      if (timeDiff !== 0) return timeDiff;
      return a.key.localeCompare(b.key);
    });
    const numberByKey = new Map(numbering.map((group, index) => [group.key, index + 1]));

    return allGroups
      .sort((a, b) => new Date(b.lastOrderTime).getTime() - new Date(a.lastOrderTime).getTime())
      .map((group) => ({
        ...group,
        clientNumber: numberByKey.get(group.key) ?? 0,
      }));
  }, [viewSessionOrders, getRealItemQuantity]);

  const handleExportZip = async () => {
    if (!groupedViewOrders.length || !viewSessionDetails) return;
    setIsExportingZip(true);
    // Wait for state update to reflect width change
    await new Promise(resolve => setTimeout(resolve, 500));
    
    const zip = new JSZip();

    try {
      const safePart = (value: string) =>
        value
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/gi, '_')
          .replace(/^_+|_+$/g, '')
          .toLowerCase() || 'client';
      const exportGroups = [...groupedViewOrders].sort((a, b) => a.clientNumber - b.clientNumber);
      // Process each client receipt
      const promises = exportGroups.map(async (group) => {
        const element = receiptRefs.current[group.key];
        if (element) {
          const canvas = await html2canvas(element, {
            scale: 2,
            useCORS: true,
            backgroundColor: '#ffffff',
          });
          const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
          if (blob) {
            const filename = `client_N${group.clientNumber}_${safePart(group.clientName)}.jpg`;
            zip.file(filename, blob);
          }
        }
      });

      await Promise.all(promises);

      const content = await zip.generateAsync({ type: 'blob' });
      saveAs(content, `Live_${viewSessionDetails.title.replace(/[^a-z0-9]/gi, '_')}.zip`);
      enqueueSnackbar('Export ZIP terminé !', { variant: 'success' });
    } catch (error) {
      console.error('Zip export error:', error);
      enqueueSnackbar('Erreur lors de l\'export ZIP', { variant: 'error' });
    } finally {
      setIsExportingZip(false);
    }
  };

  const handleExportPdf = async () => {
    if (!groupedViewOrders.length || !viewSessionDetails) return;
    setIsExportingPdf(true);
    
    // Wait for state update to reflect width change (A4 layout requires 9x13cm)
    await new Promise(resolve => setTimeout(resolve, 500));

    try {
      const zip = new JSZip();
      const exportGroups = [...groupedViewOrders].sort((a, b) => a.clientNumber - b.clientNumber);
      const totalGroups = exportGroups.length;
      const itemsPerPage = 4;
      const totalPages = Math.ceil(totalGroups / itemsPerPage);

      // Receipt size in mm (90x130)
      const rWidth = 90;
      const rHeight = 130;
      const spacing = 10;

      for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
        const pdf = new jsPDF('p', 'mm', 'a4');
        const pageWidth = pdf.internal.pageSize.getWidth();
        const pageHeight = pdf.internal.pageSize.getHeight();
        
        // Margins to center the grid
        const marginLeft = (pageWidth - (rWidth * 2 + spacing)) / 2;
        const marginTop = (pageHeight - (rHeight * 2 + spacing)) / 2;

        const startIdx = pageIndex * itemsPerPage;
        const endIdx = Math.min(startIdx + itemsPerPage, totalGroups);
        
        for (let i = startIdx; i < endIdx; i++) {
          const group = exportGroups[i];
          const element = receiptRefs.current[group.key];
          
          if (element) {
            const canvas = await html2canvas(element, {
              scale: 3, // Higher quality for PDF
              useCORS: true,
              backgroundColor: '#ffffff',
            });
            
            const imgData = canvas.toDataURL('image/jpeg', 1.0);
            
            // Calculate position (0, 1, 2, 3 per page)
            const posInPage = i - startIdx;
            const col = posInPage % 2;
            const row = Math.floor(posInPage / 2);
            
            const x = marginLeft + col * (rWidth + spacing);
            const y = marginTop + row * (rHeight + spacing);
            
            pdf.addImage(imgData, 'JPEG', x, y, rWidth, rHeight);
            
            // Add border for easier cutting
            pdf.setDrawColor(0, 0, 0); // Black
            pdf.setLineWidth(0.2); // Thin line
            pdf.rect(x, y, rWidth, rHeight);
          }
        }
        
        // Add PDF to zip
        const pdfBlob = pdf.output('blob');
        const pageNum = pageIndex + 1;
        const fileName = `Page_${pageNum}_${viewSessionDetails.title.replace(/[^a-z0-9]/gi, '_')}.pdf`;
        zip.file(fileName, pdfBlob);
      }

      // Generate and save ZIP
      const content = await zip.generateAsync({ type: 'blob' });
      saveAs(content, `Live_${viewSessionDetails.title.replace(/[^a-z0-9]/gi, '_')}_PDFs.zip`);
      
      enqueueSnackbar('Export PDF (ZIP) terminé !', { variant: 'success' });
    } catch (error) {
      console.error('PDF export error:', error);
      enqueueSnackbar('Erreur lors de l\'export PDF', { variant: 'error' });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportJson = async () => {
    if (!groupedViewOrders.length || !viewSessionDetails) return;
    setIsExportingJson(true);
    try {
      const exportGroups = [...groupedViewOrders].sort((a, b) => a.clientNumber - b.clientNumber);
      const mobileTheme = {
        headerBg: '#1857a8',
        headerText: '#ffffff',
        tableHeaderBg: '#2f86bf',
        tableHeaderText: '#ffffff',
        totalAccent: '#1857a8',
      };
      const mobileActions = {
        copyLabel: "Copier l'image",
        resendLabel: 'Renvoyer',
        sentLabel: 'Envoye',
      };
      const payload = {
        schema: 'client-recap-v1',
        exportedAt: new Date().toISOString(),
        companyName,
        liveTitle: `Live du ${new Date(viewSessionDetails.startedAt).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })}`,
        deliveryFee: DELIVERY_FEE,
        theme: mobileTheme,
        actions: mobileActions,
        recaps: exportGroups.map((group) => ({
          companyName,
          liveTitle: `Live du ${new Date(viewSessionDetails.startedAt).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })}`,
          clientNumber: group.clientNumber,
          clientName: group.clientName,
          clientFacebook: group.clientFacebook || '',
          clientPhone: group.clientPhone || '',
          shippingAddress: group.shippingAddress || '',
          subtotal: group.totalAmount,
          deliveryFee: DELIVERY_FEE,
          totalAmount: group.totalAmount + DELIVERY_FEE,
          itemCount: group.itemCount,
          theme: mobileTheme,
          actions: mobileActions,
          lines: group.orders.flatMap((order) =>
            (order.items || []).map((item) => ({
              id: String(item.id || `${order.id}-${item.productId}`),
              productName: item.productName,
              variantSize: item.variantSize || '',
              variantColor: item.variantColor || '',
              quantity: getRealItemQuantity(item.productId, item.quantity),
              unitPrice: Number(item.unitPrice || 0),
              totalPrice: getRealItemQuantity(item.productId, item.quantity) * Number(item.unitPrice || 0),
            }))
          ),
        })),
      };
      const fileSafeTitle = viewSessionDetails.title.replace(/[^a-z0-9]/gi, '_');
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      saveAs(blob, `Live_${fileSafeTitle}_mobile.json`);
      enqueueSnackbar('Export JSON mobile terminé !', { variant: 'success' });
    } catch (error) {
      console.error('JSON export error:', error);
      enqueueSnackbar('Erreur lors de l\'export JSON mobile', { variant: 'error' });
    } finally {
      setIsExportingJson(false);
    }
  };

  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const [selectedSession, setSelectedSession] = useState<LiveSession | null>(null);
  const [deleteSessionDialogOpen, setDeleteSessionDialogOpen] = useState(false);

  const handleMenuOpen = (event: React.MouseEvent<HTMLElement>, session: LiveSession) => {
    setAnchorEl(event.currentTarget);
    setSelectedSession(session);
  };

  const handleMenuClose = () => {
    setAnchorEl(null);
  };

  const handleDeleteSession = async () => {
    if (!selectedUserId || !selectedSession) return;
    try {
      const res = await fetch(`/api/live-sales?id=${selectedSession.id}&userId=${selectedUserId}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Erreur suppression session');
      
      setPastSessions(pastSessions.filter(s => s.id !== selectedSession.id));
      enqueueSnackbar('Session supprimée', { variant: 'success' });
      setDeleteSessionDialogOpen(false);
      handleMenuClose();
    } catch {
      enqueueSnackbar('Erreur lors de la suppression', { variant: 'error' });
    }
  };

  const handleStartSession = async () => {
    if (!selectedUserId) return;
    try {
      const res = await fetch('/api/live-sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: selectedUserId,
          username: user?.username,
        }),
      });
      
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      
      setSession(data);
      setStartDialogOpen(false);
      setSessionOrders([]);
      enqueueSnackbar('Session Live démarrée !', { variant: 'success' });
    } catch {
      enqueueSnackbar('Erreur lors du démarrage de la session', { variant: 'error' });
    }
  };

  const handleEndSession = async () => {
    if (!selectedUserId || !session) return;
    try {
      const res = await fetch('/api/live-sales', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: session.id,
          userId: selectedUserId,
          isActive: false,
        }),
      });
      
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      
      setSession(null);
      setEndDialogOpen(false);
      enqueueSnackbar('Session Live terminée', { variant: 'success' });
      // Reload page data to refresh state
      fetchData();
    } catch {
      enqueueSnackbar('Erreur lors de la clôture de la session', { variant: 'error' });
    }
  };

  const handleResumeSession = async (sessionToResume: LiveSession) => {
    if (!selectedUserId) return;
    try {
      const res = await fetch('/api/live-sales', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: sessionToResume.id,
          userId: selectedUserId,
          username: user?.username,
          isActive: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setSession(data);
      setSessionOrders([]);
      enqueueSnackbar('Session Live reprise', { variant: 'success' });
      fetchData();
    } catch {
      enqueueSnackbar('Erreur lors de la reprise de la session', { variant: 'error' });
    }
  };

  const handleAddOrder = async () => {
    if (!selectedUserId || !session) return;
    
    // Validate client
    let finalClientId = typeof selectedClient === 'object' && selectedClient ? selectedClient.id : undefined;
    let finalClientName = '';
    let finalClientAddress = typeof selectedClient === 'object' && selectedClient ? selectedClient.address : '';

    if (selectedClient) {
      finalClientName = typeof selectedClient === 'string' ? selectedClient : selectedClient.name;
    } else if (clientInputValue) {
      finalClientName = clientInputValue;
    }

    if (!finalClientName) {
      enqueueSnackbar('Veuillez sélectionner ou entrer un nom de client', { variant: 'warning' });
      return;
    }

    // Handle free solo input (string)
    if (!finalClientId) {
      // Check if client with this name already exists (case insensitive)
      const existingClient = clients.find(c => c.name.trim().toLowerCase() === finalClientName.trim().toLowerCase());
      
      if (existingClient) {
        finalClientId = existingClient.id;
        finalClientAddress = existingClient.address || '';
      } else {
        // We need to create the client first or handle it in the order creation
        // For simplicity and speed, let's create a "quick client" via API first
        try {
          const clientRes = await fetch('/api/clients', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId: selectedUserId,
              name: finalClientName,
              phone: '', // Optional for quick add
              address: '',
              facebookPseudo: '',
            }),
          });
          const clientData = await clientRes.json();
          if (!clientRes.ok) throw new Error(clientData.error || 'Erreur création client');
          finalClientId = clientData.id;
          
          // Refresh clients list silently
          fetch(`/api/clients?limit=1000&userId=${selectedUserId}`)
            .then(res => res.json())
            .then(data => setClients(data.clients || []));
            
        } catch {
          enqueueSnackbar('Erreur lors de la création du client rapide', { variant: 'error' });
          return;
        }
      }
    }
    
    // Validate items
    const expandedItems: Array<{productId: string; variantId: string; quantity: number; code?: string; invoiceId?: string; specialOfferId?: string}> = [];
    for (const item of orderItems) {
      if (!item.productId || !item.variantId) continue;
      if (item.codes && item.codes.length > 0) {
        for (const code of item.codes) {
          if (code.trim()) {
            expandedItems.push({
              productId: item.productId,
              variantId: item.variantId,
              quantity: 1,
              code: code.trim(),
              invoiceId: item.invoiceId || '',
            });
          }
        }
      } else if (item.quantity > 0) {
        expandedItems.push({
          productId: item.productId,
          variantId: item.variantId,
          quantity: item.quantity,
          invoiceId: item.invoiceId || '',
          ...(item.specialOfferId ? { specialOfferId: item.specialOfferId } : {}),
        });
      }
    }

    if (expandedItems.length === 0) {
      enqueueSnackbar('Veuillez ajouter au moins un article', { variant: 'warning' });
      return;
    }

    const invalidInvoiceSelection = orderItems.some((item) =>
      item.variantId && (item.specialOfferId
        ? !specialOffers.some((offer) => offer.id === item.specialOfferId && offer.sourceInvoiceId === item.invoiceId)
        : !purchaseInvoices.some((invoice) =>
            invoice.id === item.invoiceId && invoice.items.some((invoiceItem) => invoiceItem.variantId === item.variantId)
          ))
    );
    if (invalidInvoiceSelection) {
      enqueueSnackbar('Sélectionnez la facture source de chaque article', { variant: 'warning' });
      return;
    }

    const variantCounts: Record<string, number> = {};
    for (const item of expandedItems) {
      variantCounts[item.variantId] = (variantCounts[item.variantId] || 0) + item.quantity;
    }

    for (const [vId, count] of Object.entries(variantCounts)) {
      if (!allowedVariantIds.has(vId)) {
        enqueueSnackbar('Produit non disponible', { variant: 'warning' });
        return;
      }
      const available = allowedOutQuantities[vId] ?? 0;
      if (count > available) {
        enqueueSnackbar(`Quantité disponible insuffisante (${available})`, { variant: 'warning' });
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: selectedUserId,
          clientId: finalClientId,
          items: expandedItems,
          isLiveOrder: true,
          liveSessionId: session.id,
          status: 'confirmed', // Live orders are usually confirmed immediately
          paymentMethod: null,
          deliveryPerson: '',
          notes: '',
          shippingAddress: finalClientAddress || '',
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      // Add to local list and update session stats
      if (res.status === 200) {
        // Updated existing order (merged)
        setSessionOrders(sessionOrders.map(o => o.id === data.id ? data : o));
        setSession({
          ...session,
          totalRevenue: session.totalRevenue + currentOrderTotal
        });
      } else {
        // Created new order (201)
        setSessionOrders([data, ...sessionOrders]);
        setSession({
          ...session,
          totalOrders: session.totalOrders + 1,
          totalRevenue: session.totalRevenue + data.totalAmount
        });
      }

      setProducts(prevProducts => {
        const productMap = new Map(prevProducts.map(p => [p.id, { ...p }]));
        
        // Grouper les codes utilisés par variantId depuis expandedItems
        const usedCodesToAdd: Record<string, string[]> = {};
        for (const item of expandedItems) {
          if (item.code) {
            if (!usedCodesToAdd[item.variantId]) usedCodesToAdd[item.variantId] = [];
            usedCodesToAdd[item.variantId].push(item.code);
          }
        }

        for (const [vId, count] of Object.entries(variantCounts)) {        
          const productId = variantProductMap[vId];
          const product = productMap.get(productId);
          if (!product || !product.variants) continue;
          product.variants = product.variants.map(v => {
            if (v.id !== vId) return v;
            const nextStock = Math.max(0, (v.stock || 0) - count);
            const newUsedCodes = [...(v.usedCodes || [])];
            if (usedCodesToAdd[vId]) {
              newUsedCodes.push(...usedCodesToAdd[vId]);
            }
            return { ...v, stock: nextStock, usedCodes: newUsedCodes };
          });
        }
        return Array.from(productMap.values());
      });

      setAllowedOutQuantities(prev => {
        const next = { ...prev };
        for (const [vId, count] of Object.entries(variantCounts)) {
          const current = Number(next[vId] ?? 0);
          next[vId] = Math.max(0, current - count);
        }
        return next;
      });

      // Reset form
      setSelectedClient(null);
      setClientInputValue(''); // Reset input value
      setOrderItems([{ productId: '', variantId: '', quantity: 1, codes: [] }]);
      enqueueSnackbar('Commande ajoutée', { variant: 'success' });
      await fetchData({ silent: true });
    } catch {
      enqueueSnackbar('Erreur lors de l\'ajout de la commande', { variant: 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const addOrderItem = () => {
    setOrderItems([...orderItems, { productId: '', variantId: '', quantity: 1, codes: [] }]);
  };
  const removeOrderItem = (index: number) => setOrderItems(orderItems.filter((_, i) => i !== index));
  const updateOrderItem = (index: number, field: keyof OrderItemForm, value: any) => {
    const updated = [...orderItems];
    updated[index] = { ...updated[index], [field]: value } as OrderItemForm;
    if (field === 'productId') updated[index].variantId = '';
    setOrderItems(updated);
  };

  const invoiceOptionLabel = (inv: PurchaseInvoiceOption) => {
    const date = inv.invoiceDate ? inv.invoiceDate.slice(0, 16).replace('T', ' ') : '';
    return `${inv.invoiceNumber || '(sans code)'}${date ? ` — ajoutée le ${date}` : ''}`;
  };

  const allowedProductIds = useMemo(() => {
    return new Set(
      products
        .filter((p) => p.isActive && (p.variants || []).some((v) => allowedVariantIds.has(v.id)))
        .map((p) => p.id)
    );
  }, [products, allowedVariantIds]);

  const articleGroups = useMemo(() => {
    return products
      .filter((product) => allowedProductIds.has(product.id) && !(product as Product & { isSpecialOffer?: boolean }).isSpecialOffer)
      .map((product) => ({
        product,
        variants: (product.variants || [])
          .filter((variant) => allowedVariantIds.has(variant.id))
          .sort((a, b) => `${a.size} ${a.color}`.localeCompare(`${b.size} ${b.color}`, 'fr', { numeric: true })),
      }))
      .filter((group) => group.variants.length > 0)
      .sort((a, b) => a.product.name.localeCompare(b.product.name, 'fr'));
  }, [products, allowedProductIds, allowedVariantIds]);

  const articleCategoryGroups = useMemo(() => {
    const grouped = new Map<string, { key: string; label: string; items: Array<{ product: Product; variant: Product['variants'][number] }> }>();
    articleGroups.forEach((group) => {
      const rawCategory = (group.product.category || '').trim();
      const label = rawCategory || 'Sans catégorie';
      const key = label.toLowerCase();
      if (!grouped.has(key)) {
        grouped.set(key, { key, label, items: [] });
      }
      const bucket = grouped.get(key);
      if (!bucket) return;
      group.variants.forEach((variant) => {
        bucket.items.push({ product: group.product, variant });
      });
    });
    return Array.from(grouped.values())
      .map((group) => ({
        ...group,
        items: group.items.sort((a, b) => {
          const byName = a.product.name.localeCompare(b.product.name, 'fr');
          if (byName !== 0) return byName;
          return `${a.variant.size} ${a.variant.color}`.localeCompare(`${b.variant.size} ${b.variant.color}`, 'fr', { numeric: true });
        }),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  }, [articleGroups]);

  const articleCategoryGroupsForInvoice = useCallback((invoiceId: string) => {
    if (!invoiceId) return [];
    const invoice = purchaseInvoices.find((item) => item.id === invoiceId);
    if (!invoice) return [];
    const invoiceVariantIds = new Set(invoice.items.map((item) => item.variantId));
    return articleCategoryGroups
      .map((group) => ({
        ...group,
        items: group.items.filter(({ variant }) => invoiceVariantIds.has(variant.id)),
      }))
      .filter((group) => group.items.length > 0);
  }, [purchaseInvoices, articleCategoryGroups]);

  const invoiceStock = useCallback((invoiceId: string, variantId: string) => {
    const invoice = purchaseInvoices.find((item) => item.id === invoiceId);
    return (invoice?.items || [])
      .filter((item) => item.variantId === variantId)
      .reduce((total, item) => total + item.currentStock, 0);
  }, [purchaseInvoices]);

  const variantProductMap = useMemo(() => {
    const map: Record<string, string> = {};
    articleGroups.forEach((group) => {
      group.variants.forEach((variant) => {
        map[variant.id] = group.product.id;
      });
    });
    return map;
  }, [articleGroups]);

  const variantDetailsMap = useMemo(() => {
    const map: Record<string, any> = {};
    articleGroups.forEach((group) => {
      group.variants.forEach((variant) => {
        map[variant.id] = variant;
      });
    });
    return map;
  }, [articleGroups]);

  const offerFormSubtotal = offerItems.reduce((sum, item) => {
    const variant = variantDetailsMap[item.variantId];
    return sum + Number(variant?.price || 0) * Math.max(0, Number(item.quantity || 0));
  }, 0);

  const handleSaveSpecialOffer = async () => {
    if (!selectedUserId || !offerInvoiceId || !offerName.trim()) {
      enqueueSnackbar('Choisissez la facture et indiquez le nom de l’offre', { variant: 'warning' });
      return;
    }
    const items = offerItems
      .filter((item) => item.variantId && Number(item.quantity) > 0)
      .map((item) => ({
        productId: variantProductMap[item.variantId] || '',
        variantId: item.variantId,
        quantity: Math.floor(Number(item.quantity)),
      }));
    if (items.length === 0 || items.some((item) => !item.productId || !Number.isInteger(item.quantity))) {
      enqueueSnackbar('Ajoutez au moins un article valide de la facture', { variant: 'warning' });
      return;
    }
    if (offerDiscount < 0 || offerDiscount > offerFormSubtotal) {
      enqueueSnackbar('La remise doit être comprise entre 0 et le sous-total', { variant: 'warning' });
      return;
    }

    setIsSavingOffer(true);
    try {
      const response = await fetch('/api/special-offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: selectedUserId,
          username: user?.username || '',
          sourceInvoiceId: offerInvoiceId,
          offerName: offerName.trim(),
          discountAmount: Number(offerDiscount),
          items,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Erreur lors de la création de l’offre');

      setOfferDialogOpen(false);
      setOfferName('');
      setOfferDiscount(0);
      setOfferItems([{ variantId: '', quantity: 1 }]);
      enqueueSnackbar('Offre spéciale enregistrée et disponible dans la sélection', { variant: 'success' });
      await fetchData({ silent: true });
    } catch (error) {
      enqueueSnackbar(error instanceof Error ? error.message : 'Erreur lors de la création de l’offre', { variant: 'error' });
    } finally {
      setIsSavingOffer(false);
    }
  };

  const getProductVariants = (productId: string) => {
    const product = products.find((p) => p.id === productId);
    return (product?.variants || []).filter((variant) => allowedVariantIds.has(variant.id));
  };

  const currentOrderTotal = orderItems.reduce((sum, item) => {
    if (!item.variantId) return sum;
    if (item.specialOfferId) {
      const offer = specialOffers.find((candidate) => candidate.id === item.specialOfferId);
      return sum + Number(offer?.finalAmount || 0) * Math.max(1, Number(item.quantity || 1));
    }
    const product = products.find(p => p.id === item.productId);
    const variant = product?.variants?.find(v => v.id === item.variantId);
    
    if (!variant) return sum;
    
    // Si l'article a des codes, la quantité réelle correspond au nombre de codes non vides sélectionnés
    let actualQuantity = item.quantity;
    if (item.codes && item.codes.length > 0) {
      actualQuantity = item.codes.filter(c => c.trim() !== '').length;
      // Si aucun code n'est encore sélectionné mais que le tableau existe, on ne facture pas encore
      if (actualQuantity === 0) return sum;
    }
    
    return sum + (variant.price * actualQuantity);
  }, 0);

  // Group orders by client
  const groupedOrders = useMemo(() => {
    const groups: Record<string, {
      key: string;
      clientNumber: number;
      clientName: string;
      clientFacebook?: string;
      orders: Order[];
      totalAmount: number;
      lastOrderTime: string;
      firstOrderTime: string;
      itemCount: number;
    }> = {};

    filteredSessionOrders.forEach(order => {
      // Use client ID if available, otherwise name (for quick adds that might share name)
      // But actually, we want to group by PERSON.
      const key = order.clientId || order.clientName;
      
      if (!groups[key]) {
        groups[key] = {
          key,
          clientNumber: 0,
          clientName: order.clientName,
          clientFacebook: order.clientFacebook,
          orders: [],
          totalAmount: 0,
          lastOrderTime: order.createdAt,
          firstOrderTime: order.createdAt,
          itemCount: 0,
        };
      }
      
      groups[key].orders.push(order);
      groups[key].totalAmount += order.totalAmount;
      groups[key].itemCount += (order.items || []).reduce((sum, item) => sum + getRealItemQuantity(item.productId, item.quantity), 0);
      
      if (new Date(order.createdAt) > new Date(groups[key].lastOrderTime)) {
        groups[key].lastOrderTime = order.createdAt;
      }
      if (new Date(order.createdAt) < new Date(groups[key].firstOrderTime)) {
        groups[key].firstOrderTime = order.createdAt;
      }
    });

    const allGroups = Object.values(groups);
    const numbering = [...allGroups].sort((a, b) => {
      const timeDiff = new Date(a.firstOrderTime).getTime() - new Date(b.firstOrderTime).getTime();
      if (timeDiff !== 0) return timeDiff;
      return a.key.localeCompare(b.key);
    });
    const numberByKey = new Map(numbering.map((group, index) => [group.key, index + 1]));

    return allGroups
      .sort((a, b) => new Date(b.lastOrderTime).getTime() - new Date(a.lastOrderTime).getTime())
      .map((group) => ({
        ...group,
        clientNumber: numberByKey.get(group.key) ?? 0,
      }));
  }, [sessionOrders, getRealItemQuantity]);

  const [expandedClient, setExpandedClient] = useState<string | null>(null);

  return (
    <Box sx={{ display: 'flex', height: '100vh', bgcolor: 'background.default', overflow: 'hidden' }}>
      <Sidebar />
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <Header title="Vente en Live" subtitle="Gestion des ventes en direct" />
        
        {loading ? (
          <LinearProgress />
        ) : !session ? (
          <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', p: 3, overflowY: 'auto' }}>
            <LiveTv sx={{ fontSize: 80, color: 'text.secondary', mb: 2 }} />
            <Typography variant="h5" gutterBottom fontWeight={600}>Aucune session en cours</Typography>
            <Typography color="text.secondary" sx={{ mb: 4 }}>
              Démarrez une nouvelle session pour commencer à vendre en direct.
            </Typography>
            <Button
              variant="contained"
              size="large"
              startIcon={<PlayArrow />}
              onClick={() => setStartDialogOpen(true)}
              sx={{ px: 4, py: 1.5, borderRadius: 2 }}
            >
              Démarrer un Live
            </Button>

            {pastSessions.length > 0 && (
              <Box sx={{ mt: 8, width: '100%', maxWidth: 800 }}>
                <Typography variant="h6" fontWeight={600} gutterBottom sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <HistoryIcon color="action" /> Historique des Lives
                </Typography>
                <TableContainer component={Card} variant="outlined" sx={{ maxHeight: 450, overflow: 'auto' }}>
                  <Table size="small" stickyHeader>
                    <TableHead>
                      <TableRow sx={{ 
                        bgcolor: 'action.hover',
                        '& th': { bgcolor: 'action.hover' } // Ensure header cells have background for sticky effect
                      }}>
                        <TableCell>Date</TableCell>
                        <TableCell>Titre</TableCell>
                        <TableCell align="center">Durée</TableCell>
                        <TableCell align="center">Commandes</TableCell>
                        <TableCell align="right">Chiffre d&apos;affaire</TableCell>
                        <TableCell align="center">Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {pastSessions.slice(0, 10).map((session) => {
                        const start = new Date(session.startedAt);
                        const end = session.endedAt ? new Date(session.endedAt) : new Date();
                        const durationMs = end.getTime() - start.getTime();
                        const hours = Math.floor(durationMs / (1000 * 60 * 60));
                        const minutes = Math.floor((durationMs % (1000 * 60 * 60)) / (1000 * 60));

                        return (
                          <TableRow key={session.id} hover>
                            <TableCell>{start.toLocaleDateString('fr-FR')}</TableCell>
                            <TableCell>
                              <Typography variant="body2" fontWeight={600}>{session.title}</Typography>
                            </TableCell>
                            <TableCell align="center">
                              {hours}h {minutes}m
                            </TableCell>
                            <TableCell align="center">
                              <Chip label={session.totalOrders} size="small" variant="outlined" />
                            </TableCell>
                            <TableCell align="right">
                              <Typography variant="body2" fontWeight={700} color="primary">
                                {session.totalRevenue.toLocaleString('fr-FR')} Ar
                              </Typography>
                            </TableCell>
                            <TableCell align="center">
                              <IconButton size="small" onClick={(e) => handleMenuOpen(e, session)}>
                                <MoreVertIcon fontSize="small" />
                              </IconButton>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
              </Box>
            )}
          </Box>
        ) : (
          <Box sx={{ flex: 1, overflow: 'auto', p: 3 }}>
            {/* Session Header Stats */}
            <Grid container spacing={2} sx={{ mb: 3 }}>
              <Grid size={{ xs: 12, md: 6 }}>
                <Card sx={{ height: '100%', bgcolor: 'primary.main', color: 'white' }}>
                  <CardContent sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Box>
                      <Typography variant="caption" sx={{ opacity: 0.8 }}>SESSION EN COURS</Typography>
                      <Typography variant="h5" fontWeight={700}>{session.title}</Typography>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1 }}>
                        <Timer sx={{ fontSize: 16, opacity: 0.8 }} />
                        <Typography variant="body2">{elapsedTime}</Typography>
                      </Box>
                    </Box>
                    <Button
                      variant="contained"
                      color="error"
                      startIcon={<Stop />}
                      onClick={() => setEndDialogOpen(true)}
                      sx={{ bgcolor: 'rgba(255,255,255,0.2)', '&:hover': { bgcolor: 'rgba(255,255,255,0.3)' } }}
                    >
                      Terminer
                    </Button>
                  </CardContent>
                </Card>
              </Grid>
              <Grid size={{ xs: 12, sm: 4, md: 2 }}>
                <StatCard
                  title="Commandes"
                  value={filteredSessionOrders.length}
                  icon={<ShoppingCart />}
                  color="#2E7D6F"
                  bgColor="#E8F5F1"
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 4, md: 2 }}>
                <StatCard
                  title="Recettes"
                  value={`${filteredTotalRevenue.toLocaleString('fr-FR')} Ar`}
                  icon={<AttachMoney />}
                  color="#8B5CF6"
                  bgColor="#F3F0FF"
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 4, md: 2 }}>
                <StatCard
                  title="Recette d'article"
                  value={totalItemsLive}
                  icon={<Receipt />}
                  color="#0EA5E9"
                  bgColor="#E0F2FE"
                />
              </Grid>
            </Grid>

            <Grid container spacing={3}>
              {/* Quick Order Form */}
              <Grid size={{ xs: 12, md: 5 }}>
                <Card sx={{ height: '100%' }}>
                  <CardContent>
                    <Typography variant="h6" fontWeight={600} gutterBottom sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Add color="primary" /> Nouvelle Commande Rapide
                    </Typography>
                    <Divider sx={{ mb: 3 }} />

                    <Box component="form" noValidate autoComplete="off">
                      <Autocomplete
                        freeSolo
                        options={clientOptions}
                        getOptionLabel={(option) => typeof option === 'string' ? option : `${option.name} ${option.facebookPseudo ? `(${option.facebookPseudo})` : ''}`}
                        isOptionEqualToValue={(option, value) => typeof value !== 'string' && option.id === value.id}
                        value={selectedClient}
                        onChange={(_, val) => setSelectedClient(val as Client | string | null)}
                        inputValue={clientInputValue}
                        onInputChange={(_, newInputValue) => setClientInputValue(newInputValue)}
                        renderInput={(params) => <TextField {...params} label="Client" placeholder="Rechercher ou entrer un nom..." />}
                        sx={{ mb: 3 }}
                      />

                      <Typography variant="subtitle2" fontWeight={600} gutterBottom>Articles</Typography>
                      {orderItems.map((item, index) => {
                        return (
                          <Box key={index} sx={{ display: 'flex', gap: 1, mb: 2, alignItems: 'flex-start' }}>
                            <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
                              <FormControl fullWidth size="small">
                                <InputLabel>Facture (source)</InputLabel>
                                <Select
                                  value={item.invoiceId || ''}
                                  label="Facture (source)"
                                  onChange={(e) => {
                                    const updated = [...orderItems];
                                    updated[index] = {
                                      ...updated[index],
                                      invoiceId: e.target.value,
                                      productId: '',
                                      variantId: '',
                                      specialOfferId: undefined,
                                      codes: [],
                                    };
                                    setOrderItems(updated);
                                  }}
                                  MenuProps={{ PaperProps: { style: { maxHeight: 420 } } }}
                                >
                                  <MenuItem value="">— Choisir une facture —</MenuItem>
                                  {purchaseInvoices.map((inv) => (
                                    <MenuItem key={inv.id} value={inv.id}>{invoiceOptionLabel(inv)}</MenuItem>
                                  ))}
                                </Select>
                              </FormControl>
                              <Button
                                variant="outlined"
                                size="small"
                                startIcon={<LocalOffer />}
                                disabled={!item.invoiceId}
                                onClick={() => {
                                  setOfferInvoiceId(item.invoiceId || '');
                                  setOfferName('');
                                  setOfferDiscount(0);
                                  setOfferItems([{ variantId: '', quantity: 1 }]);
                                  setOfferDialogOpen(true);
                                }}
                              >
                                Offre spéciale
                              </Button>
                              <FormControl fullWidth size="small">
                                <InputLabel>Offre spéciale enregistrée</InputLabel>
                                <Select
                                  value={item.specialOfferId || ''}
                                  label="Offre spéciale enregistrée"
                                  disabled={!item.invoiceId}
                                  onChange={(e) => {
                                    const offerId = e.target.value;
                                    const offer = specialOffers.find((candidate) => candidate.id === offerId);
                                    const updated = [...orderItems];
                                    updated[index] = offer
                                      ? { ...updated[index], productId: offer.productId, variantId: offer.variantId, quantity: 1, specialOfferId: offer.id, codes: [] }
                                      : { ...updated[index], productId: '', variantId: '', specialOfferId: undefined, codes: [] };
                                    setOrderItems(updated);
                                  }}
                                >
                                  <MenuItem value="">— Aucune offre spéciale —</MenuItem>
                                  {specialOffers
                                    .filter((offer) => offer.sourceInvoiceId === item.invoiceId && offer.availableQuantity > 0)
                                    .map((offer) => (
                                      <MenuItem key={offer.id} value={offer.id}>
                                        {offer.name} — {Number(offer.finalAmount).toLocaleString('fr-FR')} Ar ({offer.availableQuantity} disponible(s))
                                      </MenuItem>
                                    ))}
                                </Select>
                              </FormControl>
                              {item.specialOfferId ? (
                                <Card variant="outlined" sx={{ p: 1.5, bgcolor: 'success.50' }}>
                                  <Typography variant="body2" fontWeight={700}>
                                    {specialOffers.find((offer) => offer.id === item.specialOfferId)?.name || 'Offre spéciale'}
                                  </Typography>
                                  <Typography variant="caption" color="text.secondary">
                                    {specialOffers.find((offer) => offer.id === item.specialOfferId)?.items.map((offerItem) => `${offerItem.quantity} × ${offerItem.productName} ${offerItem.variantSize}`).join(' · ')}
                                  </Typography>
                                </Card>
                              ) : (
                              <FormControl fullWidth size="small">
                                <InputLabel>Article</InputLabel>
                                <Select
                                  value={item.variantId}
                                  label="Article"
                                  disabled={!item.invoiceId}
                                  onChange={(e) => {
                                    const nextVariantId = e.target.value;
                                    const nextProductId = variantProductMap[nextVariantId] || '';
                                    const updated = [...orderItems];
                                    updated[index] = { ...updated[index], productId: nextProductId, variantId: nextVariantId, specialOfferId: undefined, codes: [] };
                                    setOrderItems(updated);
                                  }}
                                  MenuProps={{ PaperProps: { style: { maxHeight: 420 } } }}
                                >
                                  {!item.invoiceId ? (
                                    <MenuItem disabled value="">Sélectionnez d’abord une facture</MenuItem>
                                  ) : articleCategoryGroupsForInvoice(item.invoiceId).length === 0 ? (
                                    <MenuItem disabled value="">Aucun article vendable dans cette facture</MenuItem>
                                  ) : (
                                    articleCategoryGroupsForInvoice(item.invoiceId).flatMap((group) => [
                                      <ListSubheader key={`group-${group.key}`}>
                                        Catégorie : {group.label}
                                      </ListSubheader>,
                                      ...group.items.map(({ product, variant }) => (
                                        <MenuItem key={variant.id} value={variant.id}>
                                          {`${product.name} ${variant.size} ${variant.color}`.trim()} (stock facture : {invoiceStock(item.invoiceId || '', variant.id)})
                                        </MenuItem>
                                      )),
                                    ])
                                  )}
                                </Select>
                              </FormControl>
                              )}
                              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                {(() => {
                                  const hasCodes = item.variantId && !item.specialOfferId && variantDetailsMap[item.variantId]?.sku;
                                  const usedCodes = variantDetailsMap[item.variantId]?.usedCodes || [];
                                  const otherLinesCodes = orderItems.filter((_, i) => i !== index && _.variantId === item.variantId).flatMap(_ => _.codes || []);
                                  const availableCodes = hasCodes
                                    ? variantDetailsMap[item.variantId].sku.split(/\s*\|\|\|\s*|\s*\|\s*/)
                                        .map((c: string) => c.trim())
                                        .filter((c: string) => Boolean(c) && (!usedCodes.includes(c) || (item.codes || []).includes(c)) && !otherLinesCodes.includes(c))
                                    : [];

                                  if (availableCodes.length === 0 && hasCodes) {
                                    return (
                                      <Typography variant="body2" color="error">Tous les codes ont été vendus pour cet article.</Typography>
                                    );
                                  }

                                  if (availableCodes.length === 0) {
                                    return (
                                      <TextField
                                        label="Qté"
                                        type="number"
                                        size="small"
                                        value={item.quantity}
                                        onChange={(e) => updateOrderItem(index, 'quantity', parseInt(e.target.value) || 1)}
                                        sx={{ width: 120 }}
                                      />
                                    );
                                  }

                                  return (
                                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                      {(item.codes || []).map((selectedCode, codeIndex) => (
                                        <Box key={codeIndex} sx={{ display: 'flex', gap: 1 }}>
                                          <FormControl size="small" sx={{ flex: 1 }}>
                                            <InputLabel>Code {codeIndex + 1}</InputLabel>
                                            <Select
                                              value={selectedCode || ''}
                                              label={`Code ${codeIndex + 1}`}
                                              onChange={(e) => {
                                                const newCodes = [...(item.codes || [])];
                                                newCodes[codeIndex] = e.target.value;
                                                updateOrderItem(index, 'codes', newCodes);
                                              }}
                                            >
                                              <MenuItem value=""><em>Sélectionner un code...</em></MenuItem>
                                              {availableCodes
                                                .filter((c: string) => c === selectedCode || !(item.codes || []).includes(c))
                                                .map((c: string) => (
                                                  <MenuItem key={c} value={c}>{c}</MenuItem>
                                                ))}
                                            </Select>
                                          </FormControl>
                                          <IconButton 
                                            color="error" 
                                            onClick={() => {
                                              const newCodes = (item.codes || []).filter((_, i) => i !== codeIndex);
                                              updateOrderItem(index, 'codes', newCodes);
                                            }}
                                          >
                                            <Delete />
                                          </IconButton>
                                        </Box>
                                      ))}
                                      {(item.codes || []).length < availableCodes.length && (
                                        <Button 
                                          startIcon={<Add />} 
                                          size="small" 
                                          variant="outlined" 
                                          onClick={() => {
                                            updateOrderItem(index, 'codes', [...(item.codes || []), '']);
                                          }}
                                          sx={{ alignSelf: 'flex-start' }}
                                        >
                                          Ajouter un code
                                        </Button>
                                      )}
                                    </Box>
                                  );
                                })()}
                              </Box>
                            </Box>
                            {orderItems.length > 1 && (
                              <IconButton color="error" onClick={() => removeOrderItem(index)} sx={{ mt: 1 }}>
                                <Delete />
                              </IconButton>
                            )}
                          </Box>
                        );
                      })}

                      <Button startIcon={<Add />} onClick={addOrderItem} size="small" sx={{ mb: 3 }}>
                        Ajouter un article
                      </Button>

                      <Box sx={{ bgcolor: 'primary.50', p: 2, borderRadius: 2, mb: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Typography variant="subtitle1">Total Estimé</Typography>
                        <Typography variant="h6" fontWeight={700} color="primary">
                          {currentOrderTotal.toLocaleString('fr-FR')} MGA
                        </Typography>
                      </Box>

                      <Button
                        fullWidth
                        variant="contained"
                        size="large"
                        onClick={handleAddOrder}
                        disabled={(!selectedClient && !clientInputValue) || currentOrderTotal === 0 || isSubmitting}
                        startIcon={isSubmitting ? <CircularProgress size={20} color="inherit" /> : <CheckCircle />}
                      >
                        {isSubmitting ? 'Enregistrement...' : 'Valider la commande'}
                      </Button>
                    </Box>
                  </CardContent>
                </Card>
              </Grid>

              {/* Recent Orders List */}
              <Grid size={{ xs: 12, md: 7 }}>
                <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                  <CardContent sx={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 2, mb: 1 }}>
                      <Typography variant="h6" fontWeight={600} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Receipt color="secondary" /> Commandes de la session
                      </Typography>
                      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                        <TextField
                          type="time"
                          size="small"
                          label="Heure début"
                          InputLabelProps={{ shrink: true }}
                          value={filterStartTime}
                          onChange={(e) => setFilterStartTime(e.target.value)}
                        />
                        <TextField
                          type="time"
                          size="small"
                          label="Heure fin"
                          InputLabelProps={{ shrink: true }}
                          value={filterEndTime}
                          onChange={(e) => setFilterEndTime(e.target.value)}
                        />
                      </Box>
                    </Box>
                    <Divider sx={{ mb: 0 }} />
                    
                    <Box sx={{ flex: 1, overflow: 'auto', minHeight: 400 }}>
                      <TableContainer>
                        <Table stickyHeader size="small">
                          <TableHead>
                            <TableRow>
                              <TableCell width="8%">N°</TableCell>
                              <TableCell width="10%"></TableCell>
                              <TableCell>Client</TableCell>
                              <TableCell align="center">Articles Total</TableCell>
                              <TableCell align="right">Total Payé</TableCell>
                              <TableCell align="right">Dernier Ajout</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {groupedOrders.length === 0 ? (
                              <TableRow>
                                <TableCell colSpan={6} align="center" sx={{ py: 8 }}>
                                  <Typography color="text.secondary">Aucune commande pour le moment</Typography>
                                </TableCell>
                              </TableRow>
                            ) : (
                              groupedOrders.map((group) => {
                                const isExpanded = expandedClient === group.key;
                                return (
                                  <Fragment key={group.key}>
                                    <TableRow 
                                      hover 
                                      onClick={() => setExpandedClient(isExpanded ? null : group.key)}
                                      sx={{ cursor: 'pointer', bgcolor: isExpanded ? 'action.hover' : 'inherit' }}
                                    >
                                      <TableCell>
                                        <Chip label={group.clientNumber} size="small" color="secondary" />
                                      </TableCell>
                                      <TableCell>
                                        <IconButton size="small">
                                          {isExpanded ? <ExpandLess /> : <ExpandMore />}
                                        </IconButton>
                                      </TableCell>
                                      <TableCell>
                                        <Typography variant="body2" fontWeight={700}>{group.clientName}</Typography>
                                        <Typography variant="caption" color="text.secondary">{group.clientFacebook}</Typography>
                                      </TableCell>
                                      <TableCell align="center">
                                        <Chip label={group.itemCount} size="small" color="primary" variant="outlined" />
                                      </TableCell>
                                      <TableCell align="right">
                                        <Typography variant="body2" fontWeight={700} color="primary">
                                          {group.totalAmount.toLocaleString('fr-FR')} Ar
                                        </Typography>
                                      </TableCell>
                                      <TableCell align="right">
                                        <Typography variant="caption" color="text.secondary">
                                          {new Date(group.lastOrderTime).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                                        </Typography>
                                      </TableCell>
                                    </TableRow>
                                    <TableRow>
                                      <TableCell style={{ paddingBottom: 0, paddingTop: 0 }} colSpan={6}>
                                        <Collapse in={isExpanded} timeout="auto" unmountOnExit>
                                          <Box sx={{ margin: 1 }}>
                                            <Typography variant="caption" gutterBottom component="div" fontWeight={600}>
                                              Détail des commandes
                                            </Typography>
                                            <Table size="small" aria-label="purchases">
                                              <TableHead>
                                                <TableRow>
                                                  <TableCell>Heure</TableCell>
                                                  <TableCell>Article vendu</TableCell>
                                                  <TableCell align="center">Qté</TableCell>
                                                  <TableCell align="right">Prix unitaire</TableCell>
                                                  <TableCell align="right">Montant</TableCell>
                                                  <TableCell align="center">Statut</TableCell>
                                                  <TableCell align="center">Actions</TableCell>
                                                </TableRow>
                                              </TableHead>
                                              <TableBody>
                                                {group.orders.map((order) => {
                                                  const orderItems = order.items || [];
                                                  const rowCount = Math.max(orderItems.length, 1);
                                                  return orderItems.map((item, itemIdx) => (
                                                    <TableRow key={`${order.id}-${item.id || itemIdx}`}>
                                                      {itemIdx === 0 && (
                                                        <>
                                                          <TableCell
                                                            component="th" scope="row"
                                                            rowSpan={rowCount}
                                                            sx={{ verticalAlign: 'top' }}
                                                          >
                                                            {new Date(order.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                                                          </TableCell>
                                                        </>
                                                      )}
                                                      <TableCell>
                                                        <Typography variant="body2" fontWeight={600}>
                                                          {getRealItemQuantity(item.productId, item.quantity)}x {item.productName}
                                                        </Typography>
                                                        {[item.variantSize, item.variantColor].filter(Boolean).length > 0 && (
                                                          <Typography variant="caption" color="text.secondary" display="block">
                                                            {[item.variantSize, item.variantColor].filter(Boolean).join(' / ')}
                                                          </Typography>
                                                        )}
                                                      </TableCell>
                                                      <TableCell align="center">{getRealItemQuantity(item.productId, item.quantity)}</TableCell>
                                                      <TableCell align="right">{Number(item.unitPrice || 0).toLocaleString('fr-FR')} Ar</TableCell>
                                                      <TableCell align="right">
                                                        <Typography variant="body2" fontWeight={700}>
                                                          {Number(item.totalPrice || item.unitPrice * item.quantity || 0).toLocaleString('fr-FR')} Ar
                                                        </Typography>
                                                      </TableCell>
                                                      {itemIdx === 0 && (
                                                        <>
                                                          <TableCell align="center" rowSpan={rowCount} sx={{ verticalAlign: 'top' }}>
                                                            <StatusChip status={order.status} />
                                                          </TableCell>
                                                          <TableCell align="center" rowSpan={rowCount} sx={{ verticalAlign: 'top' }}>
                                                            <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                                                              <IconButton size="small" color="primary" onClick={() => handleOpenEditOrder(order)}>
                                                                <Edit fontSize="small" />
                                                              </IconButton>
                                                              <IconButton size="small" color="error" onClick={() => confirmDeleteOrder(order)}>
                                                                <Delete fontSize="small" />
                                                              </IconButton>
                                                            </Box>
                                                          </TableCell>
                                                        </>
                                                      )}
                                                    </TableRow>
                                                  ));
                                                })}
                                              </TableBody>
                                            </Table>
                                          </Box>
                                        </Collapse>
                                      </TableCell>
                                    </TableRow>
                                  </Fragment>
                                );
                              })
                            )}
                          </TableBody>
                        </Table>
                      </TableContainer>
                    </Box>
                  </CardContent>
                </Card>
              </Grid>
            </Grid>
          </Box>
        )}

        <Dialog open={offerDialogOpen} onClose={() => !isSavingOffer && setOfferDialogOpen(false)} maxWidth="sm" fullWidth>
          <DialogTitle>Créer une offre spéciale</DialogTitle>
          <DialogContent dividers>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
              <TextField
                label="Nom de l’offre"
                value={offerName}
                onChange={(event) => setOfferName(event.target.value)}
                fullWidth
                required
              />
              <FormControl fullWidth size="small">
                <InputLabel>Facture source</InputLabel>
                <Select
                  value={offerInvoiceId}
                  label="Facture source"
                  onChange={(event) => {
                    setOfferInvoiceId(event.target.value);
                    setOfferItems([{ variantId: '', quantity: 1 }]);
                  }}
                >
                  {purchaseInvoices.map((invoice) => (
                    <MenuItem key={invoice.id} value={invoice.id}>{invoiceOptionLabel(invoice)}</MenuItem>
                  ))}
                </Select>
              </FormControl>
              <Typography variant="subtitle2" fontWeight={600}>Articles inclus dans l’offre</Typography>
              {offerItems.map((offerItem, index) => (
                <Box key={index} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                  <FormControl fullWidth size="small">
                    <InputLabel>Article</InputLabel>
                    <Select
                      value={offerItem.variantId}
                      label="Article"
                      disabled={!offerInvoiceId}
                      onChange={(event) => {
                        const next = [...offerItems];
                        next[index] = { ...next[index], variantId: event.target.value };
                        setOfferItems(next);
                      }}
                      MenuProps={{ PaperProps: { style: { maxHeight: 420 } } }}
                    >
                      {articleCategoryGroupsForInvoice(offerInvoiceId).flatMap((group) => [
                        <ListSubheader key={`offer-group-${group.key}`}>Catégorie : {group.label}</ListSubheader>,
                        ...group.items.map(({ product, variant }) => (
                          <MenuItem key={variant.id} value={variant.id}>
                            {`${product.name} ${variant.size} ${variant.color}`.trim()} — {variant.price.toLocaleString('fr-FR')} Ar (stock facture : {invoiceStock(offerInvoiceId, variant.id)})
                          </MenuItem>
                        )),
                      ])}
                    </Select>
                  </FormControl>
                  <TextField
                    label="Qté"
                    type="number"
                    size="small"
                    value={offerItem.quantity}
                    onChange={(event) => {
                      const next = [...offerItems];
                      next[index] = { ...next[index], quantity: Math.max(1, Math.floor(Number(event.target.value) || 1)) };
                      setOfferItems(next);
                    }}
                    inputProps={{ min: 1, step: 1 }}
                    sx={{ width: 100 }}
                  />
                  {offerItems.length > 1 && (
                    <IconButton color="error" onClick={() => setOfferItems(offerItems.filter((_, itemIndex) => itemIndex !== index))}>
                      <Delete />
                    </IconButton>
                  )}
                </Box>
              ))}
              <Button
                startIcon={<Add />}
                size="small"
                variant="outlined"
                onClick={() => setOfferItems([...offerItems, { variantId: '', quantity: 1 }])}
                disabled={!offerInvoiceId}
                sx={{ alignSelf: 'flex-start' }}
              >
                Ajouter un article
              </Button>
              <TextField
                label="Remise sur le total (Ar)"
                type="number"
                value={offerDiscount}
                onChange={(event) => setOfferDiscount(Math.max(0, Number(event.target.value) || 0))}
                inputProps={{ min: 0, max: offerFormSubtotal, step: 100 }}
                fullWidth
              />
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', bgcolor: 'action.hover', borderRadius: 1, p: 1.5 }}>
                <Typography variant="body2">Sous-total : {offerFormSubtotal.toLocaleString('fr-FR')} Ar</Typography>
                <Typography variant="subtitle2" fontWeight={700}>Total offre : {Math.max(0, offerFormSubtotal - offerDiscount).toLocaleString('fr-FR')} Ar</Typography>
              </Box>
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOfferDialogOpen(false)} disabled={isSavingOffer}>Annuler</Button>
            <Button
              onClick={handleSaveSpecialOffer}
              variant="contained"
              disabled={isSavingOffer || offerFormSubtotal <= 0}
              startIcon={isSavingOffer ? <CircularProgress size={18} color="inherit" /> : <LocalOffer />}
            >
              {isSavingOffer ? 'Enregistrement...' : 'Enregistrer l’offre'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Start Session Dialog */}
        <Dialog open={startDialogOpen} onClose={() => setStartDialogOpen(false)}>
          <DialogTitle>Démarrer une nouvelle session Live</DialogTitle>
          <DialogContent>
            <Typography>
              Le titre sera généré automatiquement pour aujourd&apos;hui.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setStartDialogOpen(false)}>Annuler</Button>
            <Button onClick={handleStartSession} variant="contained">Commencer</Button>
          </DialogActions>
        </Dialog>

        {/* End Session Dialog */}
        <Dialog open={endDialogOpen} onClose={() => setEndDialogOpen(false)}>
          <DialogTitle>Terminer la session Live ?</DialogTitle>
          <DialogContent>
            <Typography>
              Voulez-vous vraiment terminer cette session ? <br />
              Cela arrêtera le compteur et clôturera les statistiques de cette session.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setEndDialogOpen(false)}>Annuler</Button>
            <Button onClick={handleEndSession} variant="contained" color="error">Terminer le Live</Button>
          </DialogActions>
        </Dialog>

        {/* Delete Order Confirmation Dialog */}
        <Dialog open={deleteOrderOpen} onClose={() => setDeleteOrderOpen(false)}>
          <DialogTitle>Supprimer la commande ?</DialogTitle>
          <DialogContent>
            <Typography>
              Êtes-vous sûr de vouloir supprimer cette commande de <b>{orderToDelete?.clientName}</b> ? <br />
              Montant : <b>{orderToDelete?.totalAmount.toLocaleString('fr-FR')} Ar</b>
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteOrderOpen(false)}>Annuler</Button>
            <Button onClick={handleDeleteOrder} variant="contained" color="error">Supprimer</Button>
          </DialogActions>
        </Dialog>

        {/* View Session Details Dialog */}
        <Dialog open={!!viewSessionDetails} onClose={() => setViewSessionDetails(null)} maxWidth="md" fullWidth>
          <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Box>
              Détails de la session : {viewSessionDetails?.title}
              <Typography variant="caption" display="block" color="text.secondary">
                {viewSessionDetails && new Date(viewSessionDetails.startedAt).toLocaleDateString('fr-FR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </Typography>
            </Box>
            <Box sx={{ display: 'flex', gap: 1 }}>
              <Button 
                variant="outlined" 
                startIcon={isExportingJson ? <CircularProgress size={20} /> : <Download />} 
                onClick={handleExportJson}
                disabled={isExportingZip || isExportingPdf || isExportingJson || groupedViewOrders.length === 0}
              >
                {isExportingJson ? 'Génération JSON...' : 'JSON Mobile'}
              </Button>
              <Button 
                variant="outlined" 
                startIcon={isExportingZip ? <CircularProgress size={20} /> : <Download />} 
                onClick={handleExportZip}
                disabled={isExportingZip || isExportingPdf || isExportingJson || groupedViewOrders.length === 0}
              >
                {isExportingZip ? 'Génération ZIP...' : 'ZIP (Images)'}
              </Button>
              <Button 
                variant="contained" 
                startIcon={isExportingPdf ? <CircularProgress size={20} color="inherit" /> : <PictureAsPdf />} 
                onClick={handleExportPdf}
                disabled={isExportingZip || isExportingPdf || isExportingJson || groupedViewOrders.length === 0}
              >
                {isExportingPdf ? 'Génération PDF...' : 'PDF (A4)'}
              </Button>
            </Box>
          </DialogTitle>
          <DialogContent dividers>
            {viewSessionLoading ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}><CircularProgress /></Box>
            ) : (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {groupedViewOrders.length === 0 ? (
                  <Typography align="center" color="text.secondary" sx={{ py: 4 }}>Aucune commande dans cette session</Typography>
                ) : (
                  groupedViewOrders.map((group) => (
                    <Card key={group.key} variant="outlined" sx={{ mb: 2 }}>
                      <Box 
                        ref={(el: HTMLDivElement | null) => { receiptRefs.current[group.key] = el; }} 
                        sx={{
                          p: 3,
                          bgcolor: receiptTemplate === 'pink-invoice' ? '#FFF8FC' : 'background.paper',
                          background: receiptTemplate === 'pink-invoice'
                            ? `radial-gradient(circle at top left, ${receiptAccent}22 0%, ${receiptAccent}12 35%, #FFFFFF 70%)`
                            : undefined,
                          width: (isExportingZip || isExportingPdf || isExportingJson) ? '340px' : 'auto',
                          minHeight: (isExportingZip || isExportingPdf || isExportingJson) ? '491px' : 'auto',
                          margin: '0 auto',
                          border: receiptTemplate === 'pink-invoice' ? '1px solid' : 'none',
                          borderColor: receiptTemplate === 'pink-invoice' ? `${receiptAccent}55` : 'transparent',
                          borderRadius: receiptTemplate === 'pink-invoice' ? 1.5 : 0,
                        }}
                      >
                        {/* Company Header */}
                        <Box sx={{ textAlign: 'center', mb: 2, bgcolor: receiptStyle.headerBg, color: receiptStyle.headerText, borderRadius: 1, py: 1 }}>
                          <Typography variant="h5" fontWeight={800} sx={{ textTransform: 'uppercase', letterSpacing: 1, color: receiptStyle.headerText }}>
                            {companyName}
                          </Typography>
                          <Typography variant="body2" sx={{ color: receiptStyle.headerText, opacity: 0.92 }}>
                            Live du {viewSessionDetails && new Date(viewSessionDetails.startedAt).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })}
                          </Typography>
                        </Box>

                        {/* Client Info */}
                        <Box sx={{ mb: 2 }}>
                          {(receiptTemplate === 'delivery-sheet' || receiptTemplate === 'pink-invoice') ? (
                            <Typography variant="subtitle1" fontWeight={700}>
                              Client: {group.clientName}
                            </Typography>
                          ) : (
                          <Typography variant="subtitle1" fontWeight={700}>
                            Client N°{group.clientNumber}: {group.clientName}
                          </Typography>
                          )}
                          {group.clientFacebook && (
                            <Typography variant="body2" color="text.secondary">
                              Facebook: {group.clientFacebook}
                            </Typography>
                          )}
                          <Typography variant="body2" color="text.secondary">
                            Contact: {group.clientPhone || ''}
                          </Typography>
                          <Typography variant="body2" color="text.secondary">
                            Lieux de livraison: {group.shippingAddress || ''}
                          </Typography>
                          {(receiptTemplate === 'delivery-sheet' || receiptTemplate === 'pink-invoice') && (
                            <>
                              <Typography variant="body2" color="text.secondary">
                                Mode de paiement: {Array.from(new Set(group.orders.map((o) => o.paymentMethod).filter(Boolean))).map((method) => {
                                  if (method === 'mvola') return 'MVola';
                                  if (method === 'orange_money') return 'Orange Money';
                                  if (method === 'airtel_money') return 'Airtel Money';
                                  if (method === 'espece') return 'Espèce';
                                  return String(method);
                                }).join(', ') || '-'}
                              </Typography>
                              <Typography variant="body2" color="text.secondary">
                                Livreur: {Array.from(new Set(group.orders.map((o) => o.deliveryPerson?.trim().toUpperCase()).filter((value) => Boolean(value)))).join(', ') || '-'}
                              </Typography>
                            </>
                          )}
                        </Box>

                        {/* Order Table */}
                        <TableContainer component={Box} sx={{ border: 1, borderColor: receiptStyle.borderColor, borderRadius: 1, mb: 2 }}>
                          <Table size="small" sx={{ tableLayout: 'fixed' }}>
                            <TableHead>
                              <TableRow sx={{ bgcolor: receiptStyle.tableHeaderBg }}>
                                <TableCell sx={{ color: receiptStyle.tableHeaderText, fontWeight: 'bold', fontSize: '0.7rem', p: 0.5 }}>Articles</TableCell>
                                <TableCell align="center" sx={{ color: receiptStyle.tableHeaderText, fontWeight: 'bold', width: '30px', fontSize: '0.7rem', p: 0.5 }}>Qté</TableCell>
                                <TableCell align="right" sx={{ color: receiptStyle.tableHeaderText, fontWeight: 'bold', width: '65px', fontSize: '0.7rem', p: 0.5 }}>P.U</TableCell>
                                <TableCell align="right" sx={{ color: receiptStyle.tableHeaderText, fontWeight: 'bold', width: '75px', fontSize: '0.7rem', p: 0.5 }}>Total</TableCell>
                                {!(isExportingZip || isExportingPdf || isExportingJson) && (
                                  <TableCell align="center" sx={{ color: receiptStyle.tableHeaderText, fontWeight: 'bold', width: '60px', fontSize: '0.7rem', p: 0.5 }}>Actions</TableCell>
                                )}
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {group.orders.map((order) => (
                                <Fragment key={order.id}>
                                  {order.items?.map((item, idx) => (
                                    <TableRow key={item.id} sx={{ bgcolor: idx % 2 === 0 ? 'background.paper' : receiptStyle.rowAltBg }}>
                                      <TableCell sx={{ borderRight: 1, borderColor: receiptStyle.borderColor, fontSize: '0.7rem', p: 0.5, wordBreak: 'break-word' }}>
                                        <Box sx={{ display: 'block', lineHeight: 1.2 }}>
                                          {item.productName} <span style={{opacity: 0.7, fontSize: '0.65rem'}}>({item.variantSize} {item.variantColor})</span>
                                        </Box>
                                      </TableCell>
                                      <TableCell align="center" sx={{ borderRight: 1, borderColor: receiptStyle.borderColor, fontWeight: 'bold', fontSize: '0.75rem', p: 0.5 }}>
                                        {item.quantity}
                                      </TableCell>
                                      <TableCell align="right" sx={{ borderRight: 1, borderColor: receiptStyle.borderColor, fontSize: '0.7rem', p: 0.5, whiteSpace: 'nowrap' }}>
                                        {item.unitPrice.toLocaleString('fr-FR')}
                                      </TableCell>
                                      <TableCell align="right" sx={{ borderRight: !(isExportingZip || isExportingPdf || isExportingJson) ? 1 : 0, borderColor: receiptStyle.borderColor, fontSize: '0.7rem', p: 0.5, whiteSpace: 'nowrap', fontWeight: 'bold' }}>
                                        {(item.unitPrice * item.quantity).toLocaleString('fr-FR')}
                                      </TableCell>
                                      {!(isExportingZip || isExportingPdf || isExportingJson) && (
                                        <TableCell align="center" sx={{ p: 0 }}>
                                          <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                                            <IconButton size="small" color="primary" onClick={() => handleOpenEditOrder(order)} sx={{ p: 0.5 }}>
                                              <Edit sx={{ fontSize: '1rem' }} />
                                            </IconButton>
                                            <IconButton size="small" color="error" onClick={() => confirmDeleteOrder(order)} sx={{ p: 0.5 }}>
                                              <Delete sx={{ fontSize: '1rem' }} />
                                            </IconButton>
                                          </Box>
                                        </TableCell>
                                      )}
                                    </TableRow>
                                  ))}
                                </Fragment>
                              ))}
                            </TableBody>
                          </Table>
                        </TableContainer>

                        {/* Total Footer */}
                        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', borderTop: 2, borderColor: receiptStyle.totalColor, pt: 1 }}>
                          <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 2, mb: 0.5 }}>
                            <Typography variant="body2" color="text.secondary">Sous-total :</Typography>
                            <Typography variant="body1" fontWeight={600}>
                              {group.totalAmount.toLocaleString('fr-FR')} Ar
                            </Typography>
                          </Box>
                          <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 2, mb: 1 }}>
                            <Typography variant="body2" color="text.secondary">Frais de livraison :</Typography>
                            <Typography variant="body1" fontWeight={600}>
                              {DELIVERY_FEE.toLocaleString('fr-FR')} Ar
                            </Typography>
                          </Box>
                          <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 2 }}>
                            <Typography variant="h6" fontWeight={700}>TOTAL À PAYER :</Typography>
                            <Typography variant="h5" fontWeight={800} sx={{ color: receiptStyle.totalColor }}>
                              {(group.totalAmount + DELIVERY_FEE).toLocaleString('fr-FR')} Ar
                            </Typography>
                          </Box>
                        </Box>
                        <Box sx={{ textAlign: 'right', mt: 0.5 }}>
                          <Typography variant="caption" color="text.secondary">
                            ({group.itemCount} articles)
                          </Typography>
                        </Box>
                      </Box>
                    </Card>
                  ))
                )}
              </Box>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setViewSessionDetails(null)}>Fermer</Button>
          </DialogActions>
        </Dialog>

        {/* Edit Order Dialog */}
        <Dialog open={editOrderOpen} onClose={() => setEditOrderOpen(false)} maxWidth="sm" fullWidth>
          <DialogTitle>Modifier la commande de {editingOrder?.clientName}</DialogTitle>
          <DialogContent dividers>
            <Typography variant="subtitle2" fontWeight={600} gutterBottom>Articles</Typography>
            {editOrderItems.map((item, index) => {
              const existingItem = editingOrder?.items?.find((i) => i.productId === item.productId && i.variantId === item.variantId);
              return (
              <Box key={index} sx={{ display: 'flex', gap: 1, mb: 2, alignItems: 'flex-start' }}>
                <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
                  <FormControl fullWidth size="small">
                    <InputLabel>Article</InputLabel>
                    <Select
                      value={item.variantId}
                      label="Article"
                      onChange={(e) => {
                        const nextVariantId = e.target.value;
                        const nextProductId = variantProductMap[nextVariantId] || item.productId;
                        const updated = [...editOrderItems];
                        updated[index] = { ...updated[index], productId: nextProductId, variantId: nextVariantId };
                        setEditOrderItems(updated);
                      }}
                      MenuProps={{ PaperProps: { style: { maxHeight: 420 } } }}
                    >
                      {articleCategoryGroups.flatMap((group) => [
                        <ListSubheader key={`live-edit-group-${group.key}`}>
                          Catégorie : {group.label}
                        </ListSubheader>,
                        ...group.items.map(({ product, variant }) => (
                          <MenuItem key={variant.id} value={variant.id}>
                            {`${product.name} ${variant.size} ${variant.color}`.trim()} — {variant.price.toLocaleString('fr-FR')} MGA (stock: {allowedOutQuantities[variant.id] ?? 0})
                          </MenuItem>
                        )),
                      ])}
                      {!articleCategoryGroups.some((group) => group.items.some(({ variant }) => variant.id === item.variantId)) && item.variantId && (
                        <MenuItem value={item.variantId} disabled>
                          {existingItem ? `${existingItem.productName} ${existingItem.variantSize} ${existingItem.variantColor} (Actuel)` : 'Article indisponible'}
                        </MenuItem>
                      )}
                    </Select>
                  </FormControl>
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {(() => {
                      const hasCodes = item.variantId && variantDetailsMap[item.variantId]?.sku;
                      const usedCodes = variantDetailsMap[item.variantId]?.usedCodes || [];
                      const otherLinesCodes = editOrderItems.filter((_, i) => i !== index && _.variantId === item.variantId).flatMap(_ => _.codes || []);
                      const availableCodes = hasCodes
                          ? variantDetailsMap[item.variantId].sku.split(/\s*\|\|\|\s*|\s*\|\s*/)
                              .map((c: string) => c.trim())
                              .filter((c: string) => Boolean(c) && (!usedCodes.includes(c) || (item.codes || []).includes(c)) && !otherLinesCodes.includes(c))
                          : [];

                      if (availableCodes.length === 0 && hasCodes) {
                        return (
                          <Typography variant="body2" color="error">Tous les codes ont été vendus pour cet article.</Typography>
                        );
                      }

                      if (availableCodes.length === 0) {
                                    return (
                                      <TextField
                                        label="Qté"
                                        type="number"
                                        size="small"
                                        value={item.quantity}
                                        onChange={(e) => {
                                          const updated = [...editOrderItems];
                                          updated[index] = { ...updated[index], quantity: parseInt(e.target.value) || 1 };
                                          setEditOrderItems(updated);
                                        }}
                                        sx={{ width: 120 }}
                                      />
                                    );
                                  }

                                  return (
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                          {(item.codes || []).map((selectedCode, codeIndex) => (
                            <Box key={codeIndex} sx={{ display: 'flex', gap: 1 }}>
                              <FormControl size="small" sx={{ flex: 1 }}>
                                <InputLabel>Code {codeIndex + 1}</InputLabel>
                                <Select
                                  value={selectedCode || ''}
                                  label={`Code ${codeIndex + 1}`}
                                  onChange={(e) => {
                                    const updated = [...editOrderItems];
                                    const newCodes = [...(updated[index].codes || [])];
                                    newCodes[codeIndex] = e.target.value;
                                    updated[index] = { ...updated[index], codes: newCodes };
                                    setEditOrderItems(updated);
                                  }}
                                >
                                  <MenuItem value=""><em>Sélectionner un code...</em></MenuItem>
                                  {availableCodes
                                    .filter((c: string) => c === selectedCode || !(item.codes || []).includes(c))
                                    .map((c: string) => (
                                      <MenuItem key={c} value={c}>{c}</MenuItem>
                                    ))}
                                </Select>
                              </FormControl>
                              <IconButton 
                                color="error" 
                                onClick={() => {
                                  const updated = [...editOrderItems];
                                  const newCodes = (updated[index].codes || []).filter((_, i) => i !== codeIndex);
                                  updated[index] = { ...updated[index], codes: newCodes };
                                  setEditOrderItems(updated);
                                }}
                              >
                                <Delete />
                              </IconButton>
                            </Box>
                          ))}
                          {(item.codes || []).length < availableCodes.length && (
                            <Button 
                              startIcon={<Add />} 
                              size="small" 
                              variant="outlined" 
                              onClick={() => {
                                const updated = [...editOrderItems];
                                updated[index] = { ...updated[index], codes: [...(updated[index].codes || []), ''] };
                                setEditOrderItems(updated);
                              }}
                              sx={{ alignSelf: 'flex-start' }}
                            >
                              Ajouter un code
                            </Button>
                          )}
                        </Box>
                      );
                    })()}
                  </Box>
                </Box>
                {editOrderItems.length > 1 && (
                  <IconButton color="error" onClick={() => setEditOrderItems(editOrderItems.filter((_, i) => i !== index))} sx={{ mt: 1 }}>
                    <Delete fontSize="small" />
                  </IconButton>
                )}
              </Box>
            )})}
            <Button 
              startIcon={<Add />} 
              onClick={() => setEditOrderItems([...editOrderItems, { productId: '', variantId: '', quantity: 1, codes: [] }])} 
              size="small"
            >
              Ajouter un article
            </Button>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setEditOrderOpen(false)}>Annuler</Button>
            <Button 
              onClick={handleUpdateOrder} 
              variant="contained" 
              disabled={isUpdatingOrder}
              startIcon={isUpdatingOrder && <CircularProgress size={20} color="inherit" />}
            >
              {isUpdatingOrder ? 'Mise à jour...' : 'Enregistrer les modifications'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* History Menu */}
        <Menu
          anchorEl={anchorEl}
          open={Boolean(anchorEl)}
          onClose={handleMenuClose}
        >
          <MenuItem onClick={() => { handleViewSession(selectedSession!); handleMenuClose(); }}>
            <Receipt sx={{ mr: 1, fontSize: 20 }} /> Détails
          </MenuItem>
          <MenuItem onClick={() => { handleResumeSession(selectedSession!); handleMenuClose(); }}>
            <PlayArrow sx={{ mr: 1, fontSize: 20 }} /> Continuer ce Live
          </MenuItem>
          <MenuItem onClick={() => { setDeleteSessionDialogOpen(true); handleMenuClose(); }} sx={{ color: 'error.main' }}>
            <Delete sx={{ mr: 1, fontSize: 20 }} /> Supprimer
          </MenuItem>
        </Menu>

        {/* Delete Session Confirmation */}
        <Dialog open={deleteSessionDialogOpen} onClose={() => setDeleteSessionDialogOpen(false)}>
          <DialogTitle>Supprimer la session ?</DialogTitle>
          <DialogContent>
            <Typography>
              Êtes-vous sûr de vouloir supprimer la session <b>{selectedSession?.title}</b> ? <br />
              Cette action est irréversible.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteSessionDialogOpen(false)}>Annuler</Button>
            <Button onClick={handleDeleteSession} variant="contained" color="error">Supprimer</Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Box>
  );
}
