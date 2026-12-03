import {
  ContentReportsSection,
  BanlistFlagsSection,
  AutomodWebhookSection,
  LockdownSection,
} from "@wavvon/ui";
import { activeHubSupports } from "@platform";
import { useTranslation } from "react-i18next";
import {
  listReports,
  listBanlistFlags,
  dismissBanlistFlag,
  reviewReport,
  getModerationSettings,
  patchModerationSettings,
  getLockdown,
  putLockdown,
} from "../../platform/commands/moderation";

// Module-level: each section loads on mount, and a new object every render
// would reload it every render.
const contentReportActions = { listReports, reviewReport };
const automodActions = { getModerationSettings, patchModerationSettings };
const lockdownActions = { getLockdown, putLockdown };

export function ModerationTab({ hubName, memberName }: {
  hubName?: (pubkey: string) => string | undefined;
  memberName?: (pubkey: string) => string | undefined;
}) {
  const { t } = useTranslation();
  return (
    <section>
      <h1>{t("channel.settings.tab_moderation")}</h1>
      <p className="muted">{t("hub.admin.moderation.hint")}</p>
      {activeHubSupports("hub.lockdown") && <LockdownSection actions={lockdownActions} />}
      <ContentReportsSection actions={contentReportActions} />
      {activeHubSupports("moderation.banlistflags") && (
        <BanlistFlagsSection actions={{ listFlags: listBanlistFlags, dismissFlag: dismissBanlistFlag, hubName, memberName }} />
      )}
      <AutomodWebhookSection actions={automodActions} />
    </section>
  );
}
