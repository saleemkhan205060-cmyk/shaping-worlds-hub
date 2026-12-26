/**
 * Age, Gender and Country are asked at Sign Up and kept in the member's
 * profile details. These browser-safe helpers hold the shared rules so Sign Up,
 * Edit Profile, the Profile page and the Marriage Profile agree.
 */

export const PROFILE_AGE_MIN = 18;
export const PROFILE_AGE_MAX = 100;

/** Every age a member may choose, youngest first. */
export const PROFILE_AGES: readonly number[] = Array.from(
  { length: PROFILE_AGE_MAX - PROFILE_AGE_MIN + 1 },
  (_, i) => PROFILE_AGE_MIN + i,
);

export type ParsedProfileAge =
  | { ok: true; age: number | null }
  | { ok: false };

/** Empty means "not given"; anything else must be a whole number from 18 to 100. */
export function parseProfileAge(value: string): ParsedProfileAge {
  const text = value.trim();
  if (!text) return { ok: true, age: null };
  if (!/^\d{1,3}$/.test(text)) return { ok: false };
  const age = Number(text);
  if (age < PROFILE_AGE_MIN || age > PROFILE_AGE_MAX) return { ok: false };
  return { ok: true, age };
}

/** The profile's own age wins; an older Marriage Profile age is the fallback. */
export function resolveProfileAge(
  profileAge: number | null | undefined,
  marriageAge: number | null | undefined,
): number | null {
  return profileAge ?? marriageAge ?? null;
}

/**
 * A list for a dropdown that always contains the stored value, so opening and
 * saving a form never silently clears a value the list does not know.
 */
export function optionsIncluding(
  options: readonly string[],
  stored: string,
): readonly string[] {
  const value = stored.trim();
  if (!value || options.includes(value)) return options;
  return [value, ...options];
}

export type ProfileBasics = {
  age: number | null | undefined;
  gender: string | null | undefined;
  country: string | null | undefined;
};

/**
 * Marriage Profile starting values: what the Marriage Profile already holds is
 * kept; only missing Age, Gender or Country are taken from the profile.
 */
export function marriageBasicsFromProfile(
  marriage: ProfileBasics | null | undefined,
  profile: ProfileBasics | null | undefined,
  maxAge: number = PROFILE_AGE_MAX,
): { age: string; gender: string; country: string } {
  const profileAge =
    profile?.age != null && profile.age >= PROFILE_AGE_MIN && profile.age <= maxAge
      ? profile.age
      : null;
  const age = marriage?.age ?? profileAge;
  return {
    age: age != null ? String(age) : "",
    gender: marriage?.gender?.trim() || profile?.gender?.trim() || "",
    country: marriage?.country?.trim() || profile?.country?.trim() || "",
  };
}
