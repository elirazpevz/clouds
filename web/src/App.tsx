import { useCallback, useMemo, useRef, useState } from "react";
import { useAuth } from "@clerk/react";
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router";
import type { TokenGetter } from "./lib/api";
import { AppContext, type ToastItem } from "./lib/appContext";
import { createAppRouter } from "./router";

interface InnerProps {
  clerkEnabled: boolean;
  authLoaded?: boolean;
  signedIn: boolean;
  getToken: TokenGetter;
  initialPath?: string;
}

export function AureliaAppInner({
  clerkEnabled,
  authLoaded = true,
  signedIn,
  getToken,
  initialPath,
}: InnerProps) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(0);

  const pushToast = useCallback((message: string, error = false, ms = 3600) => {
    const id = ++toastIdRef.current;
    setToasts((prev) => [...prev, { id, message, error }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), ms);
  }, []);

  const router = useMemo(
    () =>
      createAppRouter(
        initialPath ? createMemoryHistory({ initialEntries: [initialPath] }) : undefined
      ),
    [initialPath]
  );

  const contextValue = useMemo(
    () => ({
      clerkEnabled,
      authLoaded,
      signedIn,
      getToken,
      toasts,
      pushToast,
    }),
    [clerkEnabled, authLoaded, signedIn, getToken, toasts, pushToast]
  );

  return (
    <AppContext.Provider value={contextValue}>
      <RouterProvider router={router} />
    </AppContext.Provider>
  );
}

export function ClerkWrappedApp() {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  return (
    <AureliaAppInner
      clerkEnabled={true}
      authLoaded={isLoaded}
      signedIn={Boolean(isSignedIn)}
      getToken={getToken}
    />
  );
}
