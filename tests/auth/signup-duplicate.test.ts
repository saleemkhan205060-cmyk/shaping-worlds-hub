import { describe, expect, test } from "bun:test";
import { isDuplicateSignup } from "../../src/lib/signup-duplicate";
import { accountEnglish } from "../../src/lib/locales/account-en";

describe("one account per email address", () => {
  test("a placeholder user with no identities means the email already has an account", () => {
    expect(isDuplicateSignup({ user: { identities: [] } }, null)).toBe(true);
  });
  test("an 'already exists' answer means the email already has an account", () => {
    expect(isDuplicateSignup(null, { code: "user_already_exists" })).toBe(true);
    expect(isDuplicateSignup(null, { code: "email_exists" })).toBe(true);
    expect(isDuplicateSignup(null, { message: "User already registered" })).toBe(true);
  });
  test("a newly created account is not a duplicate", () => {
    expect(isDuplicateSignup({ user: { identities: [{ provider: "email" }] } }, null)).toBe(false);
    expect(isDuplicateSignup({ user: {} }, null)).toBe(false);
    expect(isDuplicateSignup({ user: null }, null)).toBe(false);
  });
  test("other failures are not reported as an existing account", () => {
    expect(isDuplicateSignup({ user: { identities: [] } }, { code: "weak_password" })).toBe(false);
    expect(isDuplicateSignup(null, { status: 429, message: "rate limit" })).toBe(false);
  });
  test("the member sees the agreed message", () => {
    expect(accountEnglish["auth.existingAccount"]).toBe("This email is already registered. Please Sign In.");
  });
});
