import { afterEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({ handler: (fn: () => unknown) => fn }),
}));
vi.mock("~/features/auth/pages/sign-in", () => ({ SignInPage: () => null }));
vi.mock("~/features/auth/api/session", () => ({ safeRedirectPath: (value: string) => value }));

import { Route } from "./sign-in";

const loader = Route.options.loader as unknown as () => Promise<{ supabaseHost: string | null }>;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the sign-in page's loader", () => {
  it("names the Identity project's host, the one Google's consent screen shows", async () => {
    vi.stubEnv("IDENTITY_SUPABASE_URL", "https://identity-ref.supabase.co");
    vi.stubEnv("SUPABASE_URL", "https://data-ref.supabase.co");
    expect(await loader()).toEqual({ supabaseHost: "identity-ref.supabase.co" });
  });

  it("names no host when the Identity project's URL is missing", async () => {
    vi.stubEnv("IDENTITY_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_URL", "https://data-ref.supabase.co");
    expect(await loader()).toEqual({ supabaseHost: null });
  });
});
