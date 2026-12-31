import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Coins, Loader2, Lock, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { Card, ConfirmDialog } from "@/components/admin/AdminLayout";
import { confirmVipCoinPlayRefund, listVipCoinRefundReviews, type VipCoinRefundReview } from "@/lib/vip-coins-purchase.functions";
import {
  adjustMemberCoins,
  deleteCoinPackage,
  getCoinConfig,
  listCoinTransactions,
  listCoinWallets,
  listCoinActivity,
  rejectCoinReferral,
  cancelCoinEntitlement,
  updateActivityReward,
  updateCoinSettings,
  upsertCoinPackage,
  upsertSpendItem,
  listProfileDesignsAdmin,
  saveProfileDesignAdmin,
  deleteProfileDesignAdmin,
} from "@/lib/coins-admin.functions";
import {
  adjustmentProblem,
  COIN_KINDS,
  COIN_KIND_LABELS,
  EFFECTS_BY_CATEGORY,
  formatCoins,
  signedCoins,
  SPEND_CATEGORIES,
  SPEND_CATEGORY_LABELS,
  SPEND_EFFECTS,
  SPEND_EFFECT_LABELS,
  type CoinKind,
  type SpendCategory,
  type SpendEffect,
} from "@/lib/coin-rules";

const TABS = [
  { id: "general", label: "General" },
  { id: "rewards", label: "Rewards" },
  { id: "packages", label: "Packages" },
  { id: "spend", label: "Spend" },
  { id: "designs", label: "Profile Designs" },
  { id: "activity", label: "Activity" },
  { id: "wallets", label: "Wallets" },
  { id: "transactions", label: "Transactions" },
  { id: "refunds", label: "Play Refunds" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export const Route = createFileRoute("/admin/coins")({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab; user?: string } => {
    const tab = s["tab"];
    const user = s["user"];
    return {
      ...(typeof tab === "string" && TABS.some((t) => t.id === tab) ? { tab: tab as Tab } : {}),
      ...(typeof user === "string" && /^[0-9a-f-]{36}$/i.test(user) ? { user } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "VIP Coins — VIP Life Admin" },
      { name: "description", content: "Manage VIP Coins settings, rewards, wallets and transactions." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: CoinsPage,
});

const CONFIG_KEY = ["admin", "coins", "config"] as const;
const inp =
  "w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800";
const btn =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50";
const btnGhost =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-sm font-semibold hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-800 dark:hover:bg-slate-700";

function errorText(e: unknown) {
  return e instanceof Error ? e.message : "Something went wrong";
}
function toInt(v: string) {
  return v.trim() === "" ? Number.NaN : Number(v);
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5" />
      {label}
    </label>
  );
}

function CoinsPage() {
  const { tab = "general", user } = Route.useSearch();
  const navigate = Route.useNavigate();
  const getConfig = useServerFn(getCoinConfig);
  const config = useQuery({ queryKey: CONFIG_KEY, queryFn: () => getConfig() });
  const go = (next: Tab, nextUser?: string) =>
    navigate({ to: ".", search: { tab: next, ...(nextUser ? { user: nextUser } : {}) } });

  return (
    <div className="max-w-[calc(100vw-2rem)] space-y-4 pb-16 sm:max-w-[calc(100vw-3rem)] lg:max-w-[calc(100vw-21rem)]">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <Coins className="h-6 w-6 text-amber-500" /> VIP Coins
        </h1>
        {config.data ? (
          <span
            data-testid="coins-status"
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              config.data.settings.enabled
                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            {config.data.settings.enabled ? "System ON" : "System OFF"}
          </span>
        ) : null}
      </div>

      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => go(t.id)}
            className={`-mb-px shrink-0 border-b-2 px-4 py-2 text-sm font-medium ${
              tab === t.id ? "border-indigo-600 text-indigo-600" : "border-transparent text-slate-500"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "refunds" ? (
        <RefundReviewsTab />
      ) : tab === "designs" ? (
        <ProfileDesignsTab />
      ) : tab === "wallets" ? (
        <WalletsTab onHistory={(id) => go("transactions", id)} />
      ) : tab === "transactions" ? (
        <TransactionsTab userId={user} onClearUser={() => go("transactions")} />
      ) : config.isLoading ? (
        <div className="p-8 text-center text-slate-500">Loading...</div>
      ) : config.error || !config.data ? (
        <Card>
          <p className="text-sm text-red-600">Could not load VIP Coins settings: {errorText(config.error)}</p>
          <button className={`${btnGhost} mt-3`} onClick={() => config.refetch()}>Try again</button>
        </Card>
      ) : tab === "general" ? (
        <GeneralTab settings={config.data.settings} totals={config.data.totals} />
      ) : tab === "rewards" ? (
        <RewardsTab rewards={config.data.rewards} />
      ) : tab === "packages" ? (
        <PackagesTab packages={config.data.packages} />
      ) : tab === "activity" ? (
        <ActivityTab />
      ) : (
        <SpendTab items={config.data.spendItems} />
      )}
    </div>
  );
}

type Settings = {
  enabled: boolean;
  daily_login_coins: number;
  referral_coins: number;
  test_mode: boolean;
  referral_daily_limit: number;
};
type Totals = { wallets: number; totalBalance: number; totalCredited: number; totalDebited: number; transactions: number };
type Reward = { key: string; label: string; coins: number; daily_limit: number; enabled: boolean };

function useSaveSettings() {
  const qc = useQueryClient();
  const save = useServerFn(updateCoinSettings);
  return useMutation({
    mutationFn: (data: Settings) => save({ data }),
    onSuccess: () => {
      toast.success("VIP Coins settings saved.");
      return qc.invalidateQueries({ queryKey: CONFIG_KEY });
    },
    onError: (e) => toast.error(errorText(e)),
  });
}

// ---------------- General ----------------
function GeneralTab({ settings, totals }: { settings: Settings; totals: Totals }) {
  const [enabled, setEnabled] = useState(settings.enabled);
  const [testMode, setTestMode] = useState(settings.test_mode);
  const [referralLimit, setReferralLimit] = useState(String(settings.referral_daily_limit));

  useEffect(() => {
    setEnabled(settings.enabled);
    setTestMode(settings.test_mode);
    setReferralLimit(String(settings.referral_daily_limit));
  }, [settings.enabled, settings.test_mode, settings.referral_daily_limit]);

  const save = useSaveSettings();

  const stats: [string, number][] = [
    ["Members with a wallet", totals.wallets],
    ["Coins held by members", totals.totalBalance],
    ["Coins credited (all time)", totals.totalCredited],
    ["Coins debited (all time)", totals.totalDebited],
    ["Transactions", totals.transactions],
  ];

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <h2 className="font-semibold">General Settings</h2>

        <Toggle checked={enabled} onChange={setEnabled} label="Enable VIP Coins system" />

        <Toggle checked={testMode} onChange={setTestMode} label="Test mode (admins only)" />

        <Field label="Referral daily limit" hint="Maximum successful referral rewards per day.">
          <input
            type="number"
            min={0}
            max={100000}
            step={1}
            value={referralLimit}
            onChange={(e) => setReferralLimit(e.target.value)}
            className={inp}
          />
        </Field>

        <p className="text-xs text-slate-500">
          When the system is off, no rewards are given and nothing can be spent.
          Test mode restricts coin features to admins.
        </p>

        <button
          className={btn}
          disabled={save.isPending}
          onClick={() =>
            save.mutate({
              enabled,
              daily_login_coins: settings.daily_login_coins,
              referral_coins: settings.referral_coins,
              test_mode: testMode,
              referral_daily_limit: toInt(referralLimit),
            })
          }
        >
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save
        </button>
      </Card>

      <Card className="space-y-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <Lock className="h-4 w-4" /> Coin purchases: disabled
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Purchases are locked until payment integration and Google Play Billing compliance are reviewed.
        </p>
      </Card>

      <Card className="space-y-2">
        <h2 className="font-semibold">Rules</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-400">
          <li>Coins are virtual and cannot be exchanged for cash.</li>
          <li>No cash withdrawal and no member-to-member transfers.</li>
          <li>No coins for clicking or viewing ads.</li>
        </ul>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {stats.map(([label, value]) => (
          <Card key={label} className="p-4">
            <div className="text-xs text-slate-500">{label}</div>
            <div className="mt-1 text-xl font-bold">{formatCoins(value)}</div>
          </Card>
        ))}
      </div>
    </div>
  );
}
function RewardRow({ reward }: { reward: Reward }) {
  const qc = useQueryClient();
  const save = useServerFn(updateActivityReward);
  const [coins, setCoins] = useState(String(reward.coins));
  const [limit, setLimit] = useState(String(reward.daily_limit));
  const [enabled, setEnabled] = useState(reward.enabled);
  const m = useMutation({
    mutationFn: () =>
      save({ data: { key: reward.key, coins: toInt(coins), daily_limit: toInt(limit), enabled } }),
    onSuccess: () => {
      toast.success(`${reward.label} saved.`);
      return qc.invalidateQueries({ queryKey: CONFIG_KEY });
    },
    onError: (e) => toast.error(errorText(e)),
  });
  return (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
      <div className="mb-2 text-sm font-semibold">{reward.label}</div>
      <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-4">
        <Field label="Coins">
          <input type="number" min={0} max={100000} value={coins} onChange={(e) => setCoins(e.target.value)} className={inp} />
        </Field>
        <Field label="Max per day">
          <input type="number" min={1} max={1000} value={limit} onChange={(e) => setLimit(e.target.value)} className={inp} />
        </Field>
        <div className="pb-2"><Toggle checked={enabled} onChange={setEnabled} label="Enabled" /></div>
        <button className={btnGhost} disabled={m.isPending} onClick={() => m.mutate()}>
          {m.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
        </button>
      </div>
    </div>
  );
}

function RewardsTab({ rewards }: { rewards: Reward[] }) {
  return (
    <div className="space-y-3">
      {rewards.length === 0 ? (
        <p className="text-sm text-slate-500">No activity rewards found.</p>
      ) : (
        rewards.map((reward) => (
          <RewardRow key={reward.key} reward={reward} />
        ))
      )}
    </div>
  );
}

// ---------------- Packages ----------------
type Pkg = {
  id: string; name: string; coins: number; bonus_coins: number; price: number; currency: string;
  play_product_id: string | null; enabled: boolean; sort_order: number;
};
type PkgForm = { id?: string; name: string; coins: string; bonus: string; price: string; currency: string; productId: string; enabled: boolean; sort: string };
const NEW_PKG: PkgForm = { name: "", coins: "", bonus: "0", price: "", currency: "USD", productId: "", enabled: false, sort: "0" };

function PackagesTab({ packages }: { packages: Pkg[] }) {
  const qc = useQueryClient();
  const upsert = useServerFn(upsertCoinPackage);
  const del = useServerFn(deleteCoinPackage);
  const [form, setForm] = useState<PkgForm | null>(null);
  const [removing, setRemoving] = useState<Pkg | null>(null);
  const done = () => qc.invalidateQueries({ queryKey: CONFIG_KEY });
  const save = useMutation({
    mutationFn: (f: PkgForm) =>
      upsert({
        data: {
          ...(f.id ? { id: f.id } : {}),
          name: f.name,
          coins: toInt(f.coins),
          bonus_coins: toInt(f.bonus),
          price: Number(f.price === "" ? Number.NaN : f.price),
          currency: f.currency.trim().toUpperCase(),
          play_product_id: f.productId.trim() || null,
          enabled: f.enabled,
          sort_order: toInt(f.sort),
        },
      }),
    onSuccess: () => { toast.success("Package saved."); setForm(null); return done(); },
    onError: (e) => toast.error(errorText(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => del({ data: { id } }),
    onSuccess: () => { toast.success("Package deleted."); return done(); },
    onError: (e) => toast.error(errorText(e)),
  });
  const set = (k: keyof PkgForm) => (e: { target: { value: string } }) => form && setForm({ ...form, [k]: e.target.value });

  return (
    <div className="space-y-4">
      <Card className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-400">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" />
        <span>Packages are a price list only. Purchases are disabled, so members cannot buy them.</span>
      </Card>
      <div className="flex justify-end">
        <button className={btn} onClick={() => setForm(NEW_PKG)}><Plus className="h-4 w-4" /> Add package</button>
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/50">
            <tr className="text-left">
              <th className="px-4 py-3">Name</th><th className="px-4 py-3">Coins</th><th className="px-4 py-3">Bonus</th>
              <th className="px-4 py-3">Price</th><th className="px-4 py-3">Play product ID</th><th className="px-4 py-3">Status</th><th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {packages.map((p) => (
              <tr key={p.id} className="border-b border-slate-100 dark:border-slate-800">
                <td className="px-4 py-2 font-medium">{p.name}</td>
                <td className="px-4 py-2">{formatCoins(p.coins)}</td>
                <td className="px-4 py-2">{formatCoins(p.bonus_coins)}</td>
                <td className="whitespace-nowrap px-4 py-2">{Number(p.price).toFixed(2)} {p.currency}</td>
                <td className="px-4 py-2 font-mono text-xs">{p.play_product_id ?? "—"}</td>
                <td className="px-4 py-2 text-xs">{p.enabled ? "Listed" : "Hidden"}</td>
                <td className="whitespace-nowrap px-4 py-2 text-right">
                  <button aria-label={`Edit ${p.name}`} className="p-2" onClick={() => setForm({
                    id: p.id, name: p.name, coins: String(p.coins), bonus: String(p.bonus_coins), price: String(p.price),
                    currency: p.currency, productId: p.play_product_id ?? "", enabled: p.enabled, sort: String(p.sort_order),
                  })}><Pencil className="h-4 w-4" /></button>
                  <button aria-label={`Delete ${p.name}`} className="p-2 text-red-600" onClick={() => setRemoving(p)}><Trash2 className="h-4 w-4" /></button>
                </td>
              </tr>
            ))}
            {packages.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-slate-500">No packages yet</td></tr>}
          </tbody>
        </table>
      </Card>

      {form && (
        <Modal title={form.id ? "Edit package" : "Add package"} onClose={() => setForm(null)}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(form); }}>
            <Field label="Name"><input required maxLength={80} value={form.name} onChange={set("name")} className={inp} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Coins"><input required type="number" min={1} value={form.coins} onChange={set("coins")} className={inp} /></Field>
              <Field label="Bonus coins"><input required type="number" min={0} value={form.bonus} onChange={set("bonus")} className={inp} /></Field>
              <Field label="Price"><input required type="number" min={0} step="0.01" value={form.price} onChange={set("price")} className={inp} /></Field>
              <Field label="Currency"><input required maxLength={3} value={form.currency} onChange={set("currency")} className={inp} /></Field>
            </div>
            <Field label="Google Play product ID (optional)"><input maxLength={120} value={form.productId} onChange={set("productId")} className={inp} /></Field>
            <Field label="Display order"><input required type="number" min={0} value={form.sort} onChange={set("sort")} className={inp} /></Field>
            <Toggle checked={form.enabled} onChange={(v) => setForm({ ...form, enabled: v })} label="Listed (still not purchasable)" />
            <button type="submit" className={`${btn} w-full`} disabled={save.isPending}>
              {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save package
            </button>
          </form>
        </Modal>
      )}
      <ConfirmDialog
        open={!!removing} danger title="Delete package"
        message={`Delete "${removing?.name ?? ""}"? This cannot be undone.`}
        onCancel={() => setRemoving(null)}
        onConfirm={() => { if (removing) remove.mutate(removing.id); setRemoving(null); }}
      />
    </div>
  );
}

// ---------------- Spend ----------------
type Item = {
  id: string;
  category: string;
  name: string;
  cost: number;
  duration_hours: number | null;
  icon: string | null;
  effect: string | null;
  enabled: boolean;
  sort_order: number;
};
type ItemForm = {
  id?: string;
  category: string;
  name: string;
  cost: string;
  hours: string;
  icon: string;
  effect: string;
  enabled: boolean;
  sort: string;
};
const NEW_ITEM: ItemForm = {
  category: "gift",
  name: "",
  cost: "",
  hours: "",
  icon: "",
  effect: "",
  enabled: false,
  sort: "0",
};
const categoryLabel = (c: string) => SPEND_CATEGORY_LABELS[c as SpendCategory] ?? c;
const effectLabel = (e: string) => SPEND_EFFECT_LABELS[e as SpendEffect] ?? e;
const isSpendCategory = (value: string): value is SpendCategory =>
  (SPEND_CATEGORIES as readonly string[]).includes(value);
const isSpendEffect = (value: string): value is SpendEffect =>
  (SPEND_EFFECTS as readonly string[]).includes(value);

function spendFormProblem(form: ItemForm): string | null {
  const cost = toInt(form.cost);
  const sort = toInt(form.sort);
  if (!form.name.trim() || form.name.trim().length > 80) return "Enter an item name.";
  if (!Number.isInteger(cost) || cost < 1 || cost > 10_000_000) {
    return "Cost must be a whole number from 1 to 10,000,000.";
  }
  if (!Number.isInteger(sort) || sort < 0 || sort > 9999) {
    return "Display order must be a whole number from 0 to 9999.";
  }
  if (!isSpendCategory(form.category)) return "This item's category is unsupported; choose a supported category to save.";
  if (form.icon.trim().length > 16) return "Icon must be 16 characters or fewer.";
  if (form.icon.trim() === "" && form.icon !== "") return "Icon cannot contain only whitespace.";
  if (form.category === "gift") return null;

  const hours = toInt(form.hours);
  if (!Number.isInteger(hours) || hours < 1 || hours > 8760) {
    return "Duration must be a whole number from 1 to 8760 hours.";
  }
  if (!isSpendEffect(form.effect) || !EFFECTS_BY_CATEGORY[form.category].includes(form.effect)) {
    return "Choose an effect that matches this category.";
  }
  return null;
}

function SpendTab({ items }: { items: Item[] }) {
  const qc = useQueryClient();
  const upsert = useServerFn(upsertSpendItem);
  const [form, setForm] = useState<ItemForm | null>(null);
  const done = () => qc.invalidateQueries({ queryKey: CONFIG_KEY });
  const save = useMutation({
    mutationFn: (f: ItemForm) => {
      const problem = spendFormProblem(f);
      if (problem) throw new Error(problem);
      if (!isSpendCategory(f.category)) throw new Error("Choose a supported category to save.");

      let effect: SpendEffect | null = null;
      if (f.category !== "gift") {
        if (!isSpendEffect(f.effect) || !EFFECTS_BY_CATEGORY[f.category].includes(f.effect)) {
          throw new Error("Choose an effect that matches this category.");
        }
        effect = f.effect;
      }

      return upsert({
        data: {
          ...(f.id ? { id: f.id } : {}),
          category: f.category,
          name: f.name,
          cost: toInt(f.cost),
          duration_hours: f.category === "gift" ? null : toInt(f.hours),
          icon: f.icon.trim() === "" ? null : f.icon,
          effect,
          enabled: f.enabled,
          sort_order: toInt(f.sort),
        },
      });
    },
    onSuccess: () => { toast.success("Item saved."); setForm(null); return done(); },
    onError: (e) => toast.error(errorText(e)),
  });
  const formProblem = form ? spendFormProblem(form) : null;

  return (
    <div className="space-y-4">
      <Card className="text-sm text-slate-600 dark:text-slate-400">
        Coin costs for virtual gifts, profile boosts and VIP features. These are saved for later: members cannot spend
        coins yet.
      </Card>
      <div className="flex justify-end">
        <button className={btn} onClick={() => setForm(NEW_ITEM)}><Plus className="h-4 w-4" /> Add item</button>
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/50">
            <tr className="text-left">
              <th className="px-4 py-3">Type</th><th className="px-4 py-3">Name</th><th className="px-4 py-3">Cost</th>
              <th className="px-4 py-3">Lasts</th><th className="px-4 py-3">Effect</th><th className="px-4 py-3">Status</th><th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id} className="border-b border-slate-100 dark:border-slate-800">
                <td className="whitespace-nowrap px-4 py-2 text-xs">{categoryLabel(i.category)}</td>
                <td className="px-4 py-2 font-medium">{i.name}</td>
                <td className="px-4 py-2">{formatCoins(i.cost)}</td>
                <td className="whitespace-nowrap px-4 py-2 text-xs">{i.duration_hours ? `${i.duration_hours} h` : "—"}</td>
                <td className="px-4 py-2 text-xs">{i.effect ? effectLabel(i.effect) : "—"}</td>
                <td className="px-4 py-2 text-xs">{i.enabled ? "Enabled" : "Disabled"}</td>
                <td className="whitespace-nowrap px-4 py-2 text-right">
                  <button aria-label={`Edit ${i.name}`} className="p-2" onClick={() => setForm({
                    id: i.id,
                    category: i.category,
                    name: i.name,
                    cost: String(i.cost),
                    hours: i.duration_hours === null ? "" : String(i.duration_hours),
                    icon: i.icon ?? "",
                    effect: i.effect ?? "",
                    enabled: i.enabled,
                    sort: String(i.sort_order),
                  })}><Pencil className="h-4 w-4" /></button>
                </td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-slate-500">No spend items yet</td></tr>}
          </tbody>
        </table>
      </Card>

      {form && (
        <Modal title={form.id ? "Edit item" : "Add item"} onClose={() => setForm(null)}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(form); }}>
            <Field label="Type">
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inp}>
                {!isSpendCategory(form.category) ? <option value={form.category}>{categoryLabel(form.category)} (unsupported)</option> : null}
                {SPEND_CATEGORIES.map((c) => <option key={c} value={c}>{SPEND_CATEGORY_LABELS[c]}</option>)}
              </select>
            </Field>
            <Field label="Name"><input required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inp} /></Field>
            <Field label="Icon (optional)" hint="Gift icons remain editable. Existing values are kept unless you change them.">
              <input maxLength={16} value={form.icon} onChange={(e) => setForm({ ...form, icon: e.target.value })} className={inp} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Cost (coins)"><input required type="number" min={1} max={10_000_000} step={1} value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} className={inp} /></Field>
              <Field label={form.category === "gift" ? "Lasts (hours; not used for gifts)" : "Lasts (hours)"}
                hint={form.category === "gift" ? "Gift items always save without a duration." : undefined}>
                <input type="number" min={1} max={8760} step={1} required={form.category !== "gift"} value={form.hours} onChange={(e) => setForm({ ...form, hours: e.target.value })} className={inp} />
              </Field>
            </div>
            <Field label="Effect" hint={form.category === "gift"
              ? form.effect ? "Gift items always save with no effect; saving clears this existing effect." : "Gift items always save with no effect."
              : "Choose an effect that matches the selected category."}>
              <select value={form.effect} disabled={form.category === "gift"} onChange={(e) => setForm({ ...form, effect: e.target.value })} className={inp}>
                <option value="">Choose an effect</option>
                {form.effect && (!isSpendEffect(form.effect) ||
                  !isSpendCategory(form.category) ||
                  !EFFECTS_BY_CATEGORY[form.category].includes(form.effect)) ? (
                  <option value={form.effect}>{effectLabel(form.effect)} (existing value; unsupported here)</option>
                ) : null}
                {isSpendCategory(form.category)
                  ? EFFECTS_BY_CATEGORY[form.category].map((effect) => (
                    <option key={effect} value={effect}>{SPEND_EFFECT_LABELS[effect]}</option>
                  ))
                  : null}
              </select>
            </Field>
            <Field label="Display order"><input required type="number" min={0} max={9999} step={1} value={form.sort} onChange={(e) => setForm({ ...form, sort: e.target.value })} className={inp} /></Field>
            <Toggle checked={form.enabled} onChange={(v) => setForm({ ...form, enabled: v })} label="Enabled" />
            {formProblem ? <p className="text-sm text-red-600">{formProblem}</p> : null}
            <button type="submit" className={`${btn} w-full`} disabled={save.isPending || !!formProblem}>
              {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save item
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}

// ---------------- Activity ----------------
type ActivityList = "referrals" | "gifts" | "boosts";
type ActivityDecision = { id: string; kind: "referral" | "boost" };

function ActivityTab() {
  const qc = useQueryClient();
  const listActivity = useServerFn(listCoinActivity);
  const reject = useServerFn(rejectCoinReferral);
  const cancel = useServerFn(cancelCoinEntitlement);
  const [list, setList] = useState<ActivityList>("referrals");
  const [page, setPage] = useState(0);
  const [decision, setDecision] = useState<ActivityDecision | null>(null);
  const [reason, setReason] = useState("");

  const q = useQuery({
    queryKey: ["admin", "coins", "activity", list, page],
    queryFn: () => listActivity({ data: { list, page } }),
  });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.count / q.data.pageSize)) : 1;
  const mutation = useMutation({
    mutationFn: () => {
      if (!decision) throw new Error("Choose an activity first.");
      const data = { id: decision.id, reason: reason.trim() };
      return decision.kind === "referral"
        ? reject({ data })
        : cancel({ data });
    },
    onSuccess: () => {
      toast.success(decision?.kind === "referral" ? "Referral rejected." : "Coin feature cancelled.");
      setDecision(null);
      setReason("");
      return Promise.all([
        qc.invalidateQueries({ queryKey: ["admin", "coins", "activity"] }),
        qc.invalidateQueries({ queryKey: CONFIG_KEY }),
      ]);
    },
    onError: (e) => toast.error(errorText(e)),
  });

  useEffect(() => setPage(0), [list]);

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <Field label="Activity type">
          <select value={list} onChange={(e) => setList(e.target.value as ActivityList)} className={inp}>
            <option value="referrals">Referrals</option>
            <option value="gifts">Gifts</option>
            <option value="boosts">Boosts & VIP badges</option>
          </select>
        </Field>
        <p className="text-xs text-slate-500">
          Review referral status, gifts sent between members, and active or expired coin features.
          Actions are recorded in the admin activity log.
        </p>
      </Card>

      <Card className="overflow-x-auto p-0">
        {list === "referrals" ? (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/50">
              <tr className="text-left">
                <th className="px-4 py-3">Date</th><th className="px-4 py-3">Inviter</th>
                <th className="px-4 py-3">New member</th><th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Note</th><th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {q.data?.list === "referrals" && q.data.rows.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800">
                  <td className="whitespace-nowrap px-4 py-2 text-xs">{new Date(r.created_at).toLocaleString()}</td>
                  <td className="px-4 py-2">{r.referrer ?? "Unknown member"}</td>
                  <td className="px-4 py-2">{r.referred ?? "Unknown member"}</td>
                  <td className="px-4 py-2 text-xs capitalize">{r.status}</td>
                  <td className="px-4 py-2 text-xs">{r.note ?? "—"}</td>
                  <td className="px-4 py-2 text-right">
                    {r.status === "pending" ? (
                      <button className={btnGhost} onClick={() => { setReason(""); setDecision({ id: r.id, kind: "referral" }); }}>Reject</button>
                    ) : "—"}
                  </td>
                </tr>
              ))}
              {q.data?.list === "referrals" && q.data.rows.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-slate-500">No referrals</td></tr>}
            </tbody>
          </table>
        ) : list === "gifts" ? (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/50">
              <tr className="text-left">
                <th className="px-4 py-3">Date</th><th className="px-4 py-3">Sender</th>
                <th className="px-4 py-3">Recipient</th><th className="px-4 py-3">Gift</th><th className="px-4 py-3">Cost</th>
              </tr>
            </thead>
            <tbody>
              {q.data?.list === "gifts" && q.data.rows.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800">
                  <td className="whitespace-nowrap px-4 py-2 text-xs">{new Date(r.created_at).toLocaleString()}</td>
                  <td className="px-4 py-2">{r.sender ?? "Unknown member"}</td>
                  <td className="px-4 py-2">{r.recipient ?? "Unknown member"}</td>
                  <td className="px-4 py-2">{r.item}</td>
                  <td className="px-4 py-2">{formatCoins(r.cost)}</td>
                </tr>
              ))}
              {q.data?.list === "gifts" && q.data.rows.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-slate-500">No gifts sent</td></tr>}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/50">
              <tr className="text-left">
                <th className="px-4 py-3">Member</th><th className="px-4 py-3">Feature</th>
                <th className="px-4 py-3">Effect</th><th className="px-4 py-3">Cost</th>
                <th className="px-4 py-3">Starts</th><th className="px-4 py-3">Ends</th>
                <th className="px-4 py-3">Status</th><th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {q.data?.list === "boosts" && q.data.rows.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800">
                  <td className="px-4 py-2">{r.member ?? "Unknown member"}</td>
                  <td className="px-4 py-2">{r.item}</td>
                  <td className="px-4 py-2 text-xs">{effectLabel(r.effect)}</td>
                  <td className="px-4 py-2">{formatCoins(r.cost)}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-xs">{new Date(r.starts_at).toLocaleString()}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-xs">{new Date(r.ends_at).toLocaleString()}</td>
                  <td className="px-4 py-2 text-xs capitalize">{r.state}</td>
                  <td className="px-4 py-2 text-right">
                    {r.state === "active" || r.state === "upcoming" ? (
                      <button className={btnGhost} onClick={() => { setReason(""); setDecision({ id: r.id, kind: "boost" }); }}>Cancel</button>
                    ) : "—"}
                  </td>
                </tr>
              ))}
              {q.data?.list === "boosts" && q.data.rows.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-slate-500">No boosts or badges</td></tr>}
            </tbody>
          </table>
        )}
        {q.isLoading && <div className="p-6 text-center text-slate-500">Loading activity...</div>}
        {q.error && <div role="alert" className="p-6 text-center text-red-600">{errorText(q.error)}</div>}
      </Card>
      <Pager page={page} pages={pages} count={q.data?.count ?? 0} onPage={setPage} />

      {decision ? (
        <Modal title={decision.kind === "referral" ? "Reject referral" : "Cancel coin feature"} onClose={() => setDecision(null)}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); mutation.mutate(); }}>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {decision.kind === "referral"
                ? "Reject this pending referral. The reason will be saved in the admin activity log."
                : "End this boost or VIP badge early. Coins are not automatically refunded. The reason will be saved in the admin activity log."}
            </p>
            <Field label="Reason (required)">
              <textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={inp} />
            </Field>
            {reason.trim().length < 3 ? <p className="text-xs text-red-600">Enter at least 3 characters.</p> : null}
            <button type="submit" className={`${btn} w-full`} disabled={reason.trim().length < 3 || mutation.isPending}>
              {mutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Confirm {decision.kind === "referral" ? "rejection" : "cancellation"}
            </button>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}

// ---------------- Wallets ----------------
type WalletRow = {
  id: string; display_name: string | null; username: string | null; is_banned: boolean; is_suspended: boolean;
  balance: number; free_balance: number; purchased_balance: number; lifetime_earned: number; lifetime_spent: number;
};
const memberName = (r: { display_name: string | null; username: string | null; id: string }) =>
  r.display_name || r.username || r.id.slice(0, 8);

function WalletsTab({ onHistory }: { onHistory: (userId: string) => void }) {
  const list = useServerFn(listCoinWallets);
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [holdersOnly, setHoldersOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [adjusting, setAdjusting] = useState<WalletRow | null>(null);
  const q = useQuery({
    queryKey: ["admin", "coins", "wallets", search, holdersOnly, page],
    queryFn: () => list({ data: { search, holdersOnly, page } }),
  });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.count / q.data.pageSize)) : 1;

  return (
    <div className="space-y-4">
      <Card>
        <form
          className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center"
          onSubmit={(e) => { e.preventDefault(); setPage(0); setSearch(draft.trim()); }}
        >
          <input
            aria-label="Search members" placeholder="Search by name or username" value={draft} disabled={holdersOnly}
            onChange={(e) => setDraft(e.target.value)} className={inp}
          />
          <button type="submit" className={btnGhost} disabled={holdersOnly}>Search</button>
          <Toggle checked={holdersOnly} onChange={(v) => { setPage(0); setHoldersOnly(v); }} label="Only members with coins" />
        </form>
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/50">
            <tr className="text-left">
              <th className="px-4 py-3">Member</th><th className="px-4 py-3">Total</th><th className="px-4 py-3">Free</th><th className="px-4 py-3">Purchased</th><th className="px-4 py-3">Earned</th>
              <th className="px-4 py-3">Spent</th><th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {(q.data?.rows ?? []).map((r) => (
              <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800">
                <td className="px-4 py-2">
                  <div className="font-medium">{memberName(r)}</div>
                  <div className="font-mono text-[11px] text-slate-500">{r.id}</div>
                  {(r.is_banned || r.is_suspended) && (
                    <div className="text-[11px] text-red-600">{r.is_banned ? "Banned" : "Suspended"}</div>
                  )}
                </td>
                <td className="px-4 py-2 font-semibold">{formatCoins(r.balance)}</td>
                <td className="px-4 py-2">{formatCoins(r.free_balance)}</td>
                <td className="px-4 py-2">{formatCoins(r.purchased_balance)}</td>
                <td className="px-4 py-2">{formatCoins(r.lifetime_earned)}</td>
                <td className="px-4 py-2">{formatCoins(r.lifetime_spent)}</td>
                <td className="whitespace-nowrap px-4 py-2 text-right">
                  <button className={`${btnGhost} mr-2`} onClick={() => onHistory(r.id)}>History</button>
                  <button className={btn} onClick={() => setAdjusting(r)}>Adjust</button>
                </td>
              </tr>
            ))}
            {q.isLoading && <tr><td colSpan={7} className="p-6 text-center text-slate-500">Loading...</td></tr>}
            {q.error && <tr><td colSpan={7} className="p-6 text-center text-red-600">{errorText(q.error)}</td></tr>}
            {q.data && q.data.rows.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-slate-500">No members found</td></tr>}
          </tbody>
        </table>
      </Card>
      <Pager page={page} pages={pages} count={q.data?.count ?? 0} onPage={setPage} />
      {adjusting && <AdjustDialog member={adjusting} onClose={() => setAdjusting(null)} />}
    </div>
  );
}

function AdjustDialog({ member, onClose }: { member: WalletRow; onClose: () => void }) {
  const qc = useQueryClient();
  const adjust = useServerFn(adjustMemberCoins);
  const [mode, setMode] = useState<"credit" | "debit">("credit");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const signed = (mode === "credit" ? 1 : -1) * toInt(amount);
  const problem = amount.trim() === "" ? "Enter an amount" : adjustmentProblem(signed, reason, member.balance);
  const m = useMutation({
    mutationFn: () => adjust({ data: { userId: member.id, amount: signed, reason: reason.trim() } }),
    onSuccess: (r) => {
      toast.success(`Done. New balance: ${formatCoins(r.balanceAfter)} coins.`);
      onClose();
      return qc.invalidateQueries({ queryKey: ["admin", "coins"] });
    },
    onError: (e) => toast.error(errorText(e)),
  });
  return (
    <Modal title={`Adjust coins — ${memberName(member)}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!problem) m.mutate(); }}>
        <p className="text-sm text-slate-600 dark:text-slate-400">Current balance: <b>{formatCoins(member.balance)}</b> coins</p>
        <div className="grid grid-cols-2 gap-2">
          {(["credit", "debit"] as const).map((k) => (
            <button
              key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}
              className={`rounded-xl border px-3 py-2 text-sm font-semibold ${
                mode === k ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300" : "border-slate-200 dark:border-slate-700"
              }`}
            >
              {k === "credit" ? "Add coins" : "Remove coins"}
            </button>
          ))}
        </div>
        <Field label="Amount"><input type="number" min={1} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} className={inp} /></Field>
        <Field label="Reason (required, saved in the audit log)">
          <textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={inp} />
        </Field>
        {problem && (amount !== "" || reason !== "") ? <p role="alert" className="text-xs text-red-600">{problem}</p> : null}
        <button type="submit" className={`${btn} w-full`} disabled={!!problem || m.isPending}>
          {m.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {problem ? "Confirm adjustment" : `Confirm ${signedCoins(signed)} coins`}
        </button>
      </form>
    </Modal>
  );
}

