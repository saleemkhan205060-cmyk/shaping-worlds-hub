# VIP Life implementation roadmap

## Google Sign Up email selection
- [x] Separate Google account selection from Sign Up authentication on web and Android; fill only Email and preserve existing Sign In.
- [x] Controlled web/native browser checks verify no account/session is created by selection, manual fields and Terms acceptance remain required, and Sign In still exchanges the token; 165 tests pass, preview build OK.
- [ ] Verify the real Google account chooser and physical Android behavior (requires a Google account/device; no real authentication performed during controlled checks).

## Approved global translation implementation
- [x] Capture and verify the unchanged 195-country baseline and all 92 approved targets; keep revised defaults staged, not active.
- [x] Generate a repeatable full-app candidate inventory (3,389 records across 117 files); classify and approve records before key completion.
- [x] Extract all 17 existing dictionaries unchanged; add tested interpolation, text isolation, plural/formatter capability checks and all-target release readiness safeguards.
- [ ] Classify the candidate inventory and integrate every app-owned UI string with a complete English source dictionary (incomplete; implementation must continue).
  - [x] Connect password recovery, sharing, comments and post-privacy wording to 55 additional English templates; stage Urdu and Swedish drafts without activating partial languages.
  - [x] Verify release readiness against actual bundled dictionaries, missing keys, parameters and unreviewed English-identical text, not status flags alone.
  - [x] Generate an all-92-target review pack with source-key locations, including dynamic preset keys, explicit category maps and conditional keys; current 281-key source remains incomplete.
  - [ ] Continue source classification and translation wiring across remaining screens, dialogs, options, errors and formatting; unfinished implementation, not awaiting another scope approval.
  - [x] Connect text-post composer/editor and video-cover picker, including preset labels and known surfaced errors; preserve saved style IDs and original text.
  - [x] Connect sign-in/signup and account-settings wording without changing consent, authentication or stored values; stage draft translations only.
  - [x] Verify signed-in local video-cover capture and readback, account-settings links, public signup consent, all 37 preset source locations and 20 localization tests; preview build OK.
  - [x] Connect upload and media actions to 44 additional source templates, with staged Urdu/Swedish drafts; preserve canonical categories, moderation, sharing, reporting/deletion permissions and original captions/titles.
  - [x] Verify signed-in upload privacy/category controls, original title/caption preservation, video-cover save/readback and real feed action-menu open/cancel; 22 localization tests pass, all seven mapped upload keys trace to source, preview build OK and zero browser page errors. No posts, reports or deletions submitted during checks.
  - [x] Connect Home feed wording, accessibility labels, preset controls and compact time displays to translation templates; stage 51 Urdu/Swedish draft templates without activation and preserve canonical post values, original errors and user content.
  - [x] Verify signed-in Home tabs, text styling, original composer text and privacy controls with real feed readback; zero browser page errors, preview build OK and 24 localization tests pass. No post/like/privacy writes submitted; the existing header search opens a separate page, so Home inline search was not tested.
  - [x] Connect capture/editor/player controls, dedicated search page and account-edit to translation templates; stage 199 additional Urdu/Swedish draft keys without activation; preserve filter/aspect IDs, stored select values (gender, marital status, religion, email privacy, country), permissions, moderation and user content.
  - [x] Verify signed-in search page (tabs, query sync, results readback) and account-edit (all fields load with original stored values, no saves submitted); zero browser page errors, preview build OK and 31 localization tests pass.
  - [x] Connect messages/inbox, notifications and profile pages to translation templates; stage 127 additional Urdu/Swedish draft keys without activation; preserve message content, stored reply prefixes, permissions, moderation and user content. The message composer now uses a data attribute instead of its placeholder for height reset, so translated placeholders cannot break it.
  - [x] Verify signed-in notifications page, inbox list, open chat composer (typed draft preserved, nothing sent) and profile page with real readback; zero browser page errors, preview build OK and 37 localization tests pass.
  - [ ] Next batch: marriage section, videos page, comments sheet, share sheet, edit-post dialog and remaining dialogs/options/errors; preserve permissions and user content.
- [ ] Complete all 92 dictionaries and reviewed plural/formatting data, including rare-language targets (incomplete; implementation and qualified translation review required); do not release a partial set.
  - [ ] Extend beyond the current 607-key English/Urdu/Swedish staged source and 15 legacy navigation-only dictionaries; 74 targets have no bundled draft yet. No language has completed full-app coverage or review; readiness reports 9,304 unmet checks against the expanded source.
- [ ] Obtain native-speaker review for all targets and approved localized legal copy/artwork (requires qualified reviewers and approved content).
- [ ] Run complete coverage and signed-in web regression checks; verify physical Android behavior (requires device access).
- [ ] Activate all approved country defaults together only after every release gate passes (blocked by full dictionaries, content review and regression/device evidence).

