import { describe, expect, test } from "bun:test";
import { googleSignupEmail } from "../../src/lib/google-signup-email";

function credential(claims: unknown) {
  return `header.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.signature`;
}

describe("Google Sign Up email hint", () => {
  test("returns only Email, not Google's name or other profile details", () => {
    expect(googleSignupEmail(credential({ email: "chosen@example.com", name: "Google Name", age: 42 })))
      .toBe("chosen@example.com");
  });
  test("email remains an editable hint, not an authenticated identity", () => {
    expect(googleSignupEmail(credential({ email: " chosen@example.com ", email_verified: false })))
      .toBe("chosen@example.com");
  });
  test("decodes a UTF-8 email", () => {
    expect(googleSignupEmail(credential({ email: "élise@example.com" }))).toBe("élise@example.com");
  });
  test("missing, invalid and malformed emails cannot fill the form", () => {
    for (const token of ["", "invalid.token", credential(null), credential({}), credential({ email: 42 }), credential({ email: "not-an-email" })]) {
      expect(() => googleSignupEmail(token)).toThrow("Google account selection did not return an email address");
    }
  });
});