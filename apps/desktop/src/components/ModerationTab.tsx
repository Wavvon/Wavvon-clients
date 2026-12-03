import { useTranslation } from "react-i18next";
import {
  ContentReportsSection,
  BanlistFlagsSection,
  AutomodWebhookSection,
  FederatedBanlistSection,
  LockdownSection,
} from "@wavvon/ui";
import { contentReportActions, automodActions, banlistActions, lockdownActions, listBanlistFlags, dismissBanlistFlag } from "../hooks/hubAdminActions";

/** Desktop's moderation tab. Web has had one since the moderation suite
 *  shipped; desktop had no surface for any of it, so a moderator here could
 *  not see what members had flagged.
 *
 *  Reports, the automod webhook and federated ban lists. The
 *  outgoing-webhook manager is here too, in its own admin tab rather than
 *  this one — same place web keeps it. */
export function ModerationTab({ lockdown = false, banlistFlags = false, hubName, memberName }: {
  lockdown?: boolean;
  banlistFlags?: boolean;
  hubName?: (pubkey: string) => string | undefined;
  memberName?: (pubkey: string) => string | undefined;
}) {
  const { t } = useTranslation();
  return (
    <section>
      <h1>{t("channel.settings.tab_moderation")}</h1>
      {lockdown && <LockdownSection actions={lockdownActions} />}
      <ContentReportsSection actions={contentReportActions} />
      {banlistFlags && (
        <BanlistFlagsSection actions={{ listFlags: listBanlistFlags, dismissFlag: dismissBanlistFlag, hubName, memberName }} />
      )}
      <AutomodWebhookSection actions={automodActions} />
      <FederatedBanlistSection actions={banlistActions} />
    </section>
  );
}
