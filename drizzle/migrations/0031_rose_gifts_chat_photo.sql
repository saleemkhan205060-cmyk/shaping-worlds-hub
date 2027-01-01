-- Add the requested Rose gift denominations to the existing server-priced gift catalogue.
-- coin_send_gift_once remains the only debit path; clients submit item IDs, never prices.

INSERT INTO public.coin_spend_items (category, name, cost, duration_hours, enabled, sort_order, icon)
SELECT 'gift', v.name, v.cost, NULL, true, v.sort_order, '🌹'
FROM (VALUES
  ('2 Roses', 10, 51),
  ('3 Roses', 15, 52),
  ('Photo Rose', 3, 53)
) AS v(name, cost, sort_order)
WHERE NOT EXISTS (
  SELECT 1
  FROM public.coin_spend_items i
  WHERE i.category = 'gift' AND lower(i.name) = lower(v.name)
);
