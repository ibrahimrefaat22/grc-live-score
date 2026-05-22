import { createContext, useState, useContext, useCallback, useRef, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';

export type ToastType = 'success' | 'error' | 'info';

interface Toast {
  id: number;
  message: string;
  type: ToastType;
  visible: boolean;
}

interface UIContextType {
  showToast: (message: string, type?: ToastType, duration?: number) => void;
  showSpinner: () => void;
  hideSpinner: () => void;
  lockScroll: () => void;
  unlockScroll: () => void;
}

const UIContext = createContext<UIContextType | null>(null);

let toastIdCounter = 0;

export function UIProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [spinnerVisible, setSpinnerVisible] = useState(false);

  const spinnerCount = useRef(0);
  const scrollLockCount = useRef(0);
  const savedScrollY = useRef(0);
  const mountedRef = useRef(true);
  const activeTimers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    return () => {
      mountedRef.current = false;
      activeTimers.current.forEach(clearTimeout);
      activeTimers.current.clear();
      if (scrollLockCount.current > 0) {
        scrollLockCount.current = 0;
        document.body.style.overflow = '';
        document.body.style.position = '';
        document.body.style.top = '';
        document.body.style.left = '';
        document.body.style.right = '';
        document.body.style.width = '';
      }
      spinnerCount.current = 0;
    };
  }, []);

  const showToast = useCallback((message: string, type: ToastType = 'info', duration = 4000) => {
    const id = ++toastIdCounter;
    setToasts((prev) => {
      const trimmed = prev.length >= 5 ? prev.slice(1) : prev;
      return [...trimmed, { id, message, type, visible: true }];
    });

    const hideTimer = setTimeout(() => {
      if (!mountedRef.current) return;
      setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, visible: false } : t)));
      const removeTimer = setTimeout(() => {
        if (!mountedRef.current) return;
        setToasts((prev) => prev.filter((t) => t.id !== id));
        activeTimers.current.delete(removeTimer);
      }, 400);
      activeTimers.current.add(removeTimer);
      activeTimers.current.delete(hideTimer);
    }, duration);

    activeTimers.current.add(hideTimer);
  }, []);

  const showSpinner = useCallback(() => {
    spinnerCount.current += 1;
    setSpinnerVisible(true);
  }, []);

  const hideSpinner = useCallback(() => {
    spinnerCount.current = Math.max(0, spinnerCount.current - 1);
    if (spinnerCount.current === 0) setSpinnerVisible(false);
  }, []);

  const lockScroll = useCallback(() => {
    if (scrollLockCount.current === 0) {
      savedScrollY.current = window.scrollY;
      document.body.style.overflow = 'hidden';
      document.body.style.position = 'fixed';
      document.body.style.top = `-${savedScrollY.current}px`;
      document.body.style.left = '0';
      document.body.style.right = '0';
      document.body.style.width = '100%';
    }
    scrollLockCount.current += 1;
  }, []);

  const unlockScroll = useCallback(() => {
    scrollLockCount.current = Math.max(0, scrollLockCount.current - 1);
    if (scrollLockCount.current === 0) {
      const scrollY = savedScrollY.current;
      document.body.style.overflow = '';
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.left = '';
      document.body.style.right = '';
      document.body.style.width = '';
      window.scrollTo(0, scrollY);
    }
  }, []);

  const contextValue = useMemo<UIContextType>(
    () => ({ showToast, showSpinner, hideSpinner, lockScroll, unlockScroll }),
    [showToast, showSpinner, hideSpinner, lockScroll, unlockScroll]
  );

  return (
    <UIContext.Provider value={contextValue}>
      {children}
      {spinnerVisible && (
        <div id="global-spinner" aria-label="Loading" role="status">
          <div className="spinner-ring"></div>
        </div>
      )}
      {toasts.length > 0 && (
        <div id="toast-container" aria-live="polite">
          {toasts.map((toast) => (
            <div key={toast.id} className={`toast toast-${toast.type} ${toast.visible ? 'toast-visible' : 'toast-hiding'}`} role="alert">
              <span className="toast-icon">{toast.type === 'success' ? '✅' : toast.type === 'error' ? '❌' : 'ℹ️'}</span>
              <span className="toast-message">{toast.message}</span>
              <button className="toast-close" onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))} aria-label="Close notification">×</button>
            </div>
          ))}
        </div>
      )}
    </UIContext.Provider>
  );
}

export function useUI(): UIContextType {
  const context = useContext(UIContext);
  if (!context) throw new Error('useUI must be used within UIProvider');
  return context;
}