import { useState } from "react";
import { NotificationsSettings, type NotificationValues } from "@wavvon/ui";
import { VOICE_SOUNDS_KEY } from "../../hooks/useSyncedLocal";

interface Props {
  mentionPingEnabled: boolean;
  onMentionPingChange: (v: boolean) => void;
  hideBirthdays: boolean;
  onToggleHideBirthdays: () => void;
}

function voiceSoundsOn(): boolean {
  try { return localStorage.getItem(VOICE_SOUNDS_KEY) !== "0"; } catch { return true; }
}

export function NotificationsTab(props: Props) {
  const [voiceSounds, setVoiceSounds] = useState(voiceSoundsOn);
  const saved: NotificationValues = {
    mentionSound: props.mentionPingEnabled,
    voiceSounds,
    birthdays: !props.hideBirthdays,
    closedApp: false,
  };

  async function save(changed: Partial<NotificationValues>) {
    if (changed.mentionSound !== undefined) props.onMentionPingChange(changed.mentionSound);
    if (changed.voiceSounds !== undefined) {
      try { localStorage.setItem(VOICE_SOUNDS_KEY, changed.voiceSounds ? "1" : "0"); } catch { /* ignore */ }
      setVoiceSounds(changed.voiceSounds);
    }
    if (changed.birthdays !== undefined) props.onToggleHideBirthdays();
  }

  return <NotificationsSettings saved={saved} onSave={save} appShell />;
}
