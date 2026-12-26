/**
 * Reads the account service's own answer to a Sign Up request. The service
 * allows one account per email address: for an address that already has an
 * account it creates nothing and answers either with an "already exists"
 * error or with a placeholder user that has an empty `identities` list.
 * The browser never decides this itself.
 */
export function isDuplicateSignup(
  data: { user?: { identities?: unknown } | null } | null | undefined,
  error: unknown,
): boolean {
  if (error) {
    const authError = error as { code?: unknown; message?: unknown };
    const code = String(authError.code ?? "");
    const message = String(authError.message ?? "");
    return (
      code === "user_already_exists" ||
      code === "email_exists" ||
      /already registered|already exists/i.test(message)
    );
  }
  const identities = data?.user?.identities;
  return Array.isArray(identities) && identities.length === 0;
}
