import { describe, expect, it } from "bun:test";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { playTokenKey } from "../../src/lib/play-token-key.server";

describe("purchase token encryption key", () => {
  it("uses a 64-character hexadecimal value as the key itself", () => {
    expect(playTokenKey("ab".repeat(32))?.toString("hex")).toBe("ab".repeat(32));
  });
  it("turns a generated 64-character secret into a stable 32-byte key", () => {
    const secret = "Zx9".repeat(21) + "Q";
    const a = playTokenKey(secret), b = playTokenKey(secret);
    expect(a?.length).toBe(32);
    expect(a?.equals(b!)).toBe(true);
    expect(playTokenKey(secret.slice(0, -1) + "R")?.equals(a!)).toBe(false);
  });
  it("refuses a missing or short value", () => {
    expect(playTokenKey(undefined)).toBeNull();
    expect(playTokenKey("")).toBeNull();
    expect(playTokenKey("short-secret")).toBeNull();
  });
  it("decrypts what it encrypted with the same secret", () => {
    const key = playTokenKey("Zx9".repeat(21) + "Q")!;
    const nonce = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key, nonce);
    const packed = Buffer.concat([c.update("token-123", "utf8"), c.final(), c.getAuthTag()]);
    const d = createDecipheriv("aes-256-gcm", key, nonce);
    d.setAuthTag(packed.subarray(packed.length - 16));
    expect(Buffer.concat([d.update(packed.subarray(0, packed.length - 16)), d.final()]).toString("utf8")).toBe("token-123");
  });
});
