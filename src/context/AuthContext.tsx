import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import type { AuthUser, UserProfile } from '../types';

interface AuthContextValue {
  user: AuthUser | null;
  profile: UserProfile | null;
  isPremium: boolean;
  loading: boolean;
  signInWithGoogle: () => Promise<AuthUser>;
  loginWithEmail: (email: string, password: string) => Promise<AuthUser>;
  registerWithEmail: (params: {
    email: string;
    password: string;
    fullName: string;
    birthYear?: number;
    country?: string;
  }) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  getAuthToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isPremium, setIsPremium] = useState(false);
  const [loading, setLoading] = useState(true);

  // Kept strictly in React memory — never persisted in localStorage/sessionStorage
  const customTokenRef = useRef<string | null>(null);

  const getAuthToken = useCallback(async (): Promise<string | null> => {
    if (customTokenRef.current) return customTokenRef.current;
    if (auth.currentUser) {
      return auth.currentUser.getIdToken();
    }
    return null;
  }, []);

  const apiFetch = useCallback(
    async (url: string, init: RequestInit = {}): Promise<Response> => {
      const token = await getAuthToken();
      const headers = new Headers(init.headers || {});
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      return fetch(url, { ...init, headers });
    },
    [getAuthToken]
  );

  const syncMe = useCallback(async (tokenOverride?: string) => {
    const token = tokenOverride || (await getAuthToken());
    if (!token) {
      setUser(null);
      setProfile(null);
      setIsPremium(false);
      return null;
    }
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      setUser(null);
      setProfile(null);
      setIsPremium(false);
      return null;
    }
    const data = await res.json();
    setUser(data.user);
    setProfile(data.profile);
    setIsPremium(Boolean(data.isPremium));
    return data.user as AuthUser;
  }, [getAuthToken]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      try {
        if (fbUser && !customTokenRef.current) {
          const idToken = await fbUser.getIdToken();
          await syncMe(idToken);
        } else if (!fbUser && !customTokenRef.current) {
          setUser(null);
          setProfile(null);
          setIsPremium(false);
        }
      } catch (err) {
        console.error('Auth sync error:', err);
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, [syncMe]);

  const signInWithGoogle = useCallback(async () => {
    customTokenRef.current = null;
    const cred = await signInWithPopup(auth, googleAuthProvider);
    const idToken = await cred.user.getIdToken();
    const synced = await syncMe(idToken);
    if (!synced) throw new Error('Unable to verify Google Sign-In session.');
    return synced;
  }, [syncMe]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sign-in failed.');
      customTokenRef.current = data.token;
      const synced = await syncMe(data.token);
      if (!synced) throw new Error('Failed to load user profile.');
      return synced;
    },
    [syncMe]
  );

  const registerWithEmail = useCallback(
    async (params: {
      email: string;
      password: string;
      fullName: string;
      birthYear?: number;
      country?: string;
    }) => {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration failed.');
      customTokenRef.current = data.token;
      const synced = await syncMe(data.token);
      if (!synced) throw new Error('Failed to load registered account.');
      return synced;
    },
    [syncMe]
  );

  const logout = useCallback(async () => {
    customTokenRef.current = null;
    if (auth.currentUser) {
      await firebaseSignOut(auth);
    }
    setUser(null);
    setProfile(null);
    setIsPremium(false);
  }, []);

  const refreshUser = useCallback(async () => {
    await syncMe();
  }, [syncMe]);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        isPremium,
        loading,
        signInWithGoogle,
        loginWithEmail,
        registerWithEmail,
        logout,
        refreshUser,
        apiFetch,
        getAuthToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
