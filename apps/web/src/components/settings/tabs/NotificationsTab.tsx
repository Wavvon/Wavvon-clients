import { useState } from "react";
import { NotificationsSettings, type NotificationValues } from "@wavvon/ui";
import { getScoped, setScoped } from "@shared/utils/accountScope";
import type { WebPush } from "../../../hooks/useWebPush";

interface Props {
  mentionPingEnabled?: boolean;
  onMentionPingChange?: (v: boolean) => void;
  webPush?: WebPush;
  hideBirthdays: boolean;
  onToggleHideBirthdays: () => void;
}

function voiceSoundsOn(): boolean {
  try { return getScoped("wavvon.voiceSounds") !== "0"; } catch { return true; }
}

export function NotificationsTab(props: Props) {
  const [voiceSounds, setVoiceSounds] = useState(voiceSoundsOn);
  const saved: NotificationValues = {
    mentionSound: props.mentionPingEnabled ?? true,
    voiceSounds,
    birthdays: !props.hideBirthdays,
    closedApp: props.webPush?.enabled ?? false,
  };

  async function save(changed: Partial<NotificationValues>) {
    if (changed.mentionSound !== undefined) props.onMentionPingChange?.(changed.mentionSound);
    if (changed.voiceSounds !== undefined) {
      try { setScoped("wavvon.voiceSounds", changed.voiceSounds ? "1" : "0"); } catch { /* ignore */ }
      setVoiceSounds(changed.voiceSounds);
    }
    if (changed.birthdays !== undefined) props.onToggleHideBirthdays();
    if (changed.closedApp !== undefined) await props.webPush?.setEnabled(changed.closedApp);
  }

  return (
    <NotificationsSettings
      saved={saved}
      onSave={save}
      closedApp={props.webPush && { supported: props.webPush.supported, denied: props.webPush.permission === "denied" }}
    />
  );
}
