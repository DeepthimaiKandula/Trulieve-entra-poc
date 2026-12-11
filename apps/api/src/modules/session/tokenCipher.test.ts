import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createTokenCipher } from "./tokenCipher.js";

const cipher = createTokenCipher(randomBytes(32));

describe("createTokenCipher", () => {
  it("round-trips text and never contains the plaintext", () => {
    const encrypted = cipher.encrypt("my-refresh-token", "session-1");

    expect(encrypted).not.toContain("my-refresh-token");
    expect(cipher.decrypt(encrypted, "session-1")).toBe("my-refresh-token");
  });

  it("produces different ciphertext each time (random IV)", () => {
    expect(cipher.encrypt("same", "id")).not.toBe(cipher.encrypt("same", "id"));
  });

  it("refuses a payload bound to a different session id", () => {
    const encrypted = cipher.encrypt("secret", "session-1");

    expect(() => cipher.decrypt(encrypted, "session-2")).toThrow();
  });

  it("refuses tampered ciphertext and the wrong key", () => {
    const encrypted = cipher.encrypt("secret", "id");
    const [version, iv, tag, ciphertext] = encrypted.split(".");
    const flipped = `${ciphertext!.slice(0, -2)}${ciphertext!.endsWith("AA") ? "BB" : "AA"}`;

    expect(() => cipher.decrypt([version, iv, tag, flipped].join("."), "id")).toThrow();
    expect(() => createTokenCipher(randomBytes(32)).decrypt(encrypted, "id")).toThrow();
  });

  it("rejects a key that is not 32 bytes", () => {
    expect(() => createTokenCipher(randomBytes(16))).toThrow(/32 bytes/);
  });
});
