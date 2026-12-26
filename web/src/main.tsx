import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ClerkProvider } from "@clerk/react";
import { AureliaAppInner, ClerkWrappedApp } from "./App";
import "./styles/aurelia.css";

const clerkKey = (import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined)?.trim();

const root = createRoot(document.getElementById("root")!);

root.render(
  <StrictMode>
    {clerkKey ? (
      <ClerkProvider publishableKey={clerkKey} afterSignOutUrl="/">
        <ClerkWrappedApp />
      </ClerkProvider>
    ) : (
      <AureliaAppInner
        clerkEnabled={false}
        signedIn={true}
        getToken={async () => null}
      />
    )}
  </StrictMode>
);
