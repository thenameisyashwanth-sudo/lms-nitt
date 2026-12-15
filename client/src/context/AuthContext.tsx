import { useQueryClient } from '@tanstack/react-query';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  apiRequest,
  bumpAuthEpoch,
  refreshAccessToken,
  registerAuthListeners,
  setActiveRoleAssignmentId,
  setAccessToken,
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
    const selectedAssignment =
      payload.assignments.find((assignment) => assignment.id === saved) ??
      payload.assignments[0] ??
      null;
    const selectedId = selectedAssignment?.id ?? null;
    setActiveAssignmentIdState(selectedId);
    setActiveRoleAssignmentId(selectedId);
    if (selectedId) sessionStorage.setItem('lms_nitt_active_role', selectedId);
    else sessionStorage.removeItem('lms_nitt_active_role');
  }, []);

  const setActiveAssignmentId = useCallback((id: string) => {
    if (!assignments.some((assignment) => assignment.id === id)) return;
    queryClient.clear();
    setActiveAssignmentIdState(id);
    setActiveRoleAssignmentId(id);
    sessionStorage.setItem('lms_nitt_active_role', id);
  }, [assignments, queryClient]);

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
        setActiveRoleAssignmentId(null);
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
      setActiveRoleAssignmentId(null);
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
