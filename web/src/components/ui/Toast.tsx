"use client";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

const ToastContext = createContext<(message: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((text: string) => {
    clearTimeout(timer.current);
    setMessage(text);
    timer.current = setTimeout(() => setMessage(""), 4000);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-4 bottom-24 z-20 flex justify-center lg:bottom-6">
        {message && (
          <p className="rounded-[10px] bg-action px-4 py-3 font-semibold text-on-action shadow-[0_8px_24px_rgb(0_0_0/.18)]">
            {message}
          </p>
        )}
      </div>
    </ToastContext.Provider>
  );
}
