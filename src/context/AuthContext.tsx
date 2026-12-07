'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { User, UserRole } from '../types';
import { api } from '../services/api';

export interface LoginResult {
  requires_2fa?: boolean;
  pre_auth_token?: string;
  methods?: { pin: boolean; face: boolean };
  user_preview?: { name: string; email: string; role: UserRole };
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  permissions: string[];
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  completeTwoFactorLogin: (data: { token: string; user: User; permissions: string[] }) => void;
  refreshUser: () => Promise<void>;
  logout: () => void;
  hasPermission: (permissionName: string) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    const restoreSession = async () => {
      const savedToken = typeof window !== 'undefined' ? localStorage.getItem('spk_token') : null;
      if (savedToken) {
        setToken(savedToken);
        try {
          const res = await api.get('/auth/user');
          if (res.data.success) {
            setUser(res.data.data.user);
            setPermissions(res.data.data.permissions || []);
            localStorage.setItem('spk_user', JSON.stringify(res.data.data.user));
          } else {
            logout();
          }
        } catch {
          logout();
        }
      }
      setIsLoading(false);
    };

    restoreSession();
  }, []);

  const login = async (email: string, password: string): Promise<LoginResult> => {
    setIsLoading(true);
    try {
      const res = await api.post('/auth/login', { email, password });
      if (res.data.success) {
        if (res.data.data.requires_2fa) {
          return {
            requires_2fa: true,
            pre_auth_token: res.data.data.pre_auth_token,
            methods: res.data.data.methods,
            user_preview: res.data.data.user_preview,
          };
        }
        const { token: jwtToken, user: userData, permissions: perms } = res.data.data;
        localStorage.setItem('spk_token', jwtToken);
        localStorage.setItem('spk_user', JSON.stringify(userData));
        setToken(jwtToken);
        setUser(userData);
        setPermissions(perms || []);
      }
      return { requires_2fa: false };
    } finally {
      setIsLoading(false);
    }
  };

  const completeTwoFactorLogin = (data: { token: string; user: User; permissions: string[] }) => {
    localStorage.setItem('spk_token', data.token);
    localStorage.setItem('spk_user', JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
    setPermissions(data.permissions || []);
  };

  const refreshUser = async () => {
    try {
      const res = await api.get('/auth/user');
      if (res.data.success) {
        setUser(res.data.data.user);
        setPermissions(res.data.data.permissions || []);
        localStorage.setItem('spk_user', JSON.stringify(res.data.data.user));
      }
    } catch (err) {
      console.error('Failed to refresh user', err);
    }
  };

  const logout = () => {
    api.post('/auth/logout').catch(() => {});
    if (typeof window !== 'undefined') {
      localStorage.removeItem('spk_token');
      localStorage.removeItem('spk_user');
    }
    setToken(null);
    setUser(null);
    setPermissions([]);
  };

  const hasPermission = (permissionName: string): boolean => {
    if (!user) return false;
    if (user.role === 'petugas_simpin') return true;
    return permissions.includes(permissionName);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        permissions,
        isAuthenticated: !!token && !!user,
        isLoading,
        login,
        completeTwoFactorLogin,
        refreshUser,
        logout,
        hasPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
