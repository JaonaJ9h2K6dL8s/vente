'use client';

import { useAuthStore } from '@/stores/authStore';
import { useThemeStore } from '@/stores/themeStore';
import { Apartment, Insights, Assessment, DashboardOutlined, ExpandLess, ExpandMore, FiberManualRecord, History, Inventory2Outlined, LocalMallOutlined, LiveTv, Logout, ReceiptLongOutlined, ShoppingBagOutlined, PeopleOutline, Search, SettingsOutlined, StorefrontOutlined, Close } from '@mui/icons-material';
import { Avatar, Box, Drawer, IconButton, InputBase, List, ListItemButton, ListItemIcon, ListItemText, Tooltip, Typography, useMediaQuery, useTheme } from '@mui/material';
import { usePathname, useRouter } from 'next/navigation';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';

const DRAWER_WIDTH = 244;

export interface MenuItem {
  title: string;
  path?: string;
  icon?: React.ReactNode;
  children?: MenuItem[];
}

export const menuSections: MenuItem[] = [
  { title: 'Tableau de bord', path: '/dashboard', icon: <DashboardOutlined /> },
  { title: 'Vente', icon: <ShoppingBagOutlined />, children: [
    { title: 'Vente en live', path: '/live', icon: <LiveTv /> },
    { title: 'Commande', path: '/orders', icon: <LocalMallOutlined /> },
    { title: 'Clients', path: '/clients', icon: <PeopleOutline /> },
    { title: 'Récapitulation client', path: '/sales/client-recap', icon: <PeopleOutline /> },
  ] },
  { title: 'Bon de commande', path: '/bon-de-commande', icon: <ReceiptLongOutlined /> },
  { title: 'Stock', icon: <Inventory2Outlined />, children: [
    { title: 'Stock actif', path: '/stock', icon: <Inventory2Outlined /> },
    { title: 'Archive', path: '/stock/archive', icon: <History /> },
  ] },
  { title: 'Rapports', icon: <Assessment />, children: [
    { title: 'Bénéfice', path: '/profit', icon: <Assessment /> },
    { title: 'Analyser vente', path: '/sales/analyse', icon: <Insights /> },
    { title: 'Statistique de livraison journalière', path: '/sales/delivery-daily' },
    { title: 'Argent entrant', path: '/reports/cash-entries' },
  ] },
  { title: 'Historique', path: '/history', icon: <History /> },
  { title: 'Paramètres', path: '/settings', icon: <SettingsOutlined /> },
];

export const flattenMenuItems = (items: MenuItem[]): MenuItem[] => items.flatMap((item) => [
  ...(item.path ? [{ ...item, children: undefined }] : []),
  ...flattenMenuItems(item.children || []),
]);

interface SidebarDepartment { id: string; name: string; activity: string }

