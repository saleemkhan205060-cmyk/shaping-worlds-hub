# VIP Coins: Free / Purchased Balance Split — review

**Halat:** kuch bhi execute nahi hua. Ye sirf review ke liye hai.

## 1. Migration kya karegi (`0015_vip_coins_balance_split.sql`, byte-for-byte)

| # | Tabdeeli | Asar |
|---|---|---|
| 1 | Wallet mein do naye khane: **Free balance** aur **Purchased balance** (dono 0 se kam nahi ho sakte) | Naye columns, purana `balance` waise hi rehta hai |
| 2 | Maujooda har balance ko Free mein daalna, Purchased = 0 | Abhi 0 wallets hain, is liye koi row nahi badlegi |
| 3 | Rule: kul balance = Free + Purchased, hamesha | Database khud ghalat jor ko rok dega |
| 4 | Har transaction par dono khanon ka snapshot (Free after, Purchased after) | Abhi 0 transactions hain |
| 5 | Transaction "na badle, na mite" wala rule ek lamhe ke liye hata kar wapas lagana (purani rows bharne ke liye) | Ek hi transaction ke andar; bahar se kabhi khula nazar nahi aata |
| 6 | Coin routine (`private.coin_apply`) ka naya version | Har credit Free mein jata hai. Har debit **pehle Free se, phir Purchased se** katta hai (aap ka approved rule). Purchase credit ab bhi inkaar. |
| 7 | Member overview routine: purana wala `coin_member_overview_legacy` ban jata hai, naya `coin_member_overview` us ke jawab mein Free aur Purchased balance jorta hai | Yahi function rename hai jis par Lovable ka apna approval card aa sakta hai |

**Jo nahi badalta:** VIP Coins OFF, purchases OFF, tamam rewards 0, koi member data, koi doosri table, ads, Android, sign-in, messages, Marriage.

## 2. Apply ka tareeqa (aap ke final approval ke baad)

1. Dobara confirm: system OFF, purchases OFF, 0 wallets, 0 transactions, database mein 0000–0014 darj.
2. File abhi migration folder mein hai lekin history mein darj nahi, aur migration tool us folder ki file ko seedha nahi leta. Is liye main file ko folder se nikal kar us ka SQL **bina kisi tabdeeli ke** tool ko dunga; tool usay khud 0015 ke taur par darj karega.
3. Tool poori migration ek hi transaction mein chalata hai: ya sab kuch lagta hai, ya kuch bhi nahi.
4. Baad ki jaanch (sirf parhna): naye columns aur teeno rules maujood, immutability rule wapas laga hua, routines ki permissions sahi, settings ab bhi OFF.
5. Rolled-back test (kuch baqi nahi rehta): credit Free mein jata hai → debit pehle Free se → overdraw inkaar → purchase inkaar → transaction badalna/mitana inkaar → kul = Free + Purchased.
6. Admin Wallets list ko asal Free/Purchased columns par wapas lana, tests aur build check, rollback file `docs/coins/balance-split-rollback.sql` ke taur par save.
7. Publish ya Android build **nahi** hoga.

## 3. Rollback plan

**Kab mehfooz hai:** jab tak purchases band hain, Purchased balance har jagah 0 hai, is liye rollback se koi maloomat zaya nahi hoti: kul `balance` aur poori transaction history waise hi rehti hai. Agar kabhi purchases chalu ho chuki hon, to ye rollback Free/Purchased ka farq mita dega; us soorat mein pehle aap se poochunga.

**Rollback ke baad ki halat:** bilkul aaj wali (0014 ke baad wali) halat.

**Dhyan:** rollback mein columns hatana shamil hai, is liye us par bhi Lovable ka approval card aayega. Ye ek hi transaction mein chalta hai.

```sql
-- 1. Member overview ko purane naam par wapas lana
DROP FUNCTION public.coin_member_overview();
ALTER FUNCTION public.coin_member_overview_legacy() RENAME TO coin_member_overview;
REVOKE ALL ON FUNCTION public.coin_member_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coin_member_overview() TO authenticated, service_role;

-- 2. Coin routine ka pehle wala (0014) version wapas
CREATE OR REPLACE FUNCTION private.coin_apply(
  _user_id uuid, _amount bigint, _kind text, _reason text, _reference text, _actor uuid
) RETURNS public.coin_transactions
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_balance bigint;
  v_tx public.coin_transactions;
BEGIN
  IF _user_id IS NULL OR _amount IS NULL OR _amount = 0 THEN
    RAISE EXCEPTION 'A member and a non-zero amount are required' USING ERRCODE = 'check_violation';
  END IF;
  IF _reason IS NULL OR btrim(_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = 'check_violation';
  END IF;
  IF _kind <> 'admin_adjustment' AND NOT private.coin_active_for(_user_id) THEN
    RAISE EXCEPTION 'VIP Coins are switched off' USING ERRCODE = 'check_violation';
  END IF;
  IF _kind = 'purchase' THEN
    RAISE EXCEPTION 'Coin purchases are disabled' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _user_id) THEN
    RAISE EXCEPTION 'Member not found' USING ERRCODE = 'foreign_key_violation';
  END IF;

  INSERT INTO public.coin_wallets (user_id) VALUES (_user_id) ON CONFLICT (user_id) DO NOTHING;
  SELECT w.balance INTO v_balance FROM public.coin_wallets w WHERE w.user_id = _user_id FOR UPDATE;

  IF v_balance + _amount < 0 THEN
    RAISE EXCEPTION 'Not enough coins: balance is %', v_balance USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.coin_transactions (user_id, amount, balance_after, kind, reason, reference, created_by)
  VALUES (_user_id, _amount, v_balance + _amount, _kind, btrim(_reason), _reference, _actor)
  RETURNING * INTO v_tx;

  UPDATE public.coin_wallets w SET
    balance = v_balance + _amount,
    lifetime_earned = w.lifetime_earned + GREATEST(_amount, 0),
    lifetime_spent = w.lifetime_spent + GREATEST(-_amount, 0),
    updated_at = now()
  WHERE w.user_id = _user_id;

  RETURN v_tx;
END $$;
REVOKE ALL ON FUNCTION private.coin_apply(uuid, bigint, text, text, text, uuid) FROM PUBLIC, anon, authenticated;

-- 3. Naye rules aur columns hatana (balance aur balance_after waise hi rehte hain)
ALTER TABLE public.coin_transactions
  DROP CONSTRAINT coin_transactions_balance_split_check,
  DROP COLUMN free_balance_after,
  DROP COLUMN purchased_balance_after;
ALTER TABLE public.coin_wallets
  DROP CONSTRAINT coin_wallets_balance_split_check,
  DROP COLUMN free_balance,
  DROP COLUMN purchased_balance;
```

Rollback ke baad main yahi jaanch dobara chalaunga: columns gaye, routine purana, overview ka naam aur permissions pehle jaisi, system OFF.
