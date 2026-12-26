/** An editable email hint only, never proof of identity or email confirmation.
 * Account creation still uses email/password signup and its email verification.
 */
export function googleSignupEmail(credential: string): string {
  try {
    const payload = credential.split(".")[1];
    if (!payload) throw new Error();
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const claims: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!claims || typeof claims !== "object" || !("email" in claims)) throw new Error();
    const email = typeof claims.email === "string" ? claims.email.trim() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error();
    return email;
  } catch {
    throw new Error("Google account selection did not return an email address");
  }
}