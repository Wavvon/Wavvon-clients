import { useTranslation } from "react-i18next";
import { RecoveryContactsSection } from "@wavvon/ui";
import { buildRecoveryActions } from "../../utils/recoveryActions";

export function RecoveryTab({ activeHubUrl, isAdmin }: { activeHubUrl: string; isAdmin: boolean }) {
  const { t } = useTranslation();
  return (
    <section>
      <h1>{t("settings.menu.user.recovery")}</h1>
      {activeHubUrl && <RecoveryContactsSection isAdmin={isAdmin} actions={buildRecoveryActions(activeHubUrl)} />}
    </section>
  );
}