// ---------------- Transactions ----------------
function TransactionsTab({ userId, onClearUser }: { userId: string | undefined; onClearUser: () => void }) {
  const list = useServerFn(listCoinTransactions);
  const [kind, setKind] = useState<CoinKind | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [userId, kind, from, to]);
  const q = useQuery({
    queryKey: ["admin", "coins", "transactions", userId ?? "", kind, from, to, page],
    queryFn: () =>
      list({
        data: { page, ...(userId ? { userId } : {}), ...(kind ? { kind } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) },
      }),
  });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.count / q.data.pageSize)) : 1;

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Type">
            <select value={kind} onChange={(e) => setKind(e.target.value as CoinKind | "")} className={inp}>
              <option value="">All types</option>
              {COIN_KINDS.map((k) => <option key={k} value={k}>{COIN_KIND_LABELS[k]}</option>)}
            </select>
          </Field>
          <Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inp} /></Field>
          <Field label="To"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inp} /></Field>
        </div>
        {userId ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>Member: <b>{q.data?.filteredMember ?? userId.slice(0, 8)}</b></span>
            <button className={btnGhost} onClick={onClearUser}><X className="h-4 w-4" /> Show all members</button>
          </div>
        ) : null}
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/50">
            <tr className="text-left">
              <th className="px-4 py-3">Date</th><th className="px-4 py-3">Member</th><th className="px-4 py-3">Amount</th>
              <th className="px-4 py-3">Balance after</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Reason</th>
              <th className="px-4 py-3">Admin</th><th className="px-4 py-3">Transaction ID</th>
            </tr>
          </thead>
          <tbody>
            {(q.data?.rows ?? []).map((r) => (
              <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800">
                <td className="whitespace-nowrap px-4 py-2 text-xs">{new Date(r.created_at).toLocaleString()}</td>
                <td className="px-4 py-2">{r.member ?? r.user_id.slice(0, 8)}</td>
                <td className={`whitespace-nowrap px-4 py-2 font-semibold ${r.amount > 0 ? "text-emerald-600" : "text-red-600"}`}>{signedCoins(r.amount)}</td>
                <td className="px-4 py-2">{formatCoins(r.balance_after)}</td>
                <td className="whitespace-nowrap px-4 py-2 text-xs">{COIN_KIND_LABELS[r.kind as CoinKind] ?? r.kind}</td>
                <td className="min-w-40 px-4 py-2 text-xs">{r.reason}</td>
                <td className="px-4 py-2 text-xs">{r.created_by ? (r.admin ?? r.created_by.slice(0, 8)) : "—"}</td>
                <td className="px-4 py-2 font-mono text-[11px] text-slate-500">{r.id}</td>
              </tr>
            ))}
            {q.isLoading && <tr><td colSpan={8} className="p-6 text-center text-slate-500">Loading...</td></tr>}
            {q.error && <tr><td colSpan={8} className="p-6 text-center text-red-600">{errorText(q.error)}</td></tr>}
            {q.data && q.data.rows.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-slate-500">No transactions</td></tr>}
          </tbody>
        </table>
      </Card>
      <Pager page={page} pages={pages} count={q.data?.count ?? 0} onPage={setPage} />
    </div>
  );
}


