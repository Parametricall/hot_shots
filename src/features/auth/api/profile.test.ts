import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const upsert = vi.fn();
const from = vi.fn(() => ({ upsert }));
vi.mock("~/lib/supabase", () => ({ getSupabaseServerClient: async () => ({ from }) }));

import { ensureProfile, profileFromClaims } from "./profile";

const claims = (user_metadata?: Record<string, unknown>, email = "pat.lee@example.com") => ({
  sub: "id-1",
  email,
  user_metadata,
  apps: ["hot-shots"],
});

describe("profileFromClaims", () => {
  it("prefers Google's full_name, then name", () => {
    expect(profileFromClaims(claims({ full_name: "Pat Lee", name: "Pat" })).display_name).toBe(
      "Pat Lee",
    );
    expect(profileFromClaims(claims({ full_name: "", name: "Pat" })).display_name).toBe("Pat");
  });

  it("falls back to the email's local part, then Unknown", () => {
    expect(profileFromClaims(claims({})).display_name).toBe("pat.lee");
    expect(profileFromClaims(claims(undefined, "")).display_name).toBe("Unknown");
  });

  it("takes the photo from avatar_url or picture", () => {
    expect(profileFromClaims(claims({ avatar_url: "a.png", picture: "p.png" })).avatar_url).toBe(
      "a.png",
    );
    expect(profileFromClaims(claims({ picture: "p.png" })).avatar_url).toBe("p.png");
    expect(profileFromClaims(claims({})).avatar_url).toBeNull();
  });
});

describe("ensureProfile", () => {
  beforeEach(() => {
    from.mockClear();
    upsert.mockReset();
  });

  it("gives a new id a Profile with the right name and photo", async () => {
    upsert.mockResolvedValue({ error: null });
    await expect(
      ensureProfile(claims({ full_name: "Pat Lee", avatar_url: "a.png" })),
    ).resolves.toEqual({ ok: true });
    expect(from).toHaveBeenCalledWith("profiles");
    expect(upsert).toHaveBeenCalledWith(
      { id: "id-1", display_name: "Pat Lee", avatar_url: "a.png" },
      expect.anything(),
    );
  });

  it("leaves an existing Profile alone", async () => {
    upsert.mockResolvedValue({ error: null });
    await ensureProfile(claims({ full_name: "A new name" }));
    expect(upsert).toHaveBeenCalledWith(expect.anything(), {
      onConflict: "id",
      ignoreDuplicates: true,
    });
  });

  it("reports a failed insert instead of throwing", async () => {
    upsert.mockResolvedValue({ error: { message: "violates foreign key" } });
    await expect(ensureProfile(claims({}))).resolves.toEqual({
      ok: false,
      reason: "insert-failed",
      detail: "violates foreign key",
    });
  });
});
