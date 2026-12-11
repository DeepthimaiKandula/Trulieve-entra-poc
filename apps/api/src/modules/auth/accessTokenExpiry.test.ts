import { describe, expect, it } from "vitest";
import { resolveAccessTokenExpiry } from "./accessTokenExpiry.js";

const now = 1_700_000_000_000;

describe("resolveAccessTokenExpiry", () => {
  it("uses the ID token exp claim (seconds) as epoch milliseconds", () => {
    const exp = now / 1000 + 3600;

    expect(resolveAccessTokenExpiry({ idTokenExp: exp, expiresInSeconds: 5000, now })).toBe(exp * 1000);
  });

  it("falls back to expires_in when the ID token has no exp", () => {
    expect(resolveAccessTokenExpiry({ idTokenExp: undefined, expiresInSeconds: 1800, now })).toBe(
      now + 1800 * 1000,
    );
  });

  it("treats the token as already expired when Entra gave no expiry at all", () => {
    expect(resolveAccessTokenExpiry({ idTokenExp: undefined, expiresInSeconds: undefined, now })).toBe(now);
  });

  it("caps the lifetime with the dev setting, but never extends it", () => {
    const exp = now / 1000 + 3600;

    expect(resolveAccessTokenExpiry({ idTokenExp: exp, expiresInSeconds: 3600, devCapSeconds: 60, now })).toBe(
      now + 60_000,
    );
    expect(
      resolveAccessTokenExpiry({ idTokenExp: now / 1000 + 10, expiresInSeconds: 3600, devCapSeconds: 60, now }),
    ).toBe(now + 10_000);
  });
});
