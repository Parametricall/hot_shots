import { describe, expect, it } from "vite-plus/test";
import { cookieDomain } from "~/lib/cookie-domain";

describe("cookieDomain", () => {
  const configured = ".parametricall.dev";

  it("is undefined (host-only) when nothing is configured", () => {
    expect(cookieDomain("www.hot-shots.dev", undefined)).toBeUndefined();
    expect(cookieDomain("www.hot-shots.dev", "")).toBeUndefined();
    expect(cookieDomain("www.hot-shots.dev", " . ")).toBeUndefined();
  });

  it("is undefined for a host outside the configured domain", () => {
    expect(cookieDomain("www.hot-shots.dev", configured)).toBeUndefined();
    expect(cookieDomain("localhost:3000", configured)).toBeUndefined();
    expect(cookieDomain("notparametricall.dev", configured)).toBeUndefined();
  });

  it("is the configured domain for that domain and its subdomains", () => {
    expect(cookieDomain("parametricall.dev", configured)).toBe(".parametricall.dev");
    expect(cookieDomain("hot-shots.parametricall.dev", configured)).toBe(".parametricall.dev");
    expect(cookieDomain("Hot-Shots.Parametricall.dev:443", "parametricall.dev")).toBe(
      ".parametricall.dev",
    );
  });

  it("is undefined when there's no host", () => {
    expect(cookieDomain(undefined, configured)).toBeUndefined();
  });
});
