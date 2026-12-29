import { useState } from "react";
import { deviceThemeStore, useThemes } from "@wavvon/ui";
import type { SettingsTab } from "@components/settings/SettingsPage";
import { getPostSwitchReturn } from "@identity/index";
import { getScoped } from "../utils/accountScope";
import { MULTI_HUB } from "../constants";

export function useSettingsProfile(initialView?: "settings-account") {
  // Two ways to land back on Settings → Account after a switch: `initialView`
  // (the in-place path — AccountRoot forwards it as a prop, set in memory,
  // no storage involved) or the one-shot `getPostSwitchReturn()` flag (the
  // reload-fallback path only, written to sessionStorage just before the
  // reload). Consumed at module init, NOT here — a render-time read+remove
  // races StrictMode's double render.
  const postSwitchReturn = getPostSwitchReturn();
  const effectiveInitialView = initialView ?? (postSwitchReturn === "settings-account" ? "settings-account" : undefined);
  const [showSettings, setShowSettings] = useState(effectiveInitialView === "settings-account");
  const [settingsTab, setSettingsTab] = useState<SettingsTab>(
    effectiveInitialView === "settings-account" ? "account" : "profile",
  );
  const themes = useThemes(deviceThemeStore, { hubThemesDefault: !MULTI_HUB });

  const [mentionPingEnabled, setMentionPingEnabled] = useState<boolean>(() => {
    try { return getScoped("wavvon.mentionPing") !== "0"; } catch { return true; }
  });

  return {
    showSettings,
    setShowSettings,
    settingsTab,
    setSettingsTab,
    themes,
    mentionPingEnabled,
    setMentionPingEnabled,
  };
}
