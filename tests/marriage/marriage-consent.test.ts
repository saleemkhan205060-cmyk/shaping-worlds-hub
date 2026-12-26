import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  canSubmitMarriageProfile,
  marriageConsentFields,
  marriageListing,
  needsMarriageConsent,
  profileDetailOrFallback,
} from "../../src/lib/marriage-consent";

describe("Marriage Profile consent", () => {
  test("a first Marriage Profile needs explicit agreement", () => {
    expect(needsMarriageConsent(null)).toBe(true);
    expect(canSubmitMarriageProfile(null, false)).toBe(false);
    expect(canSubmitMarriageProfile(null, true)).toBe(true);
  });

  test("an existing Marriage Profile is edited without asking again", () => {
    const existing = { status: "approved", consented_at: null };
    expect(needsMarriageConsent(existing)).toBe(false);
    expect(canSubmitMarriageProfile(existing, false)).toBe(true);
  });

  test("only an approved profile counts as listed", () => {
    expect(marriageListing(null)).toBe("none");
    expect(marriageListing({ status: "pending" })).toBe("pending");
    expect(marriageListing({ status: "approved" })).toBe("approved");
    expect(marriageListing({ status: "rejected" })).toBe("not_listed");
    expect(marriageListing({ status: "suspended" })).toBe("not_listed");
  });

  test("a submission records consent and never sends a status", () => {
    const fields = marriageConsentFields(new Date("2026-12-26T07:00:00Z"));
    expect(fields).toEqual({ consented_at: "2026-12-26T07:00:00.000Z" });
    expect("status" in fields).toBe(false);
  });
});

describe("Edit Profile never touches the Marriage Profile", () => {
  const source = readFileSync("src/routes/account-edit.tsx", "utf8");

  test("Edit Profile only reads the Marriage Profile", () => {
    const uses = source.split('.from("marriage_profiles")').slice(1);
    expect(uses.length).toBeGreaterThan(0);
    for (const use of uses) {
      const call = use.slice(0, 200);
      expect(call).toContain(".select(");
      expect(call).not.toMatch(/\.(upsert|insert|update|delete)\(/);
    }
  });

  test("City, Living In and Religion prefer the profile's own value", () => {
    expect(profileDetailOrFallback("Lahore", "Karachi")).toBe("Lahore");
    expect(profileDetailOrFallback("", "Karachi")).toBe("");
    expect(profileDetailOrFallback(null, "Karachi")).toBe("Karachi");
    expect(profileDetailOrFallback(undefined, undefined)).toBe(null);
  });
});
