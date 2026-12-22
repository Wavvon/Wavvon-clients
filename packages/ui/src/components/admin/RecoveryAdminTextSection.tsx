import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorRetry } from "../ErrorRetry";
import { useDraftSection } from "../settings/SettingsDraft";
import { SettingsListRow } from "../settings/SettingsListRow";
import { errorText } from "../../utils/hubErrorText";

/** The hub's own limit on the text, in characters. */
export const RECOVERY_ADMIN_TEXT_MAX = 1000;

export interface RecoveryAdminTextActions {
  /** The text the hub holds, or null when its admins wrote none. */
  get: () => Promise<string | null>;
  /** Sends the text; an empty one clears it. Throws when the hub refuses. */
  save: (text: string) => Promise<void>;
}

/** How this hub's admins decide when a recovery names them as guardian, in
 *  their own words: members read it when they choose this hub as a guardian
 *  (`recovery.admin.guardiantext`). */
export function RecoveryAdminTextSection({ actions }: { actions: RecoveryAdminTextActions }) {
  const { t } = useTranslation();
  const [saved, setSaved] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);

  async function load() {
    try {
      const v = (await actions.get()) ?? "";
      setSaved(v);
      setText(v);
      setLoadError(null);
    } catch (e) {
      setLoadError(errorText(e));
    }
  }

  useEffect(() => {
    void load();
  }, [actions]); // eslint-disable-line react-hooks/exhaustive-deps

  const length = [...text].length;
  const tooLong = length > RECOVERY_ADMIN_TEXT_MAX;
  const dirty = saved !== null && text.trim() !== saved.trim();

  useDraftSection(
    "recovery-admin-text",
    dirty,
    async () => {
      if (tooLong) throw new Error(t("hub.admin.recovery_text.too_long", { max: RECOVERY_ADMIN_TEXT_MAX }));
      const sent = text.trim();
      await actions.save(sent);
      setSaved(sent);
      // An edit made while the hub was answering stays.
      setText((now) => (now.trim() === sent ? sent : now));
    },
    () => setText(saved ?? ""),
  );

  if (loadError) return <ErrorRetry message={loadError} onRetry={() => void load()} />;

  return (
    <SettingsListRow
      className="recovery-admin-text-field"
      title={t("hub.admin.recovery_text.title")}
      description={t("hub.admin.recovery_text.hint")}
      extra={
        <>
          <textarea
            value={text}
            disabled={saved === null}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("hub.admin.recovery_text.placeholder")}
            aria-label={t("hub.admin.recovery_text.title")}
          />
          <span className={tooLong ? "error-text" : "muted"} aria-live="polite">
            {t("hub.admin.recovery_text.count", { count: length, max: RECOVERY_ADMIN_TEXT_MAX })}
          </span>
        </>
      }
    />
  );
}