## Country-language investigation (no app changes)
- [x] Finalize and cross-check all 195 mappings against the complete 92-target registry (17 retained + 75 additional); identify confirmation choices and require full-target translation/testing before rollout. Await user review before any implementation.
- [x] Recommend a default UI language for each of the 195 existing countries, document multilingual alternatives, and list required translations/files; preserve selector and persistence. Mapping remains proposed for review, not applied.

## Android verification

- [x] Inspect message sizing, native window configuration, and Capacitor inset handling.
- [x] Obtain approval for the isolated Android keyboard/insets fix.
- [x] Implement one native inset owner with version-aware resizing; keep web and messaging logic unchanged.
- [x] Add focused inset calculation tests and run available verification (six JUnit tests passed; native helper compiled against Android/AndroidX; preview build OK).
- [x] Recover the existing Android build with Node 22.22.0, Java 21, and SDK 36; Capacitor build/sync/verification passed, custom native and authored web files unchanged, seven unit tests passed, and signed debug APK assembled at android/app/build/outputs/apk/debug/app-debug.apk. Release signing configuration untouched.
- [ ] Install the debug APK on a physical Android device (requires device access).
- [ ] Verify keyboard/composer alignment and existing messaging flows on physical Android devices (requires rebuilt APK and device testing).

## Private post visibility
- [x] Enforce private post visibility across database RLS (posts, comments, likes, shares), public feeds (Home, Videos, Search, other profiles), Realtime INSERT/UPDATE, and upload quick-button state while keeping Admin Panel server functions working.

## Home Feed video sound toggle
- [x] Add a bottom-right Speaker On / Mute toggle icon on Home Feed videos in `src/components/HomeFeed.tsx` while keeping single-video playback, Android compatibility, fullscreen tap, and More menu unchanged.
## Private chat media (approved 2026-12-11)
- [x] Chat-only safety check with retries and hold-on-failure, 18+ confirmation, blur with tap-to-view, Report and Block in chat; storage for check records and 18+ confirmations.
- [x] Published the app, applied the strict send rule and storage tightening (migration `0007_enforce_chat_media_send_rules`) and verified the live database. Not checked: a full sensitive send between two real 18+ users, and the Android app.
- [ ] Owner: add the 18+ and prohibited-content wording to the Terms and update the Play Console content rating.
- [ ] New Android build so the installed app shows blur, 18+ confirmation, Report and Block (needs the GitHub build workflow).

## Build 62 artifact verification (read-only)
- [x] Traced both permissions to `facebook-core:18.1.3`, pulled in by `@capgo/capacitor-social-login` through `facebook-login:18.1.3`; they support Meta's optional Privacy Sandbox features, are unused by VIP Life code, and are not required for AdMob serving or UMP consent. No code or permissions changed.
- [x] Inspected uploaded Build 62 `app-release-2.aab`: versionCode 62/versionName 1.0.57; AD_ID, ACCESS_ADSERVICES_AD_ID and ACCESS_ADSERVICES_ATTRIBUTION absent; only the two reported AdServices permissions remain. A fresh workflow-equivalent build of application commit `6b7dbef4` matched all 29 AAB web files byte-for-byte; current main `01dd6b92` changes only this roadmap. Native AdMob, UMP and KeyboardInsets classes are present. No upload, publication or database rule applied.

## New-user signup Terms step
- [x] Investigate existing signup, Terms loading and Android legal requests; explain the minimal implementation.
- [x] Add an email-signup-only full-page Terms step without changing Sign In or Google Sign-In.
- [x] Verify acceptance gating, entered-detail preservation, legal loading and existing tests without creating a real account; website and simulated Android passed, 146 existing tests passed.

## Sign Up details in Profile
- [x] Age, Gender and Country saved to profile details at account creation, shown on Profile, editable in Edit Profile, and used as Marriage Profile starting values; 155 tests and preview checks passed.
- [ ] Confirm with one real new email sign-up that the three values appear on the new profile (needs a real new account).

## Marriage Profile consent
- [x] Edit Profile no longer creates or changes a Marriage Profile; creation only from the Marriage section with explicit agreement, always pending; database rule tested in a trial run that was undone; 161 tests and preview checks passed.
- [ ] Publish the website and release a new Android build so members get the consent step; until then, creating a new Marriage Profile from the live site or installed app says "saved" but creates nothing.

