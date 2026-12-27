COMMENT ON COLUMN public.coin_wallets.free_balance IS 'Free (earned or admin-credited) VIP Coins. Spent first.';
COMMENT ON COLUMN public.coin_wallets.purchased_balance IS 'Purchased VIP Coins. Spent only after free coins. Stays 0 while purchases are disabled.';
COMMENT ON COLUMN public.coin_transactions.free_balance_after IS 'Free balance right after this transaction.';
COMMENT ON COLUMN public.coin_transactions.purchased_balance_after IS 'Purchased balance right after this transaction.';