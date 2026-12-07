import type { ThemesController } from "@wavvon/ui";
import { AppearanceSettings } from "@wavvon/ui";
import { fetchWithTimeout } from "@platform";
import { DISCOVERY_URL } from "../../../constants";

export function AppearanceTab({ themes }: { themes: ThemesController }) {
  return (
    <AppearanceSettings
      themes={themes}
      clientVersion={import.meta.env.VITE_APP_VERSION}
      gallery={DISCOVERY_URL ? { fetchWithTimeout, discoveryUrl: DISCOVERY_URL } : undefined}
    />
  );
}
