import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { type InstallSignals, installOffer, isIos, isSnoozed } from "~/lib/install-offer";

type BeforeInstallPromptEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/** One key for the whole site: "Not now" on the Hub also quiets AFL Tipping, and back. */
const DISMISSED_KEY = "hs_install_dismissed";

let deferred: BeforeInstallPromptEvent | null = null;
let listening = false;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

/**
 * Catches the browser's install prompt for `useInstallOffer`. The browser fires
 * `beforeinstallprompt` once, often before React hydrates, so `__root.tsx` calls this as its
 * module loads rather than in an effect. Does nothing on the server, or when called again.
 */
export function listenForInstallPrompt() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault(); // keeps Chrome's own mini-infobar away: the banner offers it instead
    deferred = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    notify();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readDismissedAt(): string | null {
  try {
    return localStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
}

function writeDismissedAt(now: number) {
  try {
    localStorage.setItem(DISMISSED_KEY, String(now));
  } catch {
    // Storage refused (private browsing): the offer comes back next visit.
  }
}

type BrowserSignals = Omit<InstallSignals, "canPrompt">;

function readBrowserSignals(): BrowserSignals {
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    standalone: matchMedia("(display-mode: standalone)").matches || nav.standalone === true,
    ios: isIos(nav.userAgent, nav.maxTouchPoints),
    snoozed: isSnoozed(readDismissedAt(), Date.now()),
  };
}

/**
 * Whether to offer installing the page's PWA (the Hub's or the App's: whichever manifest the
 * page links), with the two answers. Offers nothing on the server and until mounted, so the
 * first render matches the server's.
 */
export function useInstallOffer() {
  const canPrompt = useSyncExternalStore(
    subscribe,
    () => deferred !== null,
    () => false,
  );
  const [signals, setSignals] = useState<BrowserSignals | null>(null);

  useEffect(function readOnMount() {
    setSignals(readBrowserSignals());
  }, []);

  const dismiss = useCallback(() => {
    writeDismissedAt(Date.now());
    setSignals((current) => current && { ...current, snoozed: true });
  }, []);

  const install = useCallback(async () => {
    const event = deferred;
    if (!event) return;
    deferred = null; // a prompt can be shown only once
    notify();
    await event.prompt();
    const { outcome } = await event.userChoice;
    if (outcome === "dismissed") dismiss();
  }, [dismiss]);

  const offer = signals ? installOffer({ ...signals, canPrompt }) : "none";
  return { offer, install, dismiss };
}
