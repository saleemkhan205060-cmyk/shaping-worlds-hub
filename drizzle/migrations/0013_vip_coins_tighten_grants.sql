REVOKE ALL ON public.coin_settings, public.coin_activity_rewards, public.coin_packages, public.coin_spend_items, public.coin_wallets, public.coin_transactions FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON public.coin_settings, public.coin_activity_rewards, public.coin_packages, public.coin_spend_items, public.coin_wallets, public.coin_transactions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.coin_activity_rewards, public.coin_packages, public.coin_spend_items TO service_role;
GRANT SELECT, UPDATE ON public.coin_settings TO service_role;
GRANT SELECT ON public.coin_wallets, public.coin_transactions TO service_role;

REVOKE ALL ON FUNCTION public.coin_transactions_immutable() FROM PUBLIC, anon, authenticated;