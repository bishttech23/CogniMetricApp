import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut } from 'firebase/auth';
import { auth, googleAuthProvider } from './firebase';

export interface AuthUser {
  id: number;
  uid: string;
  email: string;
  emailVerified: boolean;
  status: string;
  authProvider: string;
  fullName: string;
  isAdmin: boolean;
  adminRole: string | null;
}

export interface UserProfile {
  fullName: string;
  birthYear: number | null;
  country: string | null;
  preferredCurrency: 'USD' | 'EUR' | 'GBP' | 'INR';
  privacyCertificateDisplay: 'full' | 'initials' | 'anonymous';
  marketingConsent: boolean;
  analyticsConsent: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  profile: UserProfile | null;
  isPremium: boolean;
  loading: boolean;
  getToken: () => Promise<string | null>;
  apiFetch: <T = unknown>(url: string, init?: RequestInit) => Promise<T>;
  signInWithGoogle: () => Promise<AuthUser>;
  signInWithEmail: (email: string, password: string) => Promise<AuthUser>;
  registerWithEmail: (payload: {
    email: string;
    password: string;
    fullName: string;
    birthYear?: number;
    country?: string;
  }) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isPremium, setIsPremium] = useState(false);
  const [loading, setLoading] = useState(true);

  // Store email-auth bearer token strictly in memory (never localStorage)
  const customTokenRef = useRef<string | null>(null);

  const getToken = useCallback(async (): Promise<string | null> => {
    if (customTokenRef.current) {
      return customTokenRef.current;
    }
    if (auth.currentUser) {
      try {
        return await auth.currentUser.getIdToken();
      } catch {
        return null;
      }
    }
    return null;
  }, []);

  const apiFetch = useCallback(
    async <T = unknown,>(url: string, init?: RequestInit): Promise<T> => {
      const token = await getToken();
      const headers = new Headers(init?.headers || {});
      if (token && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(url, { ...init, headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = (data as { error?: string }).error || `Request failed (${res.status})`;
        const err = new Error(msg) as Error & { status?: number; payload?: unknown };
        err.status = res.status;
        err.payload = data;
        throw err;
      }
      return data as T;
    },
    [getToken]
  );

  const refreshSession = useCallback(async () => {
    const token = await getToken();
    if (!token) {
      setUser(null);
      setProfile(null);
      setIsPremium(false);
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch<{
        user: AuthUser;
        profile: UserProfile | null;
        isPremium: boolean;
      }>('/api/auth/me');
      setUser(data.user);
      setProfile(data.profile);
      setIsPremium(data.isPremium);
    } catch {
      customTokenRef.current = null;
      setUser(null);
      setProfile(null);
      setIsPremium(false);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, getToken]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        customTokenRef.current = null;
        await refreshSession();
      } else if (!customTokenRef.current) {
        setUser(null);
        setProfile(null);
        setIsPremium(false);
        setLoading(false);
      }
    });
    return () => unsub();
  }, [refreshSession]);

  const signInWithGoogle = useCallback(async () => {
    customTokenRef.current = null;
    await signInWithPopup(auth, googleAuthProvider);
    const data = await apiFetch<{
      user: AuthUser;
      profile: UserProfile | null;
      isPremium: boolean;
    }>('/api/auth/me');
    setUser(data.user);
    setProfile(data.profile);
    setIsPremium(data.isPremium);
    return data.user;
  }, [apiFetch]);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Sign-in failed.');
    customTokenRef.current = data.token;
    setUser(data.user);
    await refreshSession();
    return data.user as AuthUser;
  }, [refreshSession]);

  const registerWithEmail = useCallback(
    async (payload: {
      email: string;
      password: string;
      fullName: string;
      birthYear?: number;
      country?: string;
    }) => {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration failed.');
      customTokenRef.current = data.token;
      setUser(data.user);
      await refreshSession();
      return data.user as AuthUser;
    },
    [refreshSession]
  );

  const logout = useCallback(async () => {
    customTokenRef.current = null;
    try {
      await firebaseSignOut(auth);
    } catch {
      // Ignore if not signed in via Firebase
    }
    setUser(null);
    setProfile(null);
    setIsPremium(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        isPremium,
        loading,
        getToken,
        apiFetch,
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
