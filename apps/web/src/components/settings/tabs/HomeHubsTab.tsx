import { useTranslation } from "react-i18next";
import type { Hub } from "@shared/types";
import type { IdentityRecord } from "@identity/index";
import type { PerAccountProps } from "@wavvon/ui";
import { HomeHubsSection } from "../HomeHubsSection";
import { DISCOVERY_URL, MULTI_HUB } from "../../../constants";
import { FindableDirectorySection } from "../FindableDirectorySection";
import { MoveToUserClientSection } from "../MoveToUserClientSection";

interface Props extends PerAccountProps<IdentityRecord> {
  hubs: Hub[];
}

// The home-hub list follows the managing-account selector, like the Devices
// and Privacy pages.
export function HomeHubsTab(props: Props) {
  const { t } = useTranslation();
  const activeHubUrl = props.hubs.find((h) => h.is_active)?.hub_url;
  return (
    <section>
      <h1>{t("settings.menu.user.homehubs")}</h1>
      {MULTI_HUB && props.managing && <HomeHubsSection activeHubUrl={activeHubUrl} account={props.managing} />}
      {DISCOVERY_URL && props.managing && <FindableDirectorySection account={props.managing} directoryUrl={DISCOVERY_URL} />}
      {!MULTI_HUB && props.managing && <MoveToUserClientSection account={props.managing} activeHubUrl={activeHubUrl} />}
    </section>
  );
}
