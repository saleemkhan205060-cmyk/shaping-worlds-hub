import { describe, expect, test } from "bun:test";
import { deleteAccountData, type AccountDeletionClient } from "../../src/lib/account-deletion.server";

const UID = "user-1";

function fakeClient(opts: { removeFails?: boolean; filesSurvive?: boolean } = {}) {
  const calls: string[] = [];
  const files: Record<string, string[]> = { media: ["a.jpg"], "message-media": ["b.jpg"] };
  const done = (label: string) => {
    calls.push(label);
    return Promise.resolve({ error: null });
  };
  const client: AccountDeletionClient = {
    from: (table) => ({
      delete: () => ({
        eq: (col, val) => done(`delete ${table}.${col}=${val}`),
        in: (col, vals) => done(`delete ${table}.${col} in ${vals.join("|")}`),
      }),
      update: (values) => ({
        eq: (col, val) => done(`update ${table} ${JSON.stringify(values)} where ${col}=${val}`),
      }),
    }),
    storage: {
      from: (bucket) => ({
        list: async () => ({
          data: (files[bucket] ?? []).map((name) => ({ name, id: "file" })),
          error: null,
        }),
        remove: async (paths) => {
          calls.push(`remove ${bucket} ${paths.join(",")}`);
          if (opts.removeFails) return { error: new Error("storage down") };
          if (!opts.filesSurvive) files[bucket] = [];
          return { error: null };
        },
      }),
    },
    auth: {
      admin: {
        getUserById: async () => ({ data: { user: { email: "Person@Example.com" } }, error: null }),
        deleteUser: (id) => done(`deleteUser ${id}`),
      },
    },
  };
  return { client, calls };
}

describe("account deletion", () => {
  test("the account is not deleted when its files cannot be removed", async () => {
    const { client, calls } = fakeClient({ removeFails: true });
    await expect(deleteAccountData(client, UID)).rejects.toThrow("Your account was not deleted");
    expect(calls).not.toContain(`deleteUser ${UID}`);
    expect(calls.some((c) => c.startsWith("delete "))).toBe(false);
  });

  test("the account is not deleted while files still remain", async () => {
    const { client, calls } = fakeClient({ filesSurvive: true });
    await expect(deleteAccountData(client, UID)).rejects.toThrow("Your account was not deleted");
    expect(calls).not.toContain(`deleteUser ${UID}`);
  });

  test("Marketplace products are deleted with the account", async () => {
    const { client, calls } = fakeClient();
    await deleteAccountData(client, UID);
    expect(calls).toContain(`delete market_products.user_id=${UID}`);
    expect(calls.at(-1)).toBe(`deleteUser ${UID}`);
  });

  test("Marriage Profiles and photos are deleted before the Auth account", async () => {
    const { client, calls } = fakeClient();
    await deleteAccountData(client, UID);

    const photosDelete = `delete marriage_photos.user_id=${UID}`;
    const profileDelete = `delete marriage_profiles.user_id=${UID}`;
    const authDelete = `deleteUser ${UID}`;

    expect(calls).toContain(photosDelete);
    expect(calls).toContain(profileDelete);
    expect(calls.indexOf(photosDelete)).toBeLessThan(calls.indexOf(authDelete));
    expect(calls.indexOf(profileDelete)).toBeLessThan(calls.indexOf(authDelete));
  });
  test("filed reports are kept with the reporter's ID removed", async () => {
    const { client, calls } = fakeClient();
    await deleteAccountData(client, UID);
    for (const table of ["post_reports", "product_reports"]) {
      expect(calls).toContain(`update ${table} {"reporter_id":null} where reporter_id=${UID}`);
      expect(calls.some((c) => c.startsWith(`delete ${table}`))).toBe(false);
    }
  });

  test("email delivery records are deleted but the do-not-email list is kept", async () => {
    const { client, calls } = fakeClient();
    await deleteAccountData(client, UID);
    expect(calls).toContain("delete email_send_log.recipient_email in Person@Example.com|person@example.com");
    expect(calls).toContain("delete email_unsubscribe_tokens.email in Person@Example.com|person@example.com");
    expect(calls.some((c) => c.includes("suppressed_emails"))).toBe(false);
  });
});
