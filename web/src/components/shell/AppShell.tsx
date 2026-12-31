"use client";
import { MotionConfig } from "motion/react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ToastProvider } from "@/components/ui/Toast";
import { Loading } from "@/components/ui/States";
import { UploadSheet } from "@/components/upload/UploadSheet";
import { api } from "@/lib/api";
import { RARELY, useData, useOnline } from "@/lib/hooks";
import { clockTime } from "@/lib/time";
import { AppContext } from "./AppContext";
import { AppNav } from "./AppNav";
import { DemoStrip } from "./DemoStrip";
import { TopBar } from "./TopBar";

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>{path.startsWith("/login") ? children : <Frame>{children}</Frame>}</ToastProvider>
    </MotionConfig>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const router = useRouter();
  const online = useOnline();
  const me = useData(() => api.me(), "me", { every: RARELY });
  const overview = useData(() => api.overview(), "shell-overview");
  const settings = useData(() => api.getSettings(), "shell-settings", { every: RARELY });
  const signedOut = [me, overview].some((call) => call.error?.code === "not_signed_in");
  useEffect(() => {
    if (signedOut) router.replace(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
  }, [signedOut, router]);

  const [upload, setUpload] = useState<{ openingId?: string }>();
  const openUpload = useCallback((openingId?: string) => setUpload({ openingId }), []);

  // Server time moves on between refreshes.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const serverNow = overview.data ? Date.parse(overview.data.now) : 0;
  const receivedAt = overview.at ? Date.parse(overview.at) : 0;
  const now = serverNow && (api.capabilities.demo ? serverNow : serverNow + Math.max(0, tick - receivedAt));
  const maxAttempts = settings.data?.max_attempts ?? 3;
  const callsSimulated = overview.data?.calls_simulated ?? false;
  const paused = overview.data?.paused ?? false;
  const windowOpen = overview.data?.calling_window_open ?? true;
  const app = useMemo(
    () => ({ now, maxAttempts, callsSimulated, paused, windowOpen, settings: settings.data, openUpload }),
    [now, maxAttempts, callsSimulated, paused, windowOpen, settings.data, openUpload],
  );

  if (signedOut) return <Loading />;
  const signOut = api.capabilities.needsSignIn
    // A full load, so nothing about candidates stays in memory after signing out.
    ? () => void api.logout().finally(() => window.location.reload())
    : undefined;
  return (
    <AppContext.Provider value={app}>
      {api.demo && <DemoStrip demo={api.demo} now={now} />}
      <div className="flex min-h-dvh flex-col lg:flex-row">
        {/* On an opening's page the upload is for that opening; elsewhere none is chosen. */}
        <AppNav onUpload={() => openUpload(location.pathname.includes("/openings/view")
          ? new URLSearchParams(location.search).get("id") ?? undefined : undefined)} />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar user={me.data} simulated={callsSimulated && !api.capabilities.demo} onSignOut={signOut} />
          <main className="min-w-0 flex-1 px-4 py-6 pb-32 lg:px-8 lg:pb-10">
            {/* One container: every page shares its left and right edge. */}
            <div className="mx-auto w-full max-w-[1200px]">
              {(!online || (overview.error && overview.at)) && (
                <p role="status" className="panel mb-4 border-l-4 border-l-signal px-4 py-2 font-semibold">
                  {online ? "Connection lost." : "You are offline. Changes are off until you reconnect."}
                  {overview.at && ` Last updated ${clockTime(overview.at)}.`}
                </p>
              )}
              {children}
            </div>
          </main>
        </div>
      </div>
      {upload && <UploadSheet openingId={upload.openingId} onClose={() => setUpload(undefined)} />}
    </AppContext.Provider>
  );
}