type ProfileDesignRow = {
  id: string; design_type: "frame" | "cover" | "decoration"; name: string; description: string | null;
  asset_url: string; preview_url: string | null; cost: number; enabled: boolean; sort_order: number;
};
function ProfileDesignsTab() {
  const qc = useQueryClient();
  const list = useServerFn(listProfileDesignsAdmin);
  const saveFn = useServerFn(saveProfileDesignAdmin);
  const deleteFn = useServerFn(deleteProfileDesignAdmin);
  const q = useQuery({ queryKey: ["admin", "coins", "profile-designs"], queryFn: () => list() });
  const [form, setForm] = useState<ProfileDesignRow | null>(null);
  const [removing, setRemoving] = useState<ProfileDesignRow | null>(null);
  const fresh = (): ProfileDesignRow => ({ id: "", design_type: "frame", name: "", description: null, asset_url: "", preview_url: null, cost: 100, enabled: false, sort_order: 0 });
  const save = useMutation({
    mutationFn: (v: ProfileDesignRow) => saveFn({ data: {
      ...(v.id ? { id: v.id } : {}), design_type: v.design_type, name: v.name, description: v.description,
      asset_url: v.asset_url, preview_url: v.preview_url, cost: Number(v.cost), enabled: v.enabled, sort_order: Number(v.sort_order),
    }}),
    onSuccess: () => { toast.success("Profile design saved."); setForm(null); return qc.invalidateQueries({ queryKey: ["admin", "coins", "profile-designs"] }); },
    onError: (e) => toast.error(errorText(e)),
  });
  const patch = (key: keyof ProfileDesignRow, value: string | boolean) => setForm((old) => old ? { ...old, [key]: value } : old);
  const starterDesigns: Omit<ProfileDesignRow, "id">[] = [
    { design_type: "frame", name: "Emerald VIP Frame", description: "A green premium frame for your profile photo.", asset_url: "https://viplifes.com/coin-designs/emerald-vip-frame.svg", preview_url: "https://viplifes.com/coin-designs/emerald-vip-frame.svg", cost: 250, enabled: false, sort_order: 10 },
    { design_type: "cover", name: "Royal Gold Cover", description: "An emerald and gold premium profile cover.", asset_url: "https://viplifes.com/coin-designs/royal-gold-cover.svg", preview_url: "https://viplifes.com/coin-designs/royal-gold-cover.svg", cost: 300, enabled: false, sort_order: 10 },
    { design_type: "decoration", name: "Crown Decoration", description: "A golden crown badge for your profile photo.", asset_url: "https://viplifes.com/coin-designs/crown-decoration.svg", preview_url: "https://viplifes.com/coin-designs/crown-decoration.svg", cost: 150, enabled: false, sort_order: 10 },
  ];
  const addStarters = useMutation({
    mutationFn: async () => {
      const existing = q.data ?? [];
      const missing = starterDesigns.filter((design) => !existing.some((item) => item.name === design.name));
      for (const design of missing) {
        await saveFn({ data: design });
      }
      return missing.length;
    },
    onSuccess: async (count) => {
      toast.success(count ? count + " starter designs added as hidden items." : "Starter designs already exist.");
      await qc.invalidateQueries({ queryKey: ["admin", "coins", "profile-designs"] });
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteFn({ data: { id } }),
    onSuccess: () => {
      toast.success("Profile design deleted.");
      setRemoving(null);
      return qc.invalidateQueries({ queryKey: ["admin", "coins", "profile-designs"] });
    },
    onError: (e) => toast.error(errorText(e)),
  });
  return <div className="space-y-4">
    <Card className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Premium profile designs</h2><div className="flex flex-wrap gap-2"><button type="button" className={btnGhost} disabled={q.isLoading || addStarters.isPending} onClick={() => addStarters.mutate()}>{addStarters.isPending ? "Adding…" : "Add 3 starter designs"}</button><button className={btn} onClick={() => setForm(fresh())}><Plus className="h-4 w-4"/> Add design</button></div></div>
      <p className="text-sm text-slate-500">Add an image URL, set its Coin price, and enable it to list it in the member shop. Starter designs are added hidden; enable each only after checking the images.</p>
    </Card>
    <Card className="overflow-x-auto p-0"><table className="w-full text-sm"><thead><tr className="bg-slate-50 text-left dark:bg-slate-800"><th className="p-3">Design</th><th className="p-3">Type</th><th className="p-3">Price</th><th className="p-3">Status</th><th className="p-3"/></tr></thead><tbody>
      {(q.data ?? []).map((d: ProfileDesignRow) => <tr key={d.id} className="border-t border-slate-100 dark:border-slate-800"><td className="p-3"><div className="flex items-center gap-3"><div className="flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800"><img src={d.preview_url || d.asset_url} alt={d.name + " preview"} loading="lazy" className={d.design_type === "frame" || d.design_type === "decoration" ? "h-12 w-12 object-contain" : "h-full w-full object-cover"}/></div><div className="min-w-0"><div className="font-semibold">{d.name}</div><div className="max-w-xs truncate text-xs text-slate-500">{d.asset_url}</div></div></div></td><td className="p-3 capitalize">{d.design_type}</td><td className="p-3">{formatCoins(d.cost)}</td><td className="p-3">{d.enabled ? "Enabled" : "Hidden"}</td><td className="p-3 text-right"><div className="flex justify-end gap-1"><button className={btnGhost} onClick={() => setForm(d)}>Edit</button><button type="button" aria-label={"Delete " + d.name} title="Delete design" className="rounded-xl p-2 text-red-600 hover:bg-red-50 disabled:opacity-50" onClick={() => setRemoving(d)}><Trash2 className="h-4 w-4"/></button></div></td></tr>)}
      {q.isLoading ? <tr><td colSpan={5} className="p-5 text-center">Loading…</td></tr> : null}
      {q.error ? <tr><td colSpan={5} className="p-5 text-center text-red-600">{errorText(q.error)}</td></tr> : null}
      {!q.isLoading && !q.error && (q.data ?? []).length === 0 ? <tr><td colSpan={5} className="p-5 text-center text-slate-500">No designs yet.</td></tr> : null}
    </tbody></table></Card>
    <ConfirmDialog open={!!removing} danger title="Delete profile design"
      message={removing?.name ? 'Delete "' + removing.name + '"? Designs that have already been purchased cannot be deleted because purchase history must be preserved. Disable those designs instead.' : "Delete this design?"}
      onCancel={() => setRemoving(null)}
      onConfirm={() => { if (removing) remove.mutate(removing.id); }}
    />
    {form ? <Modal title={form.id ? "Edit profile design" : "Add profile design"} onClose={() => setForm(null)}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(form); }}>
        <Field label="Design type"><select className={inp} value={form.design_type} onChange={(e) => patch("design_type", e.target.value)}><option value="frame">Frame</option><option value="cover">Cover</option><option value="decoration">Decoration</option></select></Field>
        <Field label="Name"><input required maxLength={80} className={inp} value={form.name} onChange={(e) => patch("name", e.target.value)}/></Field>
        <Field label="Description"><textarea className={inp} value={form.description ?? ""} onChange={(e) => patch("description", e.target.value || "")}/></Field>
        <Field label="Image URL"><input required type="url" className={inp} value={form.asset_url} onChange={(e) => patch("asset_url", e.target.value)}/></Field>
        <Field label="Preview URL (optional)"><input type="url" className={inp} value={form.preview_url ?? ""} onChange={(e) => patch("preview_url", e.target.value || "")}/></Field>
        <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><div className="mb-2 text-xs font-medium text-slate-500">Live image preview</div><div className="flex min-h-28 items-center justify-center overflow-hidden rounded-lg bg-slate-50 p-2 dark:bg-slate-800"><img src={form.preview_url || form.asset_url || undefined} alt="Profile design preview" className={form.design_type === "cover" ? "max-h-32 w-full object-contain" : "h-28 w-28 object-contain"} onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}/></div></div>
        <div className="grid grid-cols-2 gap-3"><Field label="Coin price"><input required type="number" min="1" className={inp} value={form.cost} onChange={(e) => patch("cost", e.target.value)}/></Field><Field label="Sort order"><input type="number" min="0" className={inp} value={form.sort_order} onChange={(e) => patch("sort_order", e.target.value)}/></Field></div>
        <Toggle checked={form.enabled} onChange={(v) => patch("enabled", v)} label="Show in member shop"/>
        <div className="flex justify-end gap-2"><button type="button" className={btnGhost} onClick={() => setForm(null)}>Cancel</button><button className={btn} disabled={save.isPending}>{save.isPending ? "Saving…" : "Save design"}</button></div>
      </form>
    </Modal> : null}
  </div>;
}



