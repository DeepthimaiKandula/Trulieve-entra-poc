import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";
const IV_BYTES = 12;
const KEY_BYTES = 32;

export interface TokenCipher {
  /** Encrypts text. `aad` is bound to the ciphertext: decrypt must receive the same value. */
  encrypt(plaintext: string, aad: string): string;
  /** Throws if the payload was tampered with, the key is wrong, or `aad` differs. */
  decrypt(payload: string, aad: string): string;
}

/**
 * AES-256-GCM (authenticated encryption) for secrets stored at rest, such as
 * the Microsoft refresh token inside a Redis session record.
 * Format: v1.<iv>.<auth tag>.<ciphertext> (each base64url).
 */
export function createTokenCipher(key: Buffer): TokenCipher {
  if (key.length !== KEY_BYTES) {
    throw new Error(`Encryption key must be ${KEY_BYTES} bytes.`);
  }

  return {
    encrypt(plaintext, aad) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(Buffer.from(aad));
      const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      return [VERSION, iv, cipher.getAuthTag(), ciphertext]
        .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
        .join(".");
    },

    decrypt(payload, aad) {
      const [version, iv, tag, ciphertext] = payload.split(".");
      if (version !== VERSION || !iv || !tag || !ciphertext) {
        throw new Error("Unsupported encrypted payload.");
      }
      const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
      decipher.setAAD(Buffer.from(aad));
      decipher.setAuthTag(Buffer.from(tag, "base64url"));
      return Buffer.concat([
        decipher.update(Buffer.from(ciphertext, "base64url")),
        decipher.final(),
      ]).toString("utf8");
    },
  };
}
