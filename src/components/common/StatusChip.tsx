'use client';

import type { OrderStatus } from '@/types';
import { Chip } from '@mui/material';

export const statusLabels: Record<OrderStatus, string> = {
  confirmed: 'Confirmée',
  pending: 'En attente',
  pending_unpaid: 'En attente non payer',
  shipping: 'En cours de livraison',
  paid: 'Payée',
  delivered: 'Livrée',
  cancelled: 'Annulée',
};

const statusColors = {
  confirmed: 'info',
  pending: 'success',
  pending_unpaid: 'warning',
  shipping: 'info',
  paid: 'success',
  delivered: 'success',
  cancelled: 'default',
} as const;

export default function StatusChip({ status }: { status: OrderStatus }) {
  return <Chip label={statusLabels[status] || status} size="small" color={statusColors[status] || 'default'} />;
}
