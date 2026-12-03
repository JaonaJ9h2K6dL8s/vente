'use client';

import type { User, UserRole, Enterprise } from '@/types';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface AuthStore {
  user: User | null;
  enterprises: Enterprise[];
  isAuthenticated: boolean;
  hasHydrated: boolean;
  selectedUserId: string | null;
  dataLoadingCount: number;
  lastDataError: string | null;
  login: (user: User) => void;
  logout: () => void;
  setEnterprises: (enterprises: Enterprise[]) => void;
  setSelectedUserId: (userId: string) => void;
  hasRole: (role: UserRole) => boolean;
  startDataLoading: () => void;
  endDataLoading: () => void;
  setDataError: (message: string | null) => void;
  finishHydration: () => void;
}

export const useAuthStore = create<AuthStore>()(
  persist(
    (set, get) => ({
      user: null,
      enterprises: [],
      isAuthenticated: false,
      hasHydrated: false,
      selectedUserId: null,
      dataLoadingCount: 0,
      lastDataError: null,
      login: (user) => set({ user, isAuthenticated: true }),
      logout: () => set({ user: null, enterprises: [], isAuthenticated: false, selectedUserId: null }),
      setEnterprises: (enterprises) => set({ enterprises }),
      setSelectedUserId: (userId) => set({ selectedUserId: userId }),
      hasRole: (role) => get().user?.role === role,
      startDataLoading: () => set((state) => ({ dataLoadingCount: state.dataLoadingCount + 1 })),
      endDataLoading: () => set((state) => ({ dataLoadingCount: Math.max(0, state.dataLoadingCount - 1) })),
      setDataError: (message) => set({ lastDataError: message }),
      finishHydration: () => set((state) => {
        const patch: Partial<AuthStore> = { hasHydrated: true, dataLoadingCount: 0, lastDataError: null };
        if (state.user?.id) {
          // If we have an enterprise selected, keep it. Otherwise default to the first enterprise or user id
          if (!state.selectedUserId || (state.enterprises.length > 0 && !state.enterprises.find(e => e.id === state.selectedUserId))) {
            patch.selectedUserId = state.enterprises.length > 0 ? state.enterprises[0].id : state.user.id;
          }
        } else if (state.selectedUserId && !state.user) {
          patch.selectedUserId = null;
          patch.isAuthenticated = false;
        }
        return patch;
      }),
    }),
    {
      name: 'vel-auth',
      partialize: (state) => ({
        user: state.user,
        enterprises: state.enterprises,
        isAuthenticated: state.isAuthenticated,
        selectedUserId: state.selectedUserId,
      }),
      onRehydrateStorage: () => (state) => {
        try {
          state?.finishHydration();
        } catch {
          // Ignore: handled by onFinishHydration below
        }
      },
    }
  )
);

// Sync-storage rehydration runs during create(), before `useAuthStore` is
// assigned (TDZ) — the onRehydrateStorage callback above may therefore never
// apply its patch. Register post-creation listeners to guarantee hasHydrated
// is set once rehydration finishes. (Client only: on the server, zustand
// skips persist entirely and does not attach `api.persist`.)
if (typeof window !== 'undefined') {
  const applyHydrationPatch = () => useAuthStore.getState().finishHydration();
  useAuthStore.persist.onFinishHydration(applyHydrationPatch);
  if (useAuthStore.persist.hasHydrated()) {
    applyHydrationPatch();
  }
  (window as unknown as { __authStore: typeof useAuthStore }).__authStore = useAuthStore;
}