## VIP Coins (approved 2026-12-26)
- [x] Coin engine in the database (settings, rewards, packages, spend items, wallets, append-only transactions), switched off and empty; balances change only through the adjustment routine; extra default table permissions removed (migrations `0012`, `0013`).
- [x] Admin Panel "VIP Coins" page with General, Rewards, Packages, Spend, Wallets and Transactions tabs; admin-only server functions; adjustments logged with admin ID, amount and reason.
- [ ] Member-facing earning (daily claim, referral links, post rewards) and spending (gifts, boosts, VIP features): not built; each needs the owner's approval and, for Android, a new release.
- [ ] Coin purchases: locked until payment integration and Google Play Billing compliance are reviewed.
- [x] Signed-in temporary non-admin is redirected Home; actual coin configuration, wallet and transaction reads and adjustment requests refuse that member with an admin-only error.
- [x] Account deletion page clearly explains permanent deletion of the VIP Coins balance and transaction history; verified in the running preview.
- [x] Real Admin Panel +1 credit and -1 reversal on a temporary test account verified in the ledger and audit logs; removed only the temporary profile and two test audit records. Final counts: 0 wallets, transactions and adjustment logs; system OFF, purchases OFF, all rewards 0 and disabled.

## Wallet screenshot match
- [x] Match the supplied Wallet reference layout while retaining real balances, history and earning/spending/design actions; generated coin-stack artwork replaces the wallet illustration.
- [x] Verify desktop and mobile appearance and read-only browser interactions; no publication or Android release. Earn, Spend, Explore, history expansion and information checked with no Coin mutations or browser errors.

## Migration bookkeeping and gifts migration 0019
- [x] Investigate why snapshots 0015, 0016 and 0019 do not chain in journal order (read-only); findings and exact proposed changes in `.lovable/reviews/migration-snapshot-chain.md`.
- [x] Repair the snapshot chain: 0015 and 0019 snapshots created, 0016 link corrected; chain valid for all 20 entries, database untouched.
- [x] Applied `0019_enable_vip_coin_gifts` (29 Dec, with companion `0020` table note): four gifts live, daily reward 0, purchases OFF, wallets and transactions unchanged.

## Google Play Billing for VIP Coins (staging)
- [ ] Billing migration, server verification and tests are being built in the draft "VIP Coins Play Billing staging" (own test database, no live data). Main project and live database unchanged; purchases stay OFF.
- [ ] Waits on the owner: Play Console coin products (IDs and prices), a licence tester account, and the Google Play service-account key as a project secret; then a real test purchase on an internal-testing Android build.
- [ ] Owner reviews the draft's migration SQL before the draft is accepted (accepting applies the structure change to the live database at once).

## VIP Coins production migrations 0022–0027 (requested 31 Dec)
- [x] Live migration record checked: 22 journal entries, 22 recorded rows, every file hash matches, `0021` recorded; nothing to repair on the live database (the missing `0021` record was in the staging draft's test database).
- [x] Originals found on GitHub PR #34 (branch `feat/vip-coins-secure-retry-rtdn`, head `90d1ca8b`, not merged): journal's first 22 entries identical to main, snapshot chain valid, all six apply in order after 0012–0021 in a throwaway database; purchase, gift-reward, refund and permission tests pass with the gate OFF.
- [ ] Open defect in `0027`: a member with a refund reversal cannot delete their account (RESTRICT links plus the no-delete rule). Waits on the owner's decision before anything reaches production.
- [ ] Waits on the owner: how the files enter this project (merge PR #34, or migration files only). Nothing applied to production; purchase gate untouched.
- [ ] Owner decisions (31 Dec): bring in the six PR #34 migration files only (no app or Android code); fix the 0027 account-deletion defect with a follow-up step that keeps the refund record without the member's identity. Apply in order, verify each, purchase gate stays OFF.
- [x] Applied `0022`–`0027` to production one at a time from the unchanged PR #34 originals (31 Dec, 20:33–20:38 UTC); each verified; purchase gate OFF and lock present.
- [x] `0028` account-deletion fix applied to the live database on 1 Jan 2027 as `0030_refund_reversal_account_deletion` (byte-identical SQL; the original `0028` entry was dated before `0027`, so the runner skipped it; its row is now recorded too). Live structure matches the tested copy; data, settings and the purchase lock unchanged.

## Google Play Billing handlers on the app's own server
- [x] Refund notifications and consume retry moved to server routes using the built-in server access; Worker schedule removed; runbook updated. Purchases stay OFF.
- [ ] Consume retry schedule (runs only while purchases wait): waits on owner approval, since it adds a scheduling credential and a job to the live database.
- [x] Billing secrets: all five saved (1 Jan). Google accepts the Play key and it can read voided purchases; no code change was needed.
- [ ] Owner: create the coin products in Play Console (none exist yet); matching packages in the app (`coin_packages` is empty) wait on the product IDs, coin amounts and prices.
- [x] Migration 0028 (account deletion after a reversed refund): applied 1 Jan 2027.
- [ ] `0029_profile_design_account_deletion`: owner decided NOT to apply (tests showed a design owner can already delete their account). Its journal entry is dated before `0027`, has no history row and never runs. Waits on the owner: record it as handled, or remove it. Do not apply it.
- [ ] PR #34's automated check still expects strict refund links and will fail until updated.
