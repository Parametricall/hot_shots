import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

// What the callback does, in order, so a test can check the Profile comes before its photo.
const { calls, exchangeCodeForSession, getClaims, ensureProfile, update } = vi.hoisted(() => {
  const calls: string[] = [];
  return {
    calls,
    exchangeCodeForSession: vi.fn(),
    getClaims: vi.fn(),
    ensureProfile: vi.fn(async () => {
      calls.push("ensureProfile");
      return { ok: true };
    }),
    update: vi.fn(() => {
      calls.push("update photo");
      const query = { eq: () => query, is: async () => ({ error: null }) };
      return query;
    }),
  };
});

vi.mock("~/lib/supabase", () => ({
  getSupabaseAuthClient: () => ({ auth: { exchangeCodeForSession, getClaims } }),
  getSupabaseServerClient: async () => ({ from: () => ({ update }) }),
}));
vi.mock("~/features/auth/api/profile", () => ({ ensureProfile }));

import { Route } from "./callback";

type Handler = (args: { request: Request }) => Promise<Response>;
const GET = (Route.options.server as unknown as { handlers: { GET: Handler } }).handlers.GET;

const ORIGIN = "https://www.hot-shots.dev";
const callback = (query: string) =>
  GET({ request: new Request(`${ORIGIN}/auth/callback?${query}`) });

function exchanged(user_metadata: Record<string, unknown>, apps: string[]) {
  exchangeCodeForSession.mockResolvedValue({
    data: { user: { id: "new-id", user_metadata }, session: {} },
    error: null,
  });
  getClaims.mockResolvedValue({
    data: { claims: { sub: "new-id", email: "pat@example.com", user_metadata, apps } },
    error: null,
  });
}

beforeEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("/auth/callback", () => {
  it("makes a new person's Profile before filling in its photo, then goes to next", async () => {
    exchanged({ full_name: "Pat Lee", avatar_url: "https://photo/pat.png" }, ["hot-shots"]);

    const response = await callback("code=abc&next=%2Fafl-tipping%2F2027%2Ftips");

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/afl-tipping/2027/tips`);
    expect(ensureProfile).toHaveBeenCalledWith(expect.objectContaining({ sub: "new-id" }));
    expect(update).toHaveBeenCalledWith({ avatar_url: "https://photo/pat.png" });
    expect(calls).toEqual(["ensureProfile", "update photo"]);
  });

  it("sends someone without this site to /no-access and writes nothing", async () => {
    exchanged({ avatar_url: "https://photo/sam.png" }, ["pantry"]);

    const response = await callback("code=abc&next=%2Fafl-tipping");

    expect(response.headers.get("location")).toBe(`${ORIGIN}/no-access`);
    expect(ensureProfile).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("turns an uninvited address back with not-invited, from the hook's message", async () => {
    exchangeCodeForSession.mockResolvedValue({
      data: { user: null, session: null },
      error: { message: "not-invited" },
    });

    const response = await callback("code=abc");

    expect(response.headers.get("location")).toBe(`${ORIGIN}/sign-in?error=not-invited`);
    expect(ensureProfile).not.toHaveBeenCalled();
  });

  it("reads not-invited from the provider's error description", async () => {
    const response = await callback("error=server_error&error_description=not-invited");

    expect(response.headers.get("location")).toBe(`${ORIGIN}/sign-in?error=not-invited`);
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
  });
});
