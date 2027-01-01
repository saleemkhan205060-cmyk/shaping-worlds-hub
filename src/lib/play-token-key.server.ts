import { createHash } from "node:crypto";

// The one place that turns VIP_PLAY_TOKEN_ENCRYPTION_KEY into the 32-byte
// AES-256-GCM key, so encryption and both decryption paths can never disagree.
// A 64-character hexadecimal value is used as the key itself; any other value
// of 43+ characters (256 bits of randomness or more, as the generated project
// secret is) is hashed with SHA-256. Anything shorter is refused.
export function playTokenKey(value: string | undefined | null): Buffer | null {
  if (!value) return null;
  if (/^[a-f0-9]{64}$/i.test(value)) return Buffer.from(value, "hex");
  if (value.length < 43) return null;
  return createHash("sha256").update(value, "utf8").digest();
}
