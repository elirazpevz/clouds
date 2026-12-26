import {
  Navigate,
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
} from "@tanstack/react-router";
import { AdminPage } from "./pages/AdminPage";
import { ObservatoryPage } from "./pages/ObservatoryPage";
import { RootLayout } from "./pages/RootLayout";
import { SkyJournalPage } from "./pages/SkyJournalPage";

const rootRoute = createRootRoute({
  component: RootLayout,
  notFoundComponent: () => <Navigate to="/" replace />,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: SkyJournalPage,
});

const observatoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/observatory",
  component: ObservatoryPage,
});

const adminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin",
  component: AdminPage,
});

const routeTree = rootRoute.addChildren([indexRoute, observatoryRoute, adminRoute]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
    history,
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
