import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useI18n } from "@/lib/i18n";

const TITLE = "Delete your account — VIP Life";
const DESCRIPTION =
  "How to delete your VIP Life account and data, what is deleted and what is kept.";

export const Route = createFileRoute("/delete-account")({
  component: DeleteAccountPage,
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function DeleteAccountPage() {
  const { t } = useI18n();
  const heading = "mt-7 text-lg sm:text-xl font-bold text-white";
  const list = "mt-3 space-y-2 pl-5 text-sm sm:text-base text-white/90 leading-relaxed";

  return (
    <div className="min-h-screen bg-[#003D25] px-4 py-8">
      <div className="mx-auto max-w-2xl bg-[#005A35] border border-[#19D66B] rounded-3xl shadow-2xl p-6 sm:p-8">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm text-white font-medium hover:underline mb-4"
        >
          <ArrowLeft className="h-4 w-4" /> {t("deleteAccount.back")}
        </Link>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white">{t("deleteAccount.title")}</h1>
        <p className="mt-4 text-sm sm:text-base text-white/90 leading-relaxed">
          {t("deleteAccount.intro")}
        </p>

        <h2 className={heading}>{t("deleteAccount.inAppTitle")}</h2>
        <ol className={`${list} list-decimal`}>
          <li>{t("deleteAccount.step1")}</li>
          <li>{t("deleteAccount.step2")}</li>
          <li>{t("deleteAccount.step3")}</li>
          <li>{t("deleteAccount.step4")}</li>
        </ol>
        <Link
          to="/account-settings"
          className="mt-4 inline-flex items-center rounded-full bg-[#19D66B] px-5 py-2.5 text-sm font-bold text-[#003D25]"
        >
          {t("deleteAccount.openSettings")}
        </Link>

        <h2 className={heading}>{t("deleteAccount.emailTitle")}</h2>
        <p className="mt-3 text-sm sm:text-base text-white/90 leading-relaxed">
          {t("deleteAccount.emailBody")}
        </p>
        <p className="mt-2 text-sm sm:text-base text-white/90 leading-relaxed">
          {t("deleteAccount.emailTime")}
        </p>

        <h2 className={heading}>{t("deleteAccount.deletedTitle")}</h2>
        <ul className={`${list} list-disc`}>
          <li>{t("deleteAccount.deleted1")}</li>
          <li>{t("deleteAccount.deleted2")}</li>
          <li>{t("deleteAccount.deleted3")}</li>
          <li>{t("deleteAccount.deleted4")}</li>
          <li>{t("deleteAccount.deletedCoins")}</li>
        </ul>

        <h2 className={heading}>{t("deleteAccount.keptTitle")}</h2>
        <ul className={`${list} list-disc`}>
          <li>{t("deleteAccount.kept1")}</li>
          <li>{t("deleteAccount.kept2")}</li>
          <li>{t("deleteAccount.kept3")}</li>
          <li>{t("deleteAccount.kept4")}</li>
        </ul>

        <p className="mt-7 text-sm sm:text-base font-semibold text-white">
          {t("deleteAccount.contact")}{" "}
          <Link to="/privacy" className="underline">
            {t("account.privacy")}
          </Link>
        </p>
      </div>
    </div>
  );
}
