import type { Reaction } from "../../types";
import { useWritingOff } from "./WritingOff";
import { useTranslation } from "react-i18next";

export function MessageReactions({
  reactions,
  onToggle,
}: {
  reactions: Reaction[];
  /** Absent where the viewer cannot react (an allied channel): the chips only show the counts. */
  onToggle?: (emoji: string) => void;
}) {
  const { t } = useTranslation();
  const off = useWritingOff()(undefined);
  if (!reactions || reactions.length === 0) return null;
  return (
    <div className="message-reactions">
      {reactions.map((r) => (
        <button
          key={r.emoji}
          className={`reaction-chip ${r.me ? "mine" : ""}`}
          disabled={!onToggle || off.disabled}
          onClick={() => onToggle?.(r.emoji)}
          title={off.title ?? (onToggle ? (r.me ? t("message.reaction.remove") : t("message.reaction.add")) : undefined)}
        >
          <span className="reaction-emoji">{r.emoji}</span>
          <span className="reaction-count">{r.count}</span>
        </button>
      ))}
    </div>
  );
}
