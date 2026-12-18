// Removes everything that belongs to one account. Runs with the privileged
// client, after the caller has been verified as the account's owner.

type QueryResult = PromiseLike<{ error: unknown }>;
type TableQuery = {
  delete(): { eq(col: string, val: string): QueryResult; in(col: string, vals: string[]): QueryResult };
  update(values: Record<string, unknown>): { eq(col: string, val: string): QueryResult };
};
type Bucket = {
  list(
    prefix: string,
    options: { limit: number; offset: number },
  ): PromiseLike<{ data: Array<{ name: string; id: string | null }> | null; error: unknown }>;
  remove(paths: string[]): PromiseLike<{ error: unknown }>;
};
export type AccountDeletionClient = {
  from(table: string): TableQuery;
  storage: { from(bucket: string): Bucket };
  auth: {
    admin: {
      getUserById(id: string): PromiseLike<{ data: { user: { email?: string } | null }; error: unknown }>;
      deleteUser(id: string): PromiseLike<{ error: unknown }>;
    };
  };
};

export const ACCOUNT_FILE_BUCKETS = ["media", "message-media"] as const;

// Rows removed with the account.
const DELETE_STEPS: Array<[table: string, column: string]> = [
  ["messages", "sender_id"],
  ["messages", "recipient_id"],
  ["follows", "follower_id"],
  ["follows", "following_id"],
  ["user_blocks", "blocker_id"],
  ["user_blocks", "blocked_id"],
  ["marriage_photos", "user_id"],
  ["marriage_profiles", "user_id"],
  ["market_products", "user_id"],
];

// Reports stay for safety review, without the reporter's ID.
const ANONYMIZE_REPORTS = ["post_reports", "product_reports"] as const;

// Email records removed with the account. The "do not email" list
// (suppressed_emails) is deliberately kept so the address is never emailed again.
const EMAIL_RECORDS: Array<[table: string, column: string]> = [
  ["email_send_log", "recipient_email"],
  ["email_unsubscribe_tokens", "email"],
];

const DATA_ERROR = "Could not delete your account data. Please try again.";
const FILES_ERROR = "Could not delete your uploaded files. Your account was not deleted. Please try again.";
const ACCOUNT_ERROR = "Could not delete your account. Please try again.";

async function listAccountFiles(bucket: Bucket, uid: string): Promise<string[]> {
  const paths: string[] = [];
  const walk = async (prefix: string, depth: number): Promise<void> => {
    if (depth > 5) return;
    let offset = 0;
    for (;;) {
      const { data, error } = await bucket.list(prefix, { limit: 1000, offset });
      if (error) throw error;
      if (!data?.length) return;
      for (const item of data) {
        const full = `${prefix}/${item.name}`;
        if (item.id) paths.push(full);
        else await walk(full, depth + 1);
      }
      if (data.length < 1000) return;
      offset += 1000;
    }
  };
  await walk(uid, 0);
  return paths;
}

export async function deleteAccountData(admin: AccountDeletionClient, uid: string): Promise<void> {
  const fail = (message: string, where: string, cause: unknown): never => {
    console.error(`deleteOwnAccount: ${where}`, cause);
    throw new Error(message);
  };

  const { data: found, error: lookupError } = await admin.auth.admin.getUserById(uid);
  if (lookupError || !found?.user) fail(ACCOUNT_ERROR, "lookup", lookupError);
  const email = found?.user?.email?.trim();

  // Files first: the account is only removed once its files are confirmed gone.
  for (const name of ACCOUNT_FILE_BUCKETS) {
    const bucket = admin.storage.from(name);
    try {
      const paths = await listAccountFiles(bucket, uid);
      for (let i = 0; i < paths.length; i += 500) {
        const { error } = await bucket.remove(paths.slice(i, i + 500));
        if (error) throw error;
      }
      const left = await listAccountFiles(bucket, uid);
      if (left.length) throw new Error(`${left.length} files remain`);
    } catch (e) {
      fail(FILES_ERROR, `storage ${name}`, e);
    }
  }

  for (const [table, column] of DELETE_STEPS) {
    const { error } = await admin.from(table).delete().eq(column, uid);
    if (error) fail(DATA_ERROR, `${table}.${column}`, error);
  }

  for (const table of ANONYMIZE_REPORTS) {
    const { error } = await admin.from(table).update({ reporter_id: null }).eq("reporter_id", uid);
    if (error) fail(DATA_ERROR, `${table}.reporter_id`, error);
  }

  if (email) {
    const addresses = Array.from(new Set([email, email.toLowerCase()]));
    for (const [table, column] of EMAIL_RECORDS) {
      const { error } = await admin.from(table).delete().in(column, addresses);
      if (error) fail(DATA_ERROR, `${table}.${column}`, error);
    }
  }

  const { error } = await admin.auth.admin.deleteUser(uid);
  if (error) fail(ACCOUNT_ERROR, "auth delete", error);
}
