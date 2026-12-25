import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon';

const ToastContext = createContext(null);
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(1);

  const push = useCallback((toast, ms = 4500) => {
    const id = nextId.current++;
    setToasts((list) => [...list.slice(-3), { id, ...toast }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), ms);
  }, []);

  const api = useMemo(
    () => ({
      success: (message, xp) => push({ message, xp }),
      error: (message) => push({ message, error: true }, 6500),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="bk-toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`bk-toast${t.error ? ' bk-toast--error' : ''}`} role={t.error ? 'alert' : 'status'}>
            <Icon name={t.error ? 'x' : 'check'} size={14} stroke={2.5} />
            <span>{t.message}</span>
            {t.xp ? <span className="bk-toast__xp">+{t.xp} XP</span> : null}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
