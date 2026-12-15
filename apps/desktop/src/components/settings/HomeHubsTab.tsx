import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { HomeHubsPage } from "@wavvon/ui";
import type { Hub } from "../../types";

interface HomeHubListView {
  list: { hubs: string[] } | null;
  read_only: boolean;
}

interface SetHomeHubListResult {
  posted_count: number;
  failures: { url: string; error: string }[];
}

export function HomeHubsTab({ hubs, activeHubUrl }: { hubs: Hub[]; activeHubUrl: string }) {
  const { t } = useTranslation();
  const [saved, setSaved] = useState<string[] | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  // A string key, so a re-render with the same hubs does not ask again.
  const hubUrls = hubs.map((h) => h.hub_url).join(" ");

  useEffect(() => {
    let live = true;
    invoke<HomeHubListView>("fetch_home_hub_list", { hubUrls: hubUrls ? hubUrls.split(" ") : [] })
      .then((view) => {
        if (!live) return;
        setSaved(view.list?.hubs ?? []);
        setReadOnly(view.read_only);
      })
      .catch(() => { if (live) setSaved([]); });
    return () => { live = false; };
  }, [hubUrls]);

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
      known={hubs.map((h) => ({ url: h.hub_url, name: h.hub_name, icon: h.hub_icon, id: h.hub_id }))}
      currentHubUrl={activeHubUrl}
      readOnly={readOnly}
      onSave={publish}
    />
  );
}
