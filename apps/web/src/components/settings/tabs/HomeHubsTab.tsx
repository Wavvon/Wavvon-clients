import { useTranslation } from "react-i18next";
import type { Hub } from "@shared/types";
import type { IdentityRecord } from "@identity/index";
import type { PerAccountProps } from "@wavvon/ui";
import { HomeHubsSection } from "../HomeHubsSection";
import { MULTI_HUB } from "../../../constants";
import { MoveToUserClientSection } from "../MoveToUserClientSection";

interface Props extends PerAccountProps<IdentityRecord> {
  hubs: Hub[];
}

// The home-hub list follows the settings account picker, like Devices and
// Privacy. The hub build has no list to edit, only the way out to the user
// client.
export function HomeHubsTab(props: Props) {
  const { t } = useTranslation();
  const activeHubUrl = props.hubs.find((h) => h.is_active)?.hub_url;
  if (!props.managing) return null;
  if (MULTI_HUB) return <HomeHubsSection hubs={props.hubs} activeHubUrl={activeHubUrl} account={props.managing} />;
  return (
    <section>
      <h1>{t("settings.menu.user.homehubs")}</h1>
      <MoveToUserClientSection account={props.managing} activeHubUrl={activeHubUrl} />
    </section>
  );
}
