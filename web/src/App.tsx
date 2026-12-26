import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@clerk/react";
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router";
import { identifySession } from "./lib/analytics";
import { fetchMe, type TokenGetter } from "./lib/api";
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
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminChecked, setAdminChecked] = useState(false);
  const toastIdRef = useRef(0);

  useEffect(() => {
    if (!authLoaded) return;
    if (!signedIn) {
      setIsAdmin(false);
      setAdminChecked(true);
      return;
    }
    let cancelled = false;
    setAdminChecked(false);
    fetchMe(getToken)
      .then((me) => {
        if (!cancelled) {
          setIsAdmin(Boolean(me.is_admin));
          setAdminChecked(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setIsAdmin(false);
          setAdminChecked(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [authLoaded, signedIn, getToken]);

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
      isAdmin,
      adminChecked,
      getToken,
      toasts,
      pushToast,
    }),
    [clerkEnabled, authLoaded, signedIn, isAdmin, adminChecked, getToken, toasts, pushToast]
  );

  return (
    <AppContext.Provider value={contextValue}>
      <RouterProvider router={router} />
    </AppContext.Provider>
  );
}

export function ClerkWrappedApp() {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth();

  useEffect(() => {
    if (isLoaded && isSignedIn && userId) {
      identifySession(userId);
    }
  }, [isLoaded, isSignedIn, userId]);

  return (
    <AureliaAppInner
      clerkEnabled={true}
      authLoaded={isLoaded}
      signedIn={Boolean(isSignedIn)}
      getToken={getToken}
    />
  );
}
