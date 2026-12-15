import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const getClaims = vi.fn();
vi.mock("~/lib/supabase", () => ({
  getSupabaseAuthClient: () => ({ auth: { getClaims } }),
  getSupabaseServerClient: vi.fn(),
}));

const { ensureProfile } = vi.hoisted(() => ({ ensureProfile: vi.fn() }));
vi.mock("~/features/auth/api/profile", () => ({ ensureProfile }));

import { getSessionAccess, getSessionUserId, readAuthState, safeRedirectPath } from "./session";

const signedIn = (claims: Record<string, unknown>) =>
  getClaims.mockResolvedValue({ data: { claims: { sub: "abc", ...claims } }, error: null });

describe("safeRedirectPath", () => {
  it("keeps a path on this site", () => {
    expect(safeRedirectPath("/afl-tipping")).toBe("/afl-tipping");
    expect(safeRedirectPath("/afl-tipping/tips?round=3")).toBe("/afl-tipping/tips?round=3");
  });

  it.each(["//evil.com", "/\\evil.com", "https://evil.com", undefined, 42, null])(
    "refuses %s",
    (value) => {
      expect(safeRedirectPath(value)).toBe("/afl-tipping");
    },
  );
});

describe("getSessionAccess", () => {
  it("is signed-out with no session", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    expect(await getSessionAccess()).toBe("signed-out");
  });

  it("is signed-out when the token is invalid", async () => {
    getClaims.mockResolvedValue({ data: null, error: new Error("bad jwt") });
    expect(await getSessionAccess()).toBe("signed-out");
  });

  it("is no-access when the token's apps don't include hot-shots", async () => {
    signedIn({ apps: ["pantry", "budget"] });
    expect(await getSessionAccess()).toBe("no-access");
  });

  it("is no-access when the token has no apps, or a malformed list", async () => {
    signedIn({});
    expect(await getSessionAccess()).toBe("no-access");
    signedIn({ apps: "hot-shots" });
    expect(await getSessionAccess()).toBe("no-access");
  });

  it("is the person's id and claims when apps include hot-shots", async () => {
    signedIn({ email: "pat@example.com", apps: ["pantry", "hot-shots"] });
    expect(await getSessionAccess()).toEqual({
      id: "abc",
      claims: {
        sub: "abc",
        email: "pat@example.com",
        user_metadata: undefined,
        apps: ["pantry", "hot-shots"],
      },
    });
  });
});

describe("getSessionUserId", () => {
  it("is null with no session", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    expect(await getSessionUserId()).toBeNull();
  });

  it("is null without access to this site", async () => {
    signedIn({ apps: ["pantry"] });
    expect(await getSessionUserId()).toBeNull();
  });

  it("is the Profile id from the verified claims", async () => {
    signedIn({ apps: ["hot-shots"] });
    expect(await getSessionUserId()).toBe("abc");
  });
});

describe("readAuthState", () => {
  beforeEach(() => {
    ensureProfile.mockReset();
  });

  it("doesn't touch Profiles for someone without access", async () => {
    signedIn({ apps: ["pantry"] });
    expect(await readAuthState()).toEqual({ status: "no-access" });
    getClaims.mockResolvedValue({ data: null, error: null });
    expect(await readAuthState()).toEqual({ status: "signed-out" });
    expect(ensureProfile).not.toHaveBeenCalled();
  });

  it("makes sure the Profile exists for someone with access", async () => {
    signedIn({ apps: ["hot-shots"] });
    ensureProfile.mockResolvedValue({ ok: true });
    expect(await readAuthState()).toEqual({ status: "signed-in", userId: "abc" });
    expect(ensureProfile).toHaveBeenCalledWith(expect.objectContaining({ sub: "abc" }));
  });

  it("still lets them in when the Profile insert fails", async () => {
    signedIn({ apps: ["hot-shots"] });
    ensureProfile.mockResolvedValue({ ok: false, reason: "insert-failed", detail: "boom" });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await readAuthState()).toEqual({ status: "signed-in", userId: "abc" });
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
