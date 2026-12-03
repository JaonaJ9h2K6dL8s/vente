'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface DepartmentStore {
  selectedDepartmentId: string; // 'all' = vue globale (admin)
  setSelectedDepartmentId: (id: string) => void;
}

export const useDepartmentStore = create<DepartmentStore>()(
  persist(
    (set) => ({
      selectedDepartmentId: 'all',
      setSelectedDepartmentId: (id) => set({ selectedDepartmentId: id || 'all' }),
    }),
    {
      name: 'vel-department',
    }
  )
);
