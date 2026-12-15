import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const getClaims = vi.fn();
const getSession = vi.fn();
vi.mock("~/lib/supabase", () => ({
  getSupabaseAuthClient: () => ({ auth: { getClaims, getSession } }),
  getSupabaseServerClient: vi.fn(),
}));

import { readRealtimeToken } from "./realtime-token";

const SECRET = "test-realtime-secret-with-32-characters";
const NOW = 1_800_000_000_000;

const signedIn = (claims: Record<string, unknown>) =>
  getClaims.mockResolvedValue({ data: { claims: { sub: "abc", ...claims } }, error: null });

function payloadOf(token: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
}

beforeEach(() => {
  getClaims.mockReset();
  getSession.mockReset();
  vi.useFakeTimers({ now: NOW });
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  vi.stubEnv("REALTIME_JWT_SECRET", SECRET);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("readRealtimeToken", () => {
  it("is unauthenticated with no session", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    expect(await readRealtimeToken()).toEqual({ ok: false, reason: "unauthenticated" });
  });

  it("is unauthenticated when the token is invalid", async () => {
    getClaims.mockResolvedValue({ data: null, error: new Error("bad jwt") });
    expect(await readRealtimeToken()).toEqual({ ok: false, reason: "unauthenticated" });
  });

  it("is unauthenticated for someone signed in without hot-shots", async () => {
    signedIn({ apps: ["pantry"] });
    expect(await readRealtimeToken()).toEqual({ ok: false, reason: "unauthenticated" });
  });

  it("signs an hour's token for the person, with its expiry", async () => {
    signedIn({ apps: ["hot-shots"], email: "a@example.test" });

    const result = await readRealtimeToken();

    if (!result.ok) throw new Error(`expected a token, got ${result.reason}`);
    const exp = NOW / 1000 + 3600;
    expect(result.expiresAt).toBe(exp * 1000);
    expect(result.publishableKey).toBe("sb_publishable_test");
    expect(payloadOf(result.accessToken)).toEqual({
      aud: "authenticated",
      role: "authenticated",
      sub: "abc",
      iat: NOW / 1000,
      exp,
    });
    const [header, payload, signature] = result.accessToken.split(".");
    expect(signature).toBe(
      createHmac("sha256", SECRET).update(`${header}.${payload}`).digest("base64url"),
    );
  });

  it("never hands over the session's own tokens", async () => {
    signedIn({ apps: ["hot-shots"] });
    getSession.mockResolvedValue({
      data: { session: { access_token: "identity-jwt", refresh_token: "secret-refresh" } },
      error: null,
    });

    const result = JSON.stringify(await readRealtimeToken());

    expect(result).not.toContain("identity-jwt");
    expect(result).not.toContain("secret-refresh");
    expect(getSession).not.toHaveBeenCalled();
  });

  it.each(["REALTIME_JWT_SECRET", "SUPABASE_PUBLISHABLE_KEY"])(
    "is not-configured without %s",
    async (name) => {
      signedIn({ apps: ["hot-shots"] });
      vi.stubEnv(name, "");
      expect(await readRealtimeToken()).toEqual({ ok: false, reason: "not-configured" });
    },
  );
});
