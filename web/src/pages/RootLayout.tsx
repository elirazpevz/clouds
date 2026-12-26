import { useRef, useState } from "react";
import { SignInButton } from "@clerk/react";
import { Outlet } from "@tanstack/react-router";
import { BugReportDialog } from "../components/BugReportDialog";
import { Header } from "../components/Header";
import { SkyBackdrop } from "../components/SkyBackdrop";
import { useAppContext } from "../lib/appContext";
import type { SkyBackdropController } from "../lib/skyBackdrop";
import type { SkyState } from "../lib/types";

export function RootLayout() {
  const { clerkEnabled, authLoaded, signedIn, isAdmin, getToken, toasts, pushToast } =
    useAppContext();
  const skyCtrlRef = useRef<SkyBackdropController | null>(null);
  const [skyState, setSkyState] = useState<SkyState | null>(null);
  const [bugDialogOpen, setBugDialogOpen] = useState(false);

  return (
    <>
      <SkyBackdrop controllerRef={skyCtrlRef} onStateChange={setSkyState} />

      <div className="page-shell">
        <Header
          skyState={skyState}
          onSelectHour={(h) => skyCtrlRef.current?.setManualHour(h)}
          clerkEnabled={clerkEnabled}
          authLoaded={authLoaded}
          signedIn={signedIn}
          isAdmin={isAdmin}
          onOpenBugReport={() => setBugDialogOpen(true)}
        />

        {!authLoaded ? (
          <main className="auth-gate" aria-busy="true">
            <div className="auth-loading-card" role="status">
              <span className="auth-loader-ring" aria-hidden="true" />
              <p className="auth-loading-title">Preparing your sky sanctuary…</p>
            </div>
          </main>
        ) : !signedIn ? (
          <main className="auth-gate">
            <div className="auth-card">
              <span className="auth-badge">✦ Personal Sky Journal</span>
              <h2>Your private sanctuary of clouds &amp; sunsets</h2>
              <p>
                Sign in to upload sky photographs, organize them by date, sunset palette, and cloud genus,
                and inspect every formation through soft bespoke patterns.
              </p>
              <SignInButton mode="modal">
                <button className="btn-gold" type="button">Begin Your Sky Journal</button>
              </SignInButton>
            </div>
          </main>
        ) : (
          <Outlet />
        )}

        <footer className="site-footer">
          <span className="gold-flourish">✦</span>
          <span>Powered by Hugging Face ZeroGPU &middot; Vercel &middot; Neon Postgres &amp; S3 Storage &middot; Clerk</span>
          <span className="gold-flourish">✦</span>
        </footer>
      </div>

      {signedIn && (
        <BugReportDialog
          open={bugDialogOpen}
          getToken={getToken}
          onClose={() => setBugDialogOpen(false)}
          onSubmitted={() =>
            pushToast("Bug report sent — thank you for helping polish Aurelia Skies.")
          }
          onError={(msg) => pushToast(msg, true)}
        />
      )}

      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.error ? "error" : ""}`}>
            <span className="gold-flourish">{t.error ? "!" : "✦"}</span>
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </>
  );
}
