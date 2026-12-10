import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';

type ToastVariant = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  toast: (title: string, options?: { description?: string; variant?: ToastVariant }) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (title: string, options?: { description?: string; variant?: ToastVariant }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const variant = options?.variant ?? 'info';
      setToasts((prev) => [...prev.slice(-3), { id, title, description: options?.description, variant }]);
      setTimeout(() => dismiss(id), 4500);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-full max-w-sm pointer-events-none px-4 sm:px-0"
      >
        <AnimatePresence>
          {toasts.map((item) => (
            <motion.div
              key={item.id}
              role="status"
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              className={`pointer-events-auto flex items-start gap-3 rounded-lg border p-3.5 shadow-sm bg-canvas-surface ${
                item.variant === 'success'
                  ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857] dark:bg-[#064E3B]/40 dark:border-[#047857] dark:text-[#6EE7B7]'
                  : item.variant === 'error'
                  ? 'border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C] dark:bg-[#881337]/40 dark:border-[#BE123C] dark:text-[#FDA4AF]'
                  : item.variant === 'warning'
                  ? 'border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:border-amber-700 dark:text-amber-200'
                  : 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8] dark:bg-[#1E3A8A]/40 dark:border-[#1D4ED8] dark:text-[#93C5FD]'
              }`}
            >
              {item.variant === 'success' && <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />}
              {(item.variant === 'error' || item.variant === 'warning') && (
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              )}
              {item.variant === 'info' && <Info className="h-4 w-4 mt-0.5 shrink-0" />}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold leading-tight">{item.title}</p>
                {item.description && (
                  <p className="mt-1 text-xs opacity-90 leading-snug">{item.description}</p>
                )}
              </div>
              <button
                onClick={() => dismiss(item.id)}
                className="opacity-70 hover:opacity-100 p-0.5"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
