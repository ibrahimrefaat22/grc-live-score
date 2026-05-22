import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import type { ReactNode } from 'react';
import { onAuthStateChanged, signOut as firebaseSignOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import type { Unsubscribe } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import type { UserProfile } from '../types/competition';

interface AuthContextType {
  user: UserProfile | null;
  loading: boolean;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const mountedRef = useRef(true);

  useEffect(() => {
    let unsubDoc: Unsubscribe | undefined;

    const unsubAuth = onAuthStateChanged(auth, (firebaseUser: User | null) => {
      unsubDoc?.();
      unsubDoc = undefined;

      if (!firebaseUser) {
        if (mountedRef.current) { setUser(null); setLoading(false); }
        return;
      }

      unsubDoc = onSnapshot(
        doc(db, 'users', firebaseUser.uid),
        (snapshot) => {
          if (!mountedRef.current) return;
          const data = snapshot.data();
          if (!snapshot.exists() || data?.disabled === true) {
            firebaseSignOut(auth).catch(console.error);
            setUser(null);
          } else {
            setUser({ uid: firebaseUser.uid, ...data } as UserProfile);
          }
          setLoading(false);
        },
        (error) => {
          console.error('[AuthContext] User doc error:', error);
          if (mountedRef.current) { setUser(null); setLoading(false); }
        }
      );
    }, (error) => {
      console.error('[AuthContext] Auth error:', error);
      if (mountedRef.current) { setUser(null); setLoading(false); }
    });

    return () => {
      mountedRef.current = false;
      unsubAuth();
      unsubDoc?.();
    };
  }, []);

  const logout = useCallback(async () => {
    try { await firebaseSignOut(auth); }
    catch (err) { console.error('[AuthContext] Logout error:', err); }
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}