"use client";
import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { useBranding } from "./branding-provider";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
const DISMISS_KEY = "zenvio.install.dismissed";
const BUILD_ENDPOINT = "/api/version";
const RELOAD_KEY = "zenvio.build.reloaded";
const WORKER_CHECK_MS = 60_000;
const BUILD_CHECK_MS = 5 * 60_000;

/**
 * Registers the static-asset service worker and keeps an installed app on the
 * newest deploy: the worker is re-checked when the app resumes, brand images
 * revalidate over the network, and a changed build id reloads the page once.
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    let disposed = false;
    let reloading = false;
    let registration: ServiceWorkerRegistration | null = null;
    let lastWorkerCheck = 0;
    let lastBuildCheck = 0;
    const hadController = Boolean(navigator.serviceWorker.controller);

    // A new worker calls skipWaiting() and claims open tabs; reload once so the
    // running page and the worker always come from the same deploy.
    const onControllerChange = () => {
      void announceTheme(navigator.serviceWorker.controller);
      if (!hadController || reloading) return;
      reloading = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    // The worker names its cache after the active seasonal theme, and only the
    // manifest knows which theme this deployment resolves right now. Cache name,
    // installed icons, push artwork and the previous season's cache all follow
    // this version, so a theme switch needs no manual bump.
    const announceTheme = async (worker: ServiceWorker | null | undefined) => {
      if (disposed || !worker) return;
      const manifest = await fetch("/manifest.webmanifest", { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null);
      const icons: { src?: string; sizes?: string }[] = manifest?.icons ?? [];
      const icon = icons.find((entry) => entry.sizes === "192x192")?.src;
      const version = icon?.split("?v=")[1];
      if (disposed || !version) return;
      worker.postMessage({ type: "zenvio-theme", version: decodeURIComponent(version), icon });
    };

    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((reg) => {
        registration = reg;
        void announceTheme(reg.active);
        reg.installing?.addEventListener("statechange", () => void announceTheme(reg.active));
        return reg.update();
      })
      .catch(() => {
        /* Installability is optional; the site works without it. */
      });

    async function checkBuild() {
      const current = document.documentElement.dataset.build;
      if (!current || disposed) return;
      const now = Date.now();
      if (now - lastBuildCheck < BUILD_CHECK_MS) return;
      lastBuildCheck = now;
      try {
        const response = await fetch(BUILD_ENDPOINT, { cache: "no-store" });
        if (!response.ok) return;
        const { build } = (await response.json()) as { build?: string };
        if (!build || build === current || reloading || disposed) return;
        // One reload per discovered build: if an edge briefly serves the old
        // HTML again, keep the session rather than looping.
        try {
          if (sessionStorage.getItem(RELOAD_KEY) === build) return;
          sessionStorage.setItem(RELOAD_KEY, build);
        } catch {
          /* Private mode: reload without the loop guard. */
        }
        reloading = true;
        window.location.reload();
      } catch {
        /* Offline: keep the running build. */
      }
    }

    function checkWorker(force = false) {
      const now = Date.now();
      if (!force && now - lastWorkerCheck < WORKER_CHECK_MS) return;
      lastWorkerCheck = now;
      const update = registration
        ? registration.update()
        : navigator.serviceWorker.getRegistration().then((reg) => reg?.update());
      update.catch(() => {
        /* Offline or unsupported: the next resume tries again. */
      });
    }

    function onResume() {
      if (disposed || document.visibilityState === "hidden") return;
      checkWorker();
      void checkBuild();
      // A theme can change while a tab stays open; re-report it on resume.
      void announceTheme(navigator.serviceWorker.controller ?? registration?.active);
    }

    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", onResume);
    window.addEventListener("pageshow", onResume);
    window.addEventListener("online", onResume);
    void checkBuild();

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", onResume);
      window.removeEventListener("pageshow", onResume);
      window.removeEventListener("online", onResume);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);
  return null;
}

function standalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}
function dismissed() {
  try {
    return localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

/** Small, dismissible install card for phones and tablets inside the workspace. */
export function InstallPrompt() {
  const branding = useBranding();
  const installIcon = branding.assets?.icon192 ?? "/brand/icon-192.png";
  const [event, setEvent] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (standalone() || dismissed() || window.innerWidth > 1024) return;
    const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) && !/CriOS|FxiOS/.test(navigator.userAgent);
    if (isIos) {
      setIos(true);
      setOpen(true);
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvent(e as InstallEvent);
      setOpen(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  function dismiss() {
    setOpen(false);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* Private mode: the card simply reappears next visit. */
    }
  }

  if (!open) return null;
  return (
    <aside className="pwa-install" role="dialog" aria-label="Install Zenvio">
      <img src={installIcon} alt="" width={40} height={40} />
      <div>
        <b>Add Zenvio to your home screen</b>
        {ios ? (
          <p>
            Tap <span className="pwa-share" aria-label="Share">Share</span> then “Add to Home Screen” for one-tap access.
          </p>
        ) : (
          <p>Open your calendar, inbox and clients like an app.</p>
        )}
      </div>
      {event && (
        <button
          className="pwa-install-btn"
          onClick={async () => {
            await event.prompt();
            await event.userChoice.catch(() => null);
            setEvent(null);
            dismiss();
          }}
        >
          Install
        </button>
      )}
      <button className="pwa-close" onClick={dismiss} aria-label="Dismiss install suggestion">
        <Icon name="close" size={16} />
      </button>
    </aside>
  );
}
