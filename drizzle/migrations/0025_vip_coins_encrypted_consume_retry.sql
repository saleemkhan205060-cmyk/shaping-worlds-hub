-- Secure storage for server-side Google Play consume retries.
-- Raw purchase tokens are AES-256-GCM encrypted; key exists only as a Worker secret.
ALTER TABLE public.coin_play_purchases
  ADD COLUMN IF NOT EXISTS purchase_token_ciphertext text,
  ADD COLUMN IF NOT EXISTS purchase_token_nonce text,
  ADD COLUMN IF NOT EXISTS purchase_token_key_version integer;

ALTER TABLE public.coin_play_purchases
  ADD CONSTRAINT coin_play_token_ciphertext_triplet_check
  CHECK (
    (purchase_token_ciphertext IS NULL AND purchase_token_nonce IS NULL AND purchase_token_key_version IS NULL)
    OR
    (purchase_token_ciphertext IS NOT NULL
      AND purchase_token_nonce IS NOT NULL
      AND purchase_token_key_version IS NOT NULL
      AND purchase_token_ciphertext ~ '^[a-f0-9]+$'
      AND purchase_token_nonce ~ '^[a-f0-9]{24}$'
      AND purchase_token_key_version > 0)
  );

GRANT SELECT, UPDATE ON public.coin_play_purchases TO service_role;
REVOKE ALL ON public.coin_play_purchases FROM PUBLIC, anon, authenticated;

COMMENT ON COLUMN public.coin_play_purchases.purchase_token_ciphertext IS
  'AES-256-GCM encrypted Google Play token; decryptable only by scheduled Worker using VIP_PLAY_TOKEN_ENCRYPTION_KEY.';
