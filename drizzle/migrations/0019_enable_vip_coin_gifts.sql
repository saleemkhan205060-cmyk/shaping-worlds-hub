-- Enable the member-facing VIP Coins wallet and seed a small gift catalogue.
-- Purchases remain disabled; this does not grant purchased coins or change balances.

UPDATE public.coin_settings
SET enabled = true,
    daily_login_coins = 5,
    updated_at = now()
WHERE id = 1;

-- Re-enable any previously configured gifts and preserve existing catalogue entries.
UPDATE public.coin_spend_items
SET enabled = true,
    updated_at = now()
WHERE category = 'gift';

INSERT INTO public.coin_spend_items (category, name, cost, duration_hours, enabled, sort_order, icon)
SELECT 'gift', v.name, v.cost, NULL, true, v.sort_order, v.icon
FROM (VALUES
  ('Rose', 5, 10, '🌹'),
  ('Coffee', 10, 20, '☕'),
  ('Teddy Bear', 25, 30, '🧸'),
  ('Diamond', 50, 40, '💎')
) AS v(name, cost, sort_order, icon)
WHERE NOT EXISTS (
  SELECT 1 FROM public.coin_spend_items i
  WHERE i.category = 'gift' AND lower(i.name) = lower(v.name)
);

-- Keep the wallet's paid-purchase gate closed until Google Play Billing is separately approved.
UPDATE public.coin_settings
SET purchases_enabled = false,
    updated_at = now()
WHERE id = 1;
