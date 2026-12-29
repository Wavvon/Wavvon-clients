import type { ThemesController } from "@wavvon/ui";
import { AppearanceSettings } from "@wavvon/ui";
import { fetchWithTimeout } from "@platform";
import { DISCOVERY_URL } from "../../../constants";
import { useStatusColours } from "../../../utils/statusColours";

export function AppearanceTab({ themes }: { themes: ThemesController }) {
  const statusColours = useStatusColours();
  return (
    <AppearanceSettings
      themes={themes}
      clientVersion={import.meta.env.VITE_APP_VERSION}
      gallery={DISCOVERY_URL ? { fetchWithTimeout, discoveryUrl: DISCOVERY_URL } : undefined}
      statusColours={statusColours}
    />
  );
}
