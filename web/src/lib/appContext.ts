import { createContext, useContext } from "react";
import type { TokenGetter } from "./api";

export interface ToastItem {
  id: number;
  message: string;
  error?: boolean;
}

export interface AppContextValue {
  clerkEnabled: boolean;
  authLoaded: boolean;
  signedIn: boolean;
  isAdmin: boolean;
  adminChecked: boolean;
  getToken: TokenGetter;
  toasts: ToastItem[];
  pushToast: (message: string, error?: boolean, ms?: number) => void;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useAppContext must be used inside AppContext.Provider");
  }
  return ctx;
}