// ---------------- Google Play refund review ----------------
function RefundReviewsTab() {
  const queryClient = useQueryClient();
  const listReviews = useServerFn(listVipCoinRefundReviews);
  const confirmRefund = useServerFn(confirmVipCoinPlayRefund);
  const [selected, setSelected] = useState<VipCoinRefundReview | null>(null);
  const query = useQuery({
    queryKey: ["admin", "coins", "play-refund-reviews"],
    queryFn: () => listReviews(),
    refetchInterval: 60_000,
  });
  const mutation = useMutation({
    mutationFn: (review: VipCoinRefundReview) =>
      confirmRefund({ data: { pubsubMessageId: review.pubsub_message_id } }),
    onSuccess: async () => {
      toast.success("Google Play refund verified and reversal recorded.");
      setSelected(null);
      await queryClient.invalidateQueries({ queryKey: ["admin", "coins", "play-refund-reviews"] });
      await queryClient.invalidateQueries({ queryKey: CONFIG_KEY });
    },
    onError: (error) => toast.error(errorText(error)),
  });

  return (
    <div className="space-y-4">
      <Card className="space-y-2">
        <h2 className="font-semibold">Google Play refund and revocation review</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Notifications are not enough to reverse coins. Selecting Verify &amp; reverse checks the purchase directly with Google Play first. Only the purchased balance can be reversed; any spent amount is recorded for manual review.
        </p>
        <p className="text-xs text-slate-500">This queue is read-only until the server credentials and Google Play RTDN connection are configured.</p>
      </Card>

      {query.isLoading ? <Card><p className="text-sm text-slate-500">Loading refund reviews…</p></Card> : null}
      {query.error ? (
        <Card className="space-y-2">
          <p className="text-sm text-red-600">{errorText(query.error)}</p>
          <button className={btnGhost} onClick={() => query.refetch()}>Try again</button>
        </Card>
      ) : null}
      {!query.isLoading && !query.error && (query.data ?? []).length === 0 ? (
        <Card><p className="text-sm text-slate-500">No Google Play refund reviews are waiting.</p></Card>
      ) : null}

      {(query.data ?? []).map((review) => (
        <Card key={review.pubsub_message_id} className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="font-semibold">{review.product_id ?? "Unknown Play product"}</div>
              <div className="mt-1 text-xs text-slate-500">Received {new Date(review.received_at).toLocaleString()}</div>
            </div>
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-200">Manual review</span>
          </div>
          {review.notification_type === 2 ? (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">Quantity-based partial refund detected. Automatic full-coin reversal is disabled; review the remaining product quantity and Creator Rewards impact manually.</p>
          ) : null}
          {review.purchase ? (
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <div><span className="text-slate-500">Member ID</span><div className="break-all font-mono text-xs">{review.purchase.user_id}</div></div>
              <div><span className="text-slate-500">Coins credited</span><div className="font-semibold">{formatCoins(review.purchase.coins_credited)}</div></div>
              <div><span className="text-slate-500">Purchase status</span><div>{review.purchase.status}</div></div>
              <div><span className="text-slate-500">Order ID</span><div className="break-all font-mono text-xs">{review.purchase.order_id ?? "Unavailable"}</div></div>
            </div>
          ) : (
            <p className="text-sm text-amber-700 dark:text-amber-300">No matching local purchase was found. This event requires manual investigation.</p>
          )}
          <div className="flex justify-end">
            <button
              className={btn}
              disabled={!review.purchase || review.purchase.status !== "credited" || review.notification_type === 2 || mutation.isPending}
              onClick={() => setSelected(review)}
            >
              {review.notification_type === 2 ? "Manual review required" : "Verify with Google Play"}
            </button>
          </div>
        </Card>
      ))}

      <ConfirmDialog
        open={!!selected}
        danger
        title="Verify and reverse Google Play purchase?"
        message={selected?.purchase
          ? `Google Play will be queried for product ${selected.product_id ?? "unknown"}. If Google confirms the void, up to ${formatCoins(selected.purchase.coins_credited)} purchased coins will be reversed. Free coins are never touched; spent coins may leave a recorded deficit. Continue?`
          : "Select a valid purchase review."}
        onCancel={() => setSelected(null)}
        onConfirm={() => { if (selected) mutation.mutate(selected); }}
      />
    </div>
  );
}

// ---------------- Shared ----------------
function Pager({ page, pages, count, onPage }: { page: number; pages: number; count: number; onPage: (p: number) => void }) {
  return (
    <div className="flex items-center justify-between text-sm text-slate-500">
      <span>{formatCoins(count)} total</span>
      <div className="flex items-center gap-2">
        <button className={btnGhost} disabled={page <= 0} onClick={() => onPage(page - 1)}>Previous</button>
        <span>Page {page + 1} of {pages}</span>
        <button className={btnGhost} disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
        <div className="mb-4 flex items-start justify-between gap-3">
          <h3 className="min-w-0 text-lg font-bold">{title}</h3>
          <button aria-label="Close" onClick={onClose} className="shrink-0 p-1"><X className="h-5 w-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
