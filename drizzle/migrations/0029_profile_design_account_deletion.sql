-- Account deletion must not be blocked by profile-design purchase history.
-- Deleting a member also deletes their coin_transactions; remove the linked
-- ownership row rather than restricting deletion of the transaction.
ALTER TABLE public.coin_profile_design_ownership
  DROP CONSTRAINT coin_profile_design_ownership_transaction_id_fkey;

ALTER TABLE public.coin_profile_design_ownership
  ADD CONSTRAINT coin_profile_design_ownership_transaction_id_fkey
  FOREIGN KEY (transaction_id)
  REFERENCES public.coin_transactions(id)
  ON DELETE CASCADE;
