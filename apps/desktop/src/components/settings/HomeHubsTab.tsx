import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { HomeHubsPage } from "@wavvon/ui";
import type { Hub } from "../../types";

interface HomeHubList {
  hubs: string[];
}

interface SetHomeHubListResult {
  posted_count: number;
  failures: { url: string; error: string }[];
}

export function HomeHubsTab({ hubs, activeHubUrl }: { hubs: Hub[]; activeHubUrl: string }) {
  const { t } = useTranslation();
  const [saved, setSaved] = useState<string[] | null>(null);

  useEffect(() => {
    invoke<HomeHubList | null>("get_home_hub_list")
      .then((list) => setSaved(list?.hubs ?? []))
      .catch(() => setSaved([]));
  }, []);

  async function publish(urls: string[]) {
    const result = await invoke<SetHomeHubListResult>("set_home_hub_list", { urls });
    setSaved(urls);
    const reached = t("settings.account.home_hubs.saved_count", { count: result.posted_count });
    if (result.failures.length === 0) return reached;
    return `${reached} ${t("settings.account.home_hubs.failed_to_reach")} ${result.failures.map((f) => `${f.url} (${f.error})`).join(", ")}`;
  }

  return (
    <HomeHubsPage
      saved={saved}
      known={hubs.map((h) => ({ url: h.hub_url, name: h.hub_name, icon: h.hub_icon }))}
      currentHubUrl={activeHubUrl}
      onSave={publish}
    />
  );
}
