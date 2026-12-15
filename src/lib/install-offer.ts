/**
 * When to offer installing the site (adding it to the home screen), as pure decisions.
 * `use-install-offer.ts` reads the browser and asks these.
 */

/**
 * Nothing, the browser's own install prompt (Chrome, Edge, Android), or how to add it by hand
 * (iPhone and iPad, where no browser has an install prompt).
 */
export type InstallOffer = "none" | "prompt" | "ios";

/** How long "Not now" keeps the offer away. */
export const SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;

export type InstallSignals = {
  /** Already running as an installed app (the Hub's or an App's). */
  standalone: boolean;
  ios: boolean;
  /** The browser has handed over its install prompt (`beforeinstallprompt`). */
  canPrompt: boolean;
  snoozed: boolean;
};

export function installOffer(signals: InstallSignals): InstallOffer {
  if (signals.standalone || signals.snoozed) return "none";
  if (signals.canPrompt) return "prompt";
  if (signals.ios) return "ios";
  return "none";
}

export function isIos(userAgent: string, maxTouchPoints: number): boolean {
  if (/iPhone|iPad|iPod/.test(userAgent)) return true;
  // iPadOS 13+ says it's a Mac; a Mac has no touch screen.
  return /Macintosh/.test(userAgent) && maxTouchPoints > 1;
}

/** `dismissedAt` is what "Not now" stored: milliseconds since the epoch, as text. */
export function isSnoozed(dismissedAt: string | null, now: number): boolean {
  const at = Number(dismissedAt);
  return dismissedAt !== null && Number.isFinite(at) && now - at < SNOOZE_MS;
}
