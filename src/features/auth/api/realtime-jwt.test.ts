import { createHmac, timingSafeEqual } from "node:crypto";
import { describe, expect, it } from "vite-plus/test";
import { REALTIME_TOKEN_LIFETIME_SECONDS, signRealtimeJwt } from "./realtime-jwt";

const SECRET = "test-secret-with-at-least-32-characters";
const NOW = 1_800_000_000_123;

function decodePart(part: string | undefined): unknown {
  return JSON.parse(Buffer.from(part ?? "", "base64url").toString("utf8"));
}

function verifies(token: string, secret: string): boolean {
  const [header, payload, signature] = token.split(".");
  const expected = createHmac("sha256", secret).update(`${header}.${payload}`).digest();
  const actual = Buffer.from(signature ?? "", "base64url");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

describe("signRealtimeJwt", () => {
  it("is an HS256 JWT", () => {
    const { token } = signRealtimeJwt({ sub: "abc", secret: SECRET, now: NOW });
    const parts = token.split(".");
    expect(parts).toHaveLength(3);
    expect(decodePart(parts[0])).toEqual({ alg: "HS256", typ: "JWT" });
    expect(token).not.toMatch(/[+/=]/);
  });

  it("carries the claims Realtime and the policy read, and nothing else", () => {
    const { token, claims } = signRealtimeJwt({ sub: "abc", secret: SECRET, now: NOW });
    const iat = Math.floor(NOW / 1000);
    const expected = {
      aud: "authenticated",
      role: "authenticated",
      sub: "abc",
      iat,
      exp: iat + REALTIME_TOKEN_LIFETIME_SECONDS,
    };
    expect(claims).toEqual(expected);
    expect(decodePart(token.split(".")[1])).toEqual(expected);
  });

  it("lives an hour at most", () => {
    const iat = Math.floor(NOW / 1000);
    expect(REALTIME_TOKEN_LIFETIME_SECONDS).toBeLessThanOrEqual(3600);
    const long = signRealtimeJwt({ sub: "abc", secret: SECRET, now: NOW, lifetimeSeconds: 86_400 });
    expect(long.claims.exp - iat).toBe(3600);
    const short = signRealtimeJwt({ sub: "abc", secret: SECRET, now: NOW, lifetimeSeconds: 600 });
    expect(short.claims.exp - iat).toBe(600);
  });

  it("is signed with the secret, and only that secret verifies it", () => {
    const { token } = signRealtimeJwt({ sub: "abc", secret: SECRET, now: NOW });
    expect(verifies(token, SECRET)).toBe(true);
    expect(verifies(token, `${SECRET}x`)).toBe(false);
  });

  it("refuses an empty sub or secret", () => {
    expect(() => signRealtimeJwt({ sub: "", secret: SECRET })).toThrow(/sub/);
    expect(() => signRealtimeJwt({ sub: "abc", secret: "" })).toThrow(/secret/);
  });
});
