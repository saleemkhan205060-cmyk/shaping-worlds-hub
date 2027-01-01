# Native Android layout

- Keep keyboard/system-bar sizing owned by `KeyboardInsets`: Android 11+ uses explicit native insets, older Android uses decor `adjustResize`, and the Capacitor parent listener is replaced rather than stacked; this prevents duplicate keyboard space without changing shared web messaging code.
- Scope Android-only layout corrections to `isAndroidNativeShell()` in `src/lib/native-plugins.ts` and keep them width-bounded (row fills its container, items shrink with `min-w-0`) instead of wrapping, so browser markup and system font scaling stay untouched.

# Global localization

- Keep the approved country catalog and target registry in `src/lib/country-languages.ts`, separate from the live selector until the all-target release gate passes; this prevents incomplete country defaults from reaching users.
- Stage bundled dictionaries in `src/lib/locales/` with explicit review status and use `scripts/audit-localization.mjs` to inventory source text and check readiness; missing keys, unreviewed content, and English fallback never constitute completed translation.
- Keep interpolation, plural selection, and formatter capability checks in browser-safe pure localization helpers; no DOM scanning or language-switch network requests are permitted because native/mobile safety behavior must remain unchanged.
- Validate release readiness against staged dictionary contents as well as review flags; absent dictionaries and unreviewed English-identical strings must remain blockers, and the generated review pack must trace keys to source locations.
- Record dynamic translation-key patterns separately in the source inventory and expand them in the review pack; preset IDs must remain unchanged and every permitted key domain still requires explicit verification.
- Keep upload category display keys in a browser-safe mapping separate from canonical post values; translating labels must never change stored categories.
- Keep compact feed elapsed-time selection in a tested browser-safe helper; localization must preserve its existing thresholds and never rewrite post timestamps.
# Native ads

- AdMob native ads render only in the Android shell via `src/lib/native-ad.ts`, guarded by `hasNativePlugin("AdMobNextGen")`; web/SSR never loads the plugin or renders ad spaces.
- The ad plugin cannot move an ad (each `showNativeAd` is a new request), so request rules live in the tested `src/lib/native-ad-policy.ts`: UMP consent before `initialize`, then one request per settled, fully visible, uncovered space with a minimum interval; scroll handlers must never call `showNativeAd` directly, because that floods ad requests.
- The AdSense web script is website-only: `__root.tsx` skips it when `VITE_NATIVE_SHELL` is set and `capacitor/index.html` never carries it, because web ads in an unregistered WebView break Google's policy. Ad failures are logged through `logAdIssue` (tag `[VIP Ads]`), never swallowed, and a failed consent check or start-up is retried on the schedule in `native-ad-policy.ts` without ever requesting an ad before consent answers.

# Private chat media

- Every chat attachment is cleared only by `runChatMediaCheck` in `src/lib/chat-moderation.server.ts`, which records a pass in `message_media_checks`; photos and videos get the safety verdict, voice notes and documents are read from their real bytes (`sniffChatFileKind`) and refused as `wrong_type` when they are really a photo or video; every failure returns `unchecked` and holds the file, because nothing may be sent without a successful check.
- Keep `chatAttachmentDisplayKind` in `src/lib/chat-media-policy.ts`, the Messages attachment renderer and the database send rule on identical extension lists; a mismatch lets a displayed photo or video skip the check.
- Public surfaces keep the strict `classifyImage` in `src/lib/moderation-core.server.ts`; the chat rule set must never be used for posts, avatars, covers or thumbnails.
- `classifyImage` must return `CHECK_UNAVAILABLE` (never `safe: true`) when the check cannot run, and public media reaches a post or profile only through `publishModeratedPost` / `moderateMedia`; an unchecked file must never go live.
- The strict chat send rule (trigger `messages_enforce_send_rules`, migration `0007`) is live; ship any change to the chat check or its pass records to the published app before changing that rule, since preview and the published app share one database. `docs/chat-media/rollback.sql` reverses it.
- Unsent chat uploads are removed only by the server through the rules in `src/lib/chat-upload-cleanup.ts` (browser `storage.remove` cannot see an unsent file): straight away only after an answered failed check, otherwise by the per-user sweep once past the grace period and confirmed unattached to any message; any failed lookup removes nothing, because a file that may still be checked or sent must never be deleted.
- The send rule still requires a pass only for photos and videos; `docs/chat-media/all-attachments-enforcement.sql` (pass required for every attachment) is staged and must be applied only after the website and the Android build that check voice notes and documents are released, because older versions record no pass for them; `all-attachments-rollback.sql` reverses it.

# Public post uploads

- A post's files (photo or video, captured still frame, custom thumbnail) are removed only by the server through the rules in `src/lib/post-upload-cleanup.ts`: own-folder upload paths only, and only after confirming nothing uses them (`USES` in `post-upload-cleanup.server.ts` lists every table that can show a public file); any failed lookup removes nothing. A check request that got no answer is left to the per-user sweep after the grace period, because the check may still be running and about to publish.
- `runPublishPost` checks a custom thumbnail as well as the photo or still frame, and publishes only when every picture passed; an unchecked or rejected thumbnail blocks the post.

# Profile basics

- Keep the Age, Gender and Country rules (age range, age fallback, dropdown lists that keep a stored value, Marriage Profile starting values) in the tested browser-safe `src/lib/profile-basics.ts`; Sign Up details reach `profile_about` only through the `handle_new_user` trigger, which must never fail account creation and never creates a Marriage Profile.

# Marriage Profile consent

- The database trigger `marriage_profiles_consent_guard` is the authority: a first row needs `consented_at`, always starts `pending`, and only staff change `status`; a consent-less insert is skipped silently (not an error) because released app versions still send one with every Edit Profile save. Screens follow it through the tested `src/lib/marriage-consent.ts`; `docs/marriage/consent-rollback.sql` reverses it.
- Only `src/routes/marriage.edit.tsx` may insert into `marriage_profiles`; profile screens read it as a fallback and store their own fields in `profile_about`, so a normal profile save can never create a Marriage Profile.

# VIP Coins

- A coin balance changes only through the database routine `private.coin_apply` (admin adjustments via `public.coin_admin_adjust`, which also writes `admin_activity_logs`); app and server code never write `coin_wallets` or `coin_transactions`, whose table permissions are read-only, because amounts must never be trusted from a client. Admin screens go through `src/lib/coins-admin.functions.ts` / `coins.server.ts`, with shared checks in the tested `src/lib/coin-rules.ts`; `docs/coins/rollback.sql` switches the system off.
- New public tables get ALL privileges for `anon`, `authenticated` and `service_role` by default in this database; a migration that must restrict a table revokes first, then grants.
- Google Play billing handlers (refund notifications, consume retry) are server routes under `src/routes/api/public/` using the built-in server database client, never a Worker `scheduled` export, a Wrangler cron or a database key passed in from outside, because the elevated key exists only inside the Lovable-hosted server and cannot be read or copied elsewhere.

