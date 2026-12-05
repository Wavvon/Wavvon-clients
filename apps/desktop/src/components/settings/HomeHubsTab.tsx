import { useTranslation } from "react-i18next";
import { HomeHubSection } from "../HomeHubSection";
import { FindableDirectorySection } from "../FindableDirectorySection";
import { DISCOVERY_URL } from "../../constants";
import type { Hub } from "../../types";

export function HomeHubsTab({ hubs }: { hubs: Hub[] }) {
  const { t } = useTranslation();
  return (
    <section>
      <h1>{t("settings.menu.user.homehubs")}</h1>
      <HomeHubSection hubs={hubs} />
      {DISCOVERY_URL && <FindableDirectorySection directoryUrl={DISCOVERY_URL} />}
    </section>
  );
}
