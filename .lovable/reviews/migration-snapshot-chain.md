# Migration snapshot chain: findings and proposed repair

Nothing below has been applied. Nothing in it touches the database.

## What the snapshots are in this project

Every snapshot file in `drizzle/migrations/meta/` has the same empty body
(`"tables": {}`, `"enums": {}`, `"policies": {}` and so on). That is by design: all
migrations here are hand-written SQL and `drizzle/schema.ts` is intentionally blank,
so a snapshot holds **no schema definitions**. The only thing that differs between the
files is two values: `id` and `prevId`. They form a linked list that must follow the
journal order.

## Current state

| Journal entry | Snapshot file | id | prevId |
|---|---|---|---|
| 0014_vip_coins_member_features | present | `5028c192…e188` | `5c836082…f78e` (0013) |
| 0015_vip_coins_balance_split | **missing** | – | – |
| 0016_vip_coins_balance_split_comments | present | `2ccc4e7f…4f53` | `5028c192…e188` (**0014**, skips 0015) |
| 0017_vip_coins_profile_designs | present | `5ec866d0…1152` | `2ccc4e7f…4f53` (0016) |
| 0018_coin_profile_design_active_owner_read | present | `b47ccbf7…b0b0` | `5ec866d0…1152` (0017) |
| 0019_enable_vip_coin_gifts | **missing** | – | – |

0000–0014 are an unbroken chain (each `prevId` equals the previous file's `id`).
20 journal entries, 18 snapshot files, no extra or unclaimed file.

## Why the chain broke (from Git history)

- **0015**: commit `d9ec22f4` (27 Dec, "chore(db): register VIP Coins balance split
  migration", made on GitHub) added the journal entry by hand and changed only
  `_journal.json`. No snapshot was created. Git has never contained a
  `0015_snapshot.json` in any commit.
- **0016**: commit `a26a74a5` (27 Dec) was created by the migration tool right after.
  It linked the new snapshot to the newest snapshot that existed, 0014, so its
  `prevId` jumps over 0015.
- **0019**: commit `fc2bca29` (29 Dec, GitHub pull request #27) added the SQL file and
  the journal entry by hand, again without a snapshot. Git has never contained a
  `0019_snapshot.json`.

So nothing was lost or corrupted; two entries were registered by hand without the
bookkeeping file the tool normally writes.

## Correct previous IDs

- 0015 must point to 0014: `prevId = 5028c192-80be-4c17-95ee-0a1c7c47e188`
- 0016 must point to the new 0015 (instead of 0014)
- 0019 must point to 0018: `prevId = b47ccbf7-1fec-4f26-93d3-8db9fbbaa0b0`

## Exact proposed changes (3 files, all in `drizzle/migrations/meta/`)

1. **Create `0015_snapshot.json`**: the same empty body as every other snapshot, a
   newly generated `id`, `prevId = 5028c192-80be-4c17-95ee-0a1c7c47e188`.
2. **Edit `0016_snapshot.json`**: one line, `prevId` changes from
   `5028c192-80be-4c17-95ee-0a1c7c47e188` to the new 0015 `id`. Its own `id`
   (`2ccc4e7f…`) should stay, so 0017 keeps pointing at it.
3. **Create `0019_snapshot.json`**: the same empty body, a newly generated `id`,
   `prevId = b47ccbf7-1fec-4f26-93d3-8db9fbbaa0b0`.

The two new `id` values are random and are generated when the repair runs; I will
report them, and the full before/after diff, right after.

## What stays untouched

- No snapshot is deleted (none is unclaimed: every one of the 18 files matches a
  journal entry).
- `_journal.json`: unchanged, all 20 entries kept.
- All 20 `.sql` migration files: unchanged.
- No schema definition is lost or copied from an unrelated file: the body copied into
  the two new files is the identical empty body all 18 existing files already have.
- The database: nothing runs on it. Migration 0019 stays pending.

## How it would be applied

With the migration-history repair tool, whose plan lists exactly these three paths
(`0015`, `0016`, `0019`) and no removals. Afterwards I check the diff against this
document; if it differs in any way (for example, if it rewrote other ids), I restore
the files from Git and report instead of continuing.

## Separate point to decide before migration 0019 itself

Besides switching gifts on and adding Rose (5), Coffee (10), Teddy Bear (25) and
Diamond (50), the file sets the **daily login reward from 0 to 5 coins**. Nobody is
credited automatically, but every member could then collect 5 free coins a day by
tapping the daily reward. Current live state: coins ON, daily reward 0, purchases OFF,
0 gifts in the catalogue, 5 wallets holding 45 free coins, 0 purchased, 7 transactions.
