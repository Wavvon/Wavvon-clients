import { useTranslation } from "react-i18next";
import type { Hub } from "@shared/types";
import { mayCloseSettings, SettingsModal, type KeybindingsState } from "@wavvon/ui";
import { SettingsPage } from "./SettingsPage";
import type { useSettingsProfile } from "../../hooks/useSettingsProfile";
import type { useNotificationPrefs } from "../../hooks/useNotificationPrefs";
import type { WebPush } from "../../hooks/useWebPush";
import { setScoped } from "../../utils/accountScope";

type SettingsProfileState = ReturnType<typeof useSettingsProfile>;
type NotifyPrefsState = ReturnType<typeof useNotificationPrefs>;

export interface SettingsPageContainerProps {
  settingsProfile: SettingsProfileState;
  notifyPrefs: NotifyPrefsState;
  hubs: Hub[];
  hubsReady: boolean;
  publicKey: string | null;
  blockedUsers: Set<string>;
  knownNames: Record<string, string | null>;
  inVoice: boolean;
  onHubProfileSaved: (hubId: string) => void;
  onUnblock: (pubkey: string) => void;
  webPush: WebPush;
  keybindings: KeybindingsState;
}

// Wraps App's Settings overlay + the useSettingsProfile/useNotificationPrefs
// grouped state (state-access-design.md Phase 1), including the show/hide
// gate App used to own inline.
export function SettingsPageContainer({
  settingsProfile, notifyPrefs, hubs, hubsReady, publicKey, blockedUsers,
  knownNames, inVoice, onHubProfileSaved, onUnblock, webPush, keybindings,
}: SettingsPageContainerProps) {
  const { t } = useTranslation();
  if (!settingsProfile.showSettings) return null;
  const close = async () => { if (await mayCloseSettings(t)) settingsProfile.setShowSettings(false); };

  return (
    <SettingsModal onClose={close}>
      <SettingsPage
        tab={settingsProfile.settingsTab}
        onTab={settingsProfile.setSettingsTab}
        onClose={close}
        hubs={hubs}
        hubsReady={hubsReady}
        publicKey={publicKey}
        themes={settingsProfile.themes}
        onHubProfileSaved={onHubProfileSaved}
        webPush={webPush}
        mentionPingEnabled={settingsProfile.mentionPingEnabled}
        onMentionPingChange={(v) => {
          settingsProfile.setMentionPingEnabled(v);
          try { setScoped("wavvon.mentionPing", v ? "1" : "0"); } catch {}
        }}
        blocks={Array.from(blockedUsers).map((p) => ({ pubkey: p, since: 0 }))}
        onUnblock={onUnblock}
        knownNames={knownNames}
        hideBirthdays={notifyPrefs.hideBirthdays}
        onToggleHideBirthdays={notifyPrefs.toggleHideBirthdays}
        inVoice={inVoice}
        keybindings={keybindings}
      />
    </SettingsModal>
  );
}
