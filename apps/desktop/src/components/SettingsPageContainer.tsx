import type { KeybindingsState } from "@wavvon/ui";
import { SettingsPage } from "./SettingsPage";
import type { Hub } from "../types";
import type { useVoice } from "../hooks/useVoice";
import type { useChannelMessages } from "../hooks/useChannelMessages";
import type { useSettingsProfile } from "../hooks/useSettingsProfile";

interface Props {
  onClose: () => void;
  onHubProfileSaved: (hubId: string) => void;
  hubs: Hub[];
  hubsReady: boolean;
  awayHubs: string[];
  activeHubId: string | null;
  publicKey: string | null;
  blockedUsers: Set<string>;
  onUnblock: (pubkey: string) => void;
  knownNames: Record<string, string | null>;
  hideBirthdays: boolean;
  onToggleHideBirthdays: () => void;

  voice: ReturnType<typeof useVoice>;
  channelMessages: ReturnType<typeof useChannelMessages>;
  settingsProfile: ReturnType<typeof useSettingsProfile>;
  keybindings: KeybindingsState;
}

// Absorbs the SettingsPage call site the same way the sidebar/content-area
// containers do: grouped hook-result objects (voice, channelMessages,
// settingsProfile) replace the flat prop list.
export function SettingsPageContainer({
  onClose, onHubProfileSaved, hubs, hubsReady, awayHubs, activeHubId, publicKey,
  blockedUsers, onUnblock, knownNames,
  hideBirthdays, onToggleHideBirthdays,
  voice, channelMessages, settingsProfile, keybindings,
}: Props) {
  return (
    <SettingsPage
      tab={settingsProfile.settingsTab}
      onTab={settingsProfile.setSettingsTab}
      onClose={onClose}
      onHubProfileSaved={onHubProfileSaved}
      hubs={hubs}
      hubsReady={hubsReady}
      awayHubs={awayHubs}
      themes={settingsProfile.themes}
      activeHubId={activeHubId}
      activeHubUrl={hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? ""}
      publicKey={publicKey}
      voice={voice}
      mentionPingEnabled={channelMessages.mentionPingEnabled}
      onMentionPingChange={channelMessages.setMentionPingEnabled}
      onClearLocalData={settingsProfile.handleClearLocalData}
      blocks={Array.from(blockedUsers).map((p) => ({ pubkey: p, since: 0 }))}
      onUnblock={onUnblock}
      knownNames={knownNames}
      hideBirthdays={hideBirthdays}
      onToggleHideBirthdays={onToggleHideBirthdays}
      keybindings={keybindings}
    />
  );
}
