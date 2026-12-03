import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { authApi, getToken, setToken } from "../api/client";

const AuthContext = createContext(null);
const ELEVATED_ROLES = new Set(["SUPER_ADMIN", "CEO", "ADMIN"]);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(getToken()));

  const refreshMe = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      setLoading(false);
      return null;
    }
    setLoading(true);
    try {
      const data = await authApi.me();
      setUser(data.user || null);
      return data.user || null;
    } catch {
      setToken("");
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  const login = useCallback(async (username, password) => {
    const data = await authApi.login(username, password);
    setToken(data.access_token);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(() => {
    setToken("");
    setUser(null);
  }, []);

  const hasPermission = useCallback(
    (permCode) => {
      if (!user) return false;
      const role = (user.account_type || "").toUpperCase();
      if (ELEVATED_ROLES.has(role)) return true;
      const perms = Array.isArray(user.permissions) ? user.permissions : [];
      return perms.includes(permCode);
    },
    [user]
  );

  const value = useMemo(
    () => ({
      user,
      loading,
      isAuthenticated: Boolean(user),
      login,
      logout,
      refreshMe,
      hasPermission,
    }),
    [user, loading, login, logout, refreshMe, hasPermission]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}