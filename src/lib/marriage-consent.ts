/**
 * A Marriage Profile is opt-in. It is created only from the Marriage section,
 * only after the member explicitly agrees, and it always starts as "pending"
 * (hidden from other members) until an admin approves it. The database
 * enforces the same rules (trigger `marriage_profiles_consent_guard`); these
 * browser-safe helpers keep the screens in step with it.
 */

export type MarriageProfileState = {
  status?: string | null;
  consented_at?: string | null;
} | null | undefined;

export type MarriageListing = "none" | "pending" | "approved" | "not_listed";

/** Consent is asked once: when the member has no Marriage Profile yet. */
export function needsMarriageConsent(existing: MarriageProfileState): boolean {
  return !existing;
}

/** A first Marriage Profile may be sent only with the member's agreement. */
export function canSubmitMarriageProfile(
  existing: MarriageProfileState,
  agreed: boolean,
): boolean {
  return !needsMarriageConsent(existing) || agreed === true;
}

/** Only an approved profile is shown to other members. */
export function marriageListing(existing: MarriageProfileState): MarriageListing {
  if (!existing) return "none";
  if (existing.status === "approved") return "approved";
  if (existing.status === "pending") return "pending";
  return "not_listed";
}

/**
 * What a first submission adds to the form values. Status is never sent:
 * the database sets "pending" and only an admin can change it.
 */
export function marriageConsentFields(now: Date): { consented_at: string } {
  return { consented_at: now.toISOString() };
}

/** Edit Profile value first; an older Marriage Profile value only when never saved. */
export function profileDetailOrFallback(
  profileValue: string | null | undefined,
  marriageValue: string | null | undefined,
): string | null {
  if (profileValue != null) return profileValue;
  return marriageValue ?? null;
}
