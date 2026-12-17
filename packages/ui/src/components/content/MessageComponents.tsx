import { useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { ComponentRow } from "../../types";

interface Props {
  rows: ComponentRow[];
  messageId: string;
  onInteract: (messageId: string, customId: string, values: string[]) => void;
}

export function MessageComponents({ rows, messageId, onInteract }: Props) {
  const { t } = useTranslation();
  const [disabledIds, setDisabledIds] = useState<Set<string>>(new Set());

  const fireInteraction = useCallback(
    (customId: string, values: string[]) => {
      setDisabledIds((prev) => new Set(prev).add(customId));

      setTimeout(() => {
        setDisabledIds((prev) => {
          const next = new Set(prev);
          next.delete(customId);
          return next;
        });
      }, 5000);

      onInteract(messageId, customId, values);
    },
    [messageId, onInteract],
  );

  if (!rows.length) return null;
  return (
    <div className="message-components">
      {rows.map((row, ri) => (
        <div key={ri} className="component-row">
          {row.components.map((c, ci) => {
            if (c.type === "button") {
              const isDisabled = c.disabled || disabledIds.has(c.custom_id);
              return (
                <button
                  key={ci}
                  className={`component-btn component-btn--${c.style ?? "secondary"}`}
                  disabled={isDisabled}
                  onClick={() => fireInteraction(c.custom_id, [])}
                >
                  {c.label}
                </button>
              );
            }
            if (c.type === "select") {
              const isDisabled = disabledIds.has(c.custom_id);
              return (
                <select
                  key={ci}
                  className="component-select"
                  disabled={isDisabled}
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) fireInteraction(c.custom_id, [e.target.value]);
                  }}
                >
                  <option value="" disabled>{c.placeholder ?? t("message.component.select")}</option>
                  {c.options?.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              );
            }
            return null;
          })}
        </div>
      ))}
    </div>
  );
}
