import { describe, expect, it } from "vite-plus/test";
import {
  type InstallSignals,
  installOffer,
  isIos,
  isSnoozed,
  SNOOZE_MS,
} from "~/lib/install-offer";

const NOTHING: InstallSignals = {
  standalone: false,
  ios: false,
  canPrompt: false,
  snoozed: false,
};

describe("installOffer", () => {
  it("offers the browser's prompt when it has one", () => {
    expect(installOffer({ ...NOTHING, canPrompt: true })).toBe("prompt");
  });

  it("explains Add to Home Screen on iOS", () => {
    expect(installOffer({ ...NOTHING, ios: true })).toBe("ios");
  });

  it("offers nothing once installed or snoozed", () => {
    expect(installOffer({ ...NOTHING, canPrompt: true, standalone: true })).toBe("none");
    expect(installOffer({ ...NOTHING, ios: true, snoozed: true })).toBe("none");
  });

  it("offers nothing where the browser can't install the site", () => {
    expect(installOffer(NOTHING)).toBe("none");
  });
});

describe("isIos", () => {
  it("knows an iPhone", () => {
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15";
    expect(isIos(iphone, 5)).toBe(true);
  });

  it("knows an iPad that says it's a Mac by its touch screen", () => {
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15";
    expect(isIos(mac, 5)).toBe(true);
    expect(isIos(mac, 0)).toBe(false);
  });

  it("isn't fooled by Android", () => {
    expect(isIos("Mozilla/5.0 (Linux; Android 15; Pixel 9)", 5)).toBe(false);
  });
});

describe("isSnoozed", () => {
  const now = 1_000_000_000_000;

  it("snoozes for SNOOZE_MS after Not now", () => {
    expect(isSnoozed(String(now - 1000), now)).toBe(true);
    expect(isSnoozed(String(now - SNOOZE_MS), now)).toBe(false);
  });

  it("ignores nothing stored, or junk", () => {
    expect(isSnoozed(null, now)).toBe(false);
    expect(isSnoozed("soon", now)).toBe(false);
  });
});
