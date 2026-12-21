import { useQueryClient } from '@tanstack/react-query';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  apiRequest,
  bumpAuthEpoch,
  refreshAccessToken,
  registerAuthListeners,
  setAccessToken,
  setAppointment,
} from '@/lib/api';
import { AuthPayload, AuthUser, Delegation, RoleAssignment } from '@/types/lms';

interface AuthContextValue {
  user: AuthUser | null;
  assignments: RoleAssignment[];
  delegations: Delegation[];
  permissions: string[];
  activePermissions: string[];
  activeAssignment: RoleAssignment | null;
  setActiveAssignmentId: (id: string) => void;
  isLoading: boolean;
  isDark: boolean;
  toggleDarkMode: () => void;
  hasPermission: (code: string) => boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [assignments, setAssignments] = useState<RoleAssignment[]>([]);
  const [delegations, setDelegations] = useState<Delegation[]>([]);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [activeAssignmentId, setActiveAssignmentIdState] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isDark, setIsDark] = useState<boolean>(() => {
    return localStorage.getItem('lms_nitt_theme') === 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem('lms_nitt_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('lms_nitt_theme', 'light');
    }
  }, [isDark]);

  const toggleDarkMode = useCallback(() => {
    setIsDark((prev) => !prev);
  }, []);

  const applyAuthPayload = useCallback((payload: AuthPayload) => {
    if (payload.accessToken) {
      setAccessToken(payload.accessToken);
    }
    setUser(payload.user);
    setAssignments(payload.assignments);
    setDelegations(payload.delegations);
    setPermissions(payload.permissions);

    const saved = sessionStorage.getItem('lms_nitt_active_role');
    const selected = payload.assignments.find(a => a.id === saved) ??
      payload.assignments.find(a => a.scopeType !== 'PHD_COMMITTEE') ?? payload.assignments[0];
    setAppointment(selected?.id ?? null);
    setActiveAssignmentIdState(selected?.id ?? null);
    if (selected) sessionStorage.setItem('lms_nitt_active_role', selected.id);
  }, []);

  const setActiveAssignmentId = useCallback((id: string) => {
    setAppointment(id);
    queryClient.clear();
    setActiveAssignmentIdState(id);
    sessionStorage.setItem('lms_nitt_active_role', id);
  }, [queryClient]);

  const refreshSession = useCallback(async () => {
    try {
      await refreshAccessToken();
    } finally {
      setIsLoading(false);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const res = await apiRequest<AuthPayload>('/auth/me');
    applyAuthPayload(res.data);
  }, [applyAuthPayload]);

  useEffect(() => {
    registerAuthListeners({
      onRefreshed: (payload) => applyAuthPayload(payload),
      onRefreshFailed: () => {
        queryClient.clear();
        setUser(null);
        setAssignments([]);
        setDelegations([]);
        setPermissions([]);
      },
    });
    return () => registerAuthListeners({});
  }, [applyAuthPayload, queryClient]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiRequest<AuthPayload>(
        '/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        },
        false
      );
      bumpAuthEpoch();
      queryClient.clear();
      applyAuthPayload(res.data);
    },
    [applyAuthPayload, queryClient]
  );

  const logout = useCallback(async () => {
    bumpAuthEpoch();
    try {
      await apiRequest('/auth/logout', { method: 'POST' }, false);
    } catch {
      // Ignore network errors on logout
    } finally {
      setAccessToken(null);
      setAppointment(null);
      queryClient.clear();
      sessionStorage.removeItem('lms_nitt_active_role');
      setUser(null);
      setAssignments([]);
      setDelegations([]);
      setPermissions([]);
      setActiveAssignmentIdState(null);
    }
  }, [queryClient]);

  const activeAssignment = useMemo(() => {
    if (!assignments.length) return null;
    return assignments.find((a) => a.id === activeAssignmentId) ?? assignments[0];
  }, [assignments, activeAssignmentId]);

  const activePermissions = useMemo(() => {
    if (!activeAssignment) return permissions;
    if (activeAssignment.scopeType === 'PHD_COMMITTEE') {
      return activeAssignment.permissions.filter(code =>
        code.startsWith('phd:') || code.startsWith('profile:') || code === 'audit:view_own');
    }
    const set = new Set<string>(activeAssignment.permissions ?? []);
    for (const d of delegations) {
      set.add(d.permissionCode);
    }
    return Array.from(set);
  }, [activeAssignment, delegations, permissions]);

  const hasPermission = useCallback(
    (code: string) => activePermissions.includes(code),
    [activePermissions]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      assignments,
      delegations,
      permissions,
      activePermissions,
      activeAssignment,
      setActiveAssignmentId,
      isLoading,
      isDark,
      toggleDarkMode,
      hasPermission,
      login,
      logout,
      refreshSession,
      refreshProfile,
    }),
    [
      user,
      assignments,
      delegations,
      permissions,
      activePermissions,
      activeAssignment,
      setActiveAssignmentId,
      isLoading,
      isDark,
      toggleDarkMode,
      hasPermission,
      login,
      logout,
      refreshSession,
      refreshProfile,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
