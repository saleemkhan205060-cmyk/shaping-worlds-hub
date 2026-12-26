-- Switches VIP Coins off without removing any balance or history (migration 0012).
-- Apply only on the owner's request.
UPDATE public.coin_settings SET enabled = false WHERE id = 1;
-- The coin tables stay: they hold members' balances and the transaction history.
