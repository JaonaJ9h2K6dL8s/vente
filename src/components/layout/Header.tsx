'use client';

import { flattenMenuItems, menuSections } from '@/components/layout/Sidebar';
import { useAuthStore } from '@/stores/authStore';
import { useDepartmentStore } from '@/stores/departmentStore';
import { useThemeStore, type ThemeColor, type ReceiptTemplate } from '@/stores/themeStore';
import type { Enterprise } from '@/types';
import { DarkModeOutlined, Fullscreen, LightModeOutlined, Menu, Search, ApartmentOutlined } from '@mui/icons-material';
import { AppBar, Autocomplete, Box, CircularProgress, FormControl, IconButton, InputLabel, MenuItem, Select, TextField, Toolbar, Tooltip, Typography } from '@mui/material';
import { useRouter } from 'next/navigation';
import { memo, useEffect, useMemo, useState } from 'react';

interface HeaderDepartment { id: string; name: string; activity: string }
interface HeaderProps { title: string; subtitle?: string }

export default memo(function Header({ title, subtitle }: HeaderProps) {
  const { mode, toggleTheme, setCompany, setAccentColor, setReceiptTemplate, setReceiptAccentColor } = useThemeStore();
  const { user, enterprises, setEnterprises, selectedUserId, setSelectedUserId, dataLoadingCount, lastDataError } = useAuthStore();
  const { selectedDepartmentId, setSelectedDepartmentId } = useDepartmentStore();
  const [departments, setDepartments] = useState<HeaderDepartment[]>([]);
  const router = useRouter();

  useEffect(() => {
    if (!selectedUserId) return;
    const controller = new AbortController();
    fetch(`/api/order-form?userId=${encodeURIComponent(selectedUserId)}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : { departments: [] })
      .then((data) => setDepartments(data.departments || []))
      .catch(() => {});
    return () => controller.abort();
  }, [selectedUserId]);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    fetch(`/api/enterprises?ownerId=${encodeURIComponent(user.id)}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const data = await response.json();
        const fetched: Enterprise[] = data.enterprises || [];
        setEnterprises(fetched);
        const active = fetched.find((enterprise) => enterprise.id === selectedUserId) || fetched[0];
        if (!active) return;
        if (active.id !== selectedUserId) setSelectedUserId(active.id);
        setCompany({ name: active.name, subtitle: active.description || '', logoUrl: active.logoUrl || null });
        if (active.themeColor) setAccentColor(active.themeColor as ThemeColor);
        if (active.receiptTemplate) setReceiptTemplate(active.receiptTemplate as ReceiptTemplate);
        if (active.receiptAccentColor) setReceiptAccentColor(active.receiptAccentColor);
      })
      .catch((error) => { if (error.name !== 'AbortError') console.error('Chargement des entreprises impossible', error); });
    return () => controller.abort();
  }, [user, selectedUserId, setEnterprises, setSelectedUserId, setCompany, setAccentColor, setReceiptTemplate, setReceiptAccentColor]);

  const searchOptions = useMemo(() => [
    ...flattenMenuItems(menuSections),
    ...departments.map((department) => ({ title: `${department.name} — ${department.activity}`, path: `/departements/${department.id}` })),
  ], [departments]);

  const handleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch (error) {
      console.warn('Plein écran indisponible', error);
    }
  };

  return (
    <AppBar className="workspace-header" position="sticky" elevation={0} sx={{ bgcolor: 'background.default', color: 'text.primary', boxShadow: 'none' }}>
      <Toolbar sx={{ px: { xs: 2, md: 3.5 }, py: 2, gap: 1.5, flexWrap: 'wrap', minHeight: 88 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flex: '1 1 220px', minWidth: 0 }}>
          <IconButton aria-label="Ouvrir la navigation" onClick={() => window.dispatchEvent(new Event('altenia:toggle-navigation'))} sx={{ display: { xs: 'inline-flex', lg: 'none' } }}><Menu /></IconButton>
          <Box sx={{ minWidth: 0 }}>
            <Typography component="h1" variant="h5" sx={{ lineHeight: 1.35 }}>{title}</Typography>
            {subtitle && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: .4 }}>{subtitle}</Typography>}
          </Box>
        </Box>
        <Autocomplete
          options={searchOptions}
          getOptionLabel={(option) => option.title}
          value={null}
          onChange={(_, option) => { if (option?.path) router.push(option.path); }}
          noOptionsText="Aucune page trouvée"
          size="small"
          sx={{ width: 190, display: { xs: 'none', xl: 'block' } }}
          renderInput={(params) => <TextField {...params} placeholder="Aller à une page…" slotProps={{ input: { ...params.InputProps, startAdornment: <Search sx={{ fontSize: 18, color: 'text.secondary', mr: .5 }} /> }, htmlInput: { ...params.inputProps, 'aria-label': 'Rechercher une page' } }} />}
        />
        <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap' }}>
          <FormControl size="small" sx={{ width: { xs: 140, sm: 160 } }}>
            <InputLabel id="workspace-enterprise-label">Entreprise</InputLabel>
            <Select
              labelId="workspace-enterprise-label"
              label="Entreprise"
              value={enterprises.some((enterprise) => enterprise.id === selectedUserId) ? selectedUserId : ''}
              onChange={(event) => {
                const value = String(event.target.value);
                if (value === 'NEW') { router.push('/enterprises/new'); return; }
                const enterprise = enterprises.find((entry) => entry.id === value);
                if (enterprise) {
                  setCompany({ name: enterprise.name, subtitle: enterprise.description || '', logoUrl: enterprise.logoUrl || null });
                  if (enterprise.themeColor) setAccentColor(enterprise.themeColor as ThemeColor);
                  if (enterprise.receiptTemplate) setReceiptTemplate(enterprise.receiptTemplate as ReceiptTemplate);
                  if (enterprise.receiptAccentColor) setReceiptAccentColor(enterprise.receiptAccentColor);
                }
                setSelectedUserId(value);
                setSelectedDepartmentId('all');
                window.location.reload();
              }}
            >
              {enterprises.map((enterprise) => <MenuItem key={enterprise.id} value={enterprise.id}>{enterprise.name}</MenuItem>)}
              <MenuItem value="NEW" sx={{ color: 'primary.main', fontWeight: 700 }}>+ Nouvelle entreprise</MenuItem>
            </Select>
          </FormControl>
          {departments.length > 0 && <FormControl size="small" sx={{ width: { xs: 155, sm: 185 } }}>
            <InputLabel id="workspace-department-label">Département</InputLabel>
            <Select labelId="workspace-department-label" label="Département" value={selectedDepartmentId || 'all'} onChange={(event) => setSelectedDepartmentId(String(event.target.value))} startAdornment={<ApartmentOutlined sx={{ fontSize: 17, mr: .5, color: 'text.secondary' }} />}>
              <MenuItem value="all">Tous les départements</MenuItem>
              {departments.map((department) => <MenuItem key={department.id} value={department.id}>{department.activity ? `${department.name} — ${department.activity}` : department.name}</MenuItem>)}
            </Select>
          </FormControl>}
          <Tooltip title={mode === 'light' ? 'Mode sombre' : 'Mode clair'}><IconButton aria-label={mode === 'light' ? 'Mode sombre' : 'Mode clair'} size="small" onClick={toggleTheme}>{mode === 'light' ? <DarkModeOutlined sx={{ fontSize: 19 }} /> : <LightModeOutlined sx={{ fontSize: 19 }} />}</IconButton></Tooltip>
          <Tooltip title="Plein écran"><IconButton aria-label="Plein écran" size="small" onClick={handleFullscreen}><Fullscreen sx={{ fontSize: 21 }} /></IconButton></Tooltip>
        </Box>
        {dataLoadingCount > 0 && <CircularProgress aria-label="Chargement des données" size={16} />}
        {lastDataError && <Tooltip title={lastDataError}><Typography role="status" variant="caption" color="error.main">Erreur données</Typography></Tooltip>}
      </Toolbar>
    </AppBar>
  );
});