export default memo(function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('lg'));
  const { user, logout, selectedUserId } = useAuthStore();
  const { company } = useThemeStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  const [departments, setDepartments] = useState<SidebarDepartment[]>([]);

  useEffect(() => {
    const toggle = () => setMobileOpen((open) => !open);
    window.addEventListener('altenia:toggle-navigation', toggle);
    return () => window.removeEventListener('altenia:toggle-navigation', toggle);
  }, []);

  useEffect(() => {
    if (!selectedUserId) return;
    const controller = new AbortController();
    fetch(`/api/order-form?userId=${encodeURIComponent(selectedUserId)}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : { departments: [] })
      .then((data) => setDepartments(data.departments || []))
      .catch(() => {});
    return () => controller.abort();
  }, [selectedUserId, pathname]);

  const isItemActive = useCallback((item: MenuItem): boolean => item.children?.length
    ? item.children.some(isItemActive)
    : pathname === item.path, [pathname]);

  const allMenuItems = useMemo(() => {
    const items = [...menuSections];
    if (departments.length) items.splice(3, 0, {
      title: 'Départements', icon: <Apartment />,
      children: departments.map((department) => ({
        title: department.activity ? `${department.name} — ${department.activity}` : department.name,
        path: `/departements/${department.id}`, icon: <Apartment />,
      })),
    });
    return items;
  }, [departments]);

  useEffect(() => {
    setMobileOpen(false);
    setOpenSections((previous) => {
      const next = { ...previous };
      allMenuItems.forEach((item) => {
        if (item.children?.length && isItemActive(item)) next[item.title] = true;
      });
      return next;
    });
  }, [pathname, allMenuItems, isItemActive]);

  const filteredMenuItems = useMemo(() => {
    const query = menuSearch.trim().toLocaleLowerCase('fr');
    const filter = (items: MenuItem[]): MenuItem[] => items.flatMap((item) => {
      if (item.title.toLocaleLowerCase('fr').includes(query)) return [item];
      const children = filter(item.children || []);
      return children.length ? [{ ...item, children }] : [];
    });
    return query ? filter(allMenuItems) : allMenuItems;
  }, [menuSearch, allMenuItems]);

  const handleLogout = () => {
    sessionStorage.setItem('vel-skip-autologin', '1');
    logout();
    router.push('/login');
  };

  const renderItem = (item: MenuItem, level = 0): React.ReactNode => {
    const hasChildren = Boolean(item.children?.length);
    const active = isItemActive(item);
    const open = Boolean(openSections[item.title] || menuSearch);
    return (
      <Box key={item.path || item.title} sx={{ mb: .5 }}>
        <ListItemButton
          aria-current={!hasChildren && active ? 'page' : undefined}
          aria-expanded={hasChildren ? open : undefined}
          selected={!hasChildren && active}
          onClick={() => {
            if (item.path) { router.push(item.path); setMobileOpen(false); }
            if (hasChildren) setOpenSections((previous) => ({ ...previous, [item.title]: !open }));
          }}
          sx={{
            py: level ? .8 : 1.1, px: 1.5, ml: level ? 1 : 0,
            color: active ? 'primary.main' : 'text.secondary',
            '&.Mui-selected': { backgroundColor: 'var(--workspace-tint)', color: 'primary.main' },
            '&.Mui-selected:hover': { backgroundColor: 'var(--workspace-tint)' },
          }}
        >
          <ListItemIcon sx={{ minWidth: level ? 30 : 36, color: 'inherit', '& svg': { fontSize: level ? 17 : 20 } }}>
            {item.icon || <FiberManualRecord sx={{ fontSize: '6px !important' }} />}
          </ListItemIcon>
          <ListItemText primary={item.title} primaryTypographyProps={{ fontSize: level ? '.73rem' : '.8rem', fontWeight: active ? 750 : 600, lineHeight: 1.5 }} />
          {hasChildren && (open ? <ExpandLess sx={{ fontSize: 17 }} /> : <ExpandMore sx={{ fontSize: 17 }} />)}
          {!hasChildren && active && <Box sx={{ width: 5, height: 5, borderRadius: '50%', bgcolor: 'primary.main', ml: 1 }} />}
        </ListItemButton>
        {hasChildren && open && <List disablePadding sx={{ mt: .5 }}>{item.children?.map((child) => renderItem(child, level + 1))}</List>}
      </Box>
    );
  };

  return (
    <Drawer
      className="workspace-sidebar"
      variant={isMobile ? 'temporary' : 'permanent'}
      open={!isMobile || mobileOpen}
      onClose={() => setMobileOpen(false)}
      sx={{ width: isMobile ? 0 : DRAWER_WIDTH, flexShrink: 0, '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box', bgcolor: 'background.paper', border: 'none' } }}
    >
      <Box sx={{ p: 2.5, pb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
          <Avatar src={company.logoUrl || undefined} variant="rounded" sx={{ width: 40, height: 40, bgcolor: 'primary.main', color: 'primary.contrastText', borderRadius: 3 }}>
            <StorefrontOutlined sx={{ fontSize: 22 }} />
          </Avatar>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography fontSize=".9rem" fontWeight={800} noWrap>{company.name || 'ALTENIA'}</Typography>
            <Typography variant="overline" color="text.secondary" sx={{ fontSize: '.52rem', letterSpacing: '.12em' }}>ESPACE DE GESTION</Typography>
          </Box>
          {isMobile && <IconButton aria-label="Fermer la navigation" onClick={() => setMobileOpen(false)} size="small"><Close fontSize="small" /></IconButton>}
        </Box>
      </Box>
      <Box sx={{ px: 2, mb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', bgcolor: 'action.hover', borderRadius: 2.5, px: 1.5, py: .7 }}>
          <Search sx={{ fontSize: 17, mr: 1, color: 'text.secondary' }} />
          <InputBase value={menuSearch} onChange={(event) => setMenuSearch(event.target.value)} placeholder="Trouver une page" inputProps={{ 'aria-label': 'Rechercher dans la navigation' }} sx={{ fontSize: '.74rem', minWidth: 0 }} />
        </Box>
      </Box>
      <Typography variant="overline" color="text.secondary" sx={{ px: 3, mb: 1 }}>Votre espace</Typography>
      <List component="nav" aria-label="Navigation principale" sx={{ px: 1.5, py: 0, flex: 1, overflowY: 'auto' }}>
        {filteredMenuItems.map((item) => renderItem(item))}
        {!filteredMenuItems.length && <Typography variant="caption" color="text.secondary" sx={{ px: 1.5 }}>Aucune page correspondante.</Typography>}
      </List>
      <Box sx={{ mx: 2, mt: 2, p: 1.5, borderRadius: 3, bgcolor: 'action.hover' }}>
        <Typography variant="overline" color="text.secondary" sx={{ fontSize: '.53rem' }}>ALTENIA TECHNOLOGIE</Typography>
        <Typography variant="caption" display="block" color="text.secondary">Chaque vente fait la différence.</Typography>
      </Box>
      <Box sx={{ p: 2, display: 'flex', alignItems: 'center', gap: 1.25 }}>
        <Avatar sx={{ width: 34, height: 34, bgcolor: 'var(--workspace-tint)', color: 'primary.main', fontSize: '.8rem' }}>{user?.username?.charAt(0).toUpperCase() || 'U'}</Avatar>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="body2" fontWeight={750} noWrap>{user?.username || 'Utilisateur'}</Typography>
          <Typography variant="caption" color="text.secondary">{user?.role === 'admin' ? 'Administrateur' : 'Vendeur'}</Typography>
        </Box>
        <Tooltip title="Déconnexion"><IconButton aria-label="Déconnexion" size="small" onClick={handleLogout}><Logout sx={{ fontSize: 18 }} /></IconButton></Tooltip>
      </Box>
    </Drawer>
  );
});
