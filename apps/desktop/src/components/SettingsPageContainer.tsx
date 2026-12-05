import { SettingsPage } from "./SettingsPage";
import type { Hub } from "../types";
import type { useVoice } from "../hooks/useVoice";
import type { useChannelMessages } from "../hooks/useChannelMessages";
import type { useSettingsProfile } from "../hooks/useSettingsProfile";

interface Props {
  onClose: () => void;
  onHubProfileSaved: (hubId: string) => void;
  hubs: Hub[];
  activeHubId: string | null;
  isAdmin: boolean;
  publicKey: string | null;
  blockedUsers: Set<string>;
  onUnblock: (pubkey: string) => void;
  knownNames: Record<string, string | null>;
  hideBirthdays: boolean;
  onToggleHideBirthdays: () => void;

  voice: ReturnType<typeof useVoice>;
  channelMessages: ReturnType<typeof useChannelMessages>;
  settingsProfile: ReturnType<typeof useSettingsProfile>;
}

// Absorbs the SettingsPage call site the same way the sidebar/content-area
// containers do: grouped hook-result objects (voice, channelMessages,
// settingsProfile) replace the flat prop list.
export function SettingsPageContainer({
  onClose, onHubProfileSaved, hubs, activeHubId, isAdmin, publicKey,
  blockedUsers, onUnblock, knownNames,
  hideBirthdays, onToggleHideBirthdays,
  voice, channelMessages, settingsProfile,
}: Props) {
  return (
    <SettingsPage
      tab={settingsProfile.settingsTab}
      onTab={settingsProfile.setSettingsTab}
      onClose={onClose}
      onHubProfileSaved={onHubProfileSaved}
      hubs={hubs}
      themes={settingsProfile.themes}
      activeHubId={activeHubId}
      activeHubUrl={hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? ""}
      isAdmin={isAdmin}
      publicKey={publicKey}
      voice={voice}
      mentionPingEnabled={channelMessages.mentionPingEnabled}
      onMentionPingChange={channelMessages.setMentionPingEnabled}
      recoveryPhrase={settingsProfile.recoveryPhrase}
      onShowRecovery={settingsProfile.handleShowRecovery}
      onClearLocalData={settingsProfile.handleClearLocalData}
      blocks={Array.from(blockedUsers).map((p) => ({ pubkey: p, since: 0 }))}
      onUnblock={onUnblock}
      knownNames={knownNames}
      hideBirthdays={hideBirthdays}
      onToggleHideBirthdays={onToggleHideBirthdays}
    />
  );
}
