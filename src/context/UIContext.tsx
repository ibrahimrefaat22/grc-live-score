import { createContext, useState, useContext, useCallback, useRef, useEffect } from 'react';
import type { ReactNode } from 'react';

type ToastType = 'success' | 'error' | 'info';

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

const UIContext = createContext<UIContextType | undefined>(undefined);

export const UIProvider = ({ children }: { children: ReactNode }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [spinnerVisible, setSpinnerVisible] = useState(false);
  const spinnerCount = useRef(0);
  const scrollLockCount = useRef(0);
  const savedScrollY = useRef(0);

  const showToast = useCallback((message: string, type: ToastType = 'info', duration = 4000) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type, visible: true }]);

    setTimeout(() => {
      setToasts((prev) => prev.map(t => t.id === id ? { ...t, visible: false } : t));
      setTimeout(() => {
        setToasts((prev) => prev.filter(t => t.id !== id));
      }, 500);
    }, duration);
  }, []);

  const showSpinner = useCallback(() => {
    spinnerCount.current += 1;
    setSpinnerVisible(true);
  }, []);

  const hideSpinner = useCallback(() => {
    spinnerCount.current = Math.max(0, spinnerCount.current - 1);
    if (spinnerCount.current === 0) {
      setSpinnerVisible(false);
    }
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
      document.body.style.overflow = '';
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.left = '';
      document.body.style.right = '';
      document.body.style.width = '';
      window.scrollTo(0, savedScrollY.current);
    }
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      document.body.style.overflow = '';
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.left = '';
      document.body.style.right = '';
      document.body.style.width = '';
    };
  }, []);

  return (
    <UIContext.Provider value={{ showToast, showSpinner, hideSpinner, lockScroll, unlockScroll }}>
      {children}

      {spinnerVisible && (
        <div id="global-spinner" aria-label="Loading" role="status">
          <div className="spinner-ring"></div>
        </div>
      )}

      <div id="toast-container" aria-live="polite">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`toast toast-${toast.type} ${toast.visible ? 'toast-visible' : 'toast-hiding'}`}
            role="alert"
          >
            <span className="toast-icon">
              {toast.type === 'success' ? '✅' : toast.type === 'error' ? '❌' : 'ℹ️'}
            </span>
            <span className="toast-message">{toast.message}</span>
            <button
              className="toast-close"
              onClick={() => setToasts(prev => prev.filter(t => t.id !== toast.id))}
              aria-label="Close notification"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </UIContext.Provider>
  );
};

export const useUI = () => {
  const context = useContext(UIContext);
  if (!context) throw new Error('useUI must be used within a UIProvider');
  return context;
};