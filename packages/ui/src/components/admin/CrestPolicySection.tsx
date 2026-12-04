import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDraftSection } from "../settings/SettingsDraft";

export interface CrestPolicy {
  policy: "all" | "allies" | "none";
  blocklist: string[];
}

export interface CrestPolicyActions {
  get: () => Promise<CrestPolicy>;
  save: (policy: CrestPolicy) => Promise<void>;
}

const POLICIES: CrestPolicy["policy"][] = ["all", "allies", "none"];

/** Hub settings › Connections: which other hubs' crests show here
 *  (hub-crest.md), plus hubs never to show. */
export function CrestPolicySection({ actions }: { actions: CrestPolicyActions }) {
  const { t } = useTranslation();
  const [saved, setSaved] = useState<CrestPolicy | null>(null);
  const [policy, setPolicy] = useState<CrestPolicy["policy"]>("all");
  const [blocked, setBlocked] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    actions.get().then((p) => {
      setSaved(p);
      setPolicy(p.policy);
      setBlocked(p.blocklist.join("\n"));
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [actions]);

  const blocklist = blocked.split("\n").map((l) => l.trim()).filter(Boolean);
  useDraftSection(
    "crest-policy",
    !!saved && (policy !== saved.policy || blocklist.join("\n") !== saved.blocklist.join("\n")),
    async () => {
      const next = { policy, blocklist };
      await actions.save(next);
      setSaved(next);
    },
    () => {
      if (!saved) return;
      setPolicy(saved.policy);
      setBlocked(saved.blocklist.join("\n"));
    },
  );

  return (
    <section>
      <h1>{t("hub.admin.crest_policy.title")}</h1>
      <p className="muted">{t("hub.admin.crest_policy.hint")}</p>
      {error && <p className="error-text">{error}</p>}
      {saved && (
        <>
          <div role="radiogroup" aria-label={t("hub.admin.crest_policy.title")} className="settings-section">
            {POLICIES.map((p) => (
              <label key={p} className="crest-choice-row">
                <input type="radio" name="crest-policy" checked={policy === p} onChange={() => setPolicy(p)} />
                <span>{t(`hub.admin.crest_policy.${p}`)}</span>
              </label>
            ))}
          </div>
          <label className="settings-label" htmlFor="crest-blocklist">{t("hub.admin.crest_policy.blocklist")}</label>
          <p className="muted">{t("hub.admin.crest_policy.blocklist_hint")}</p>
          <textarea
            id="crest-blocklist"
            rows={4}
            value={blocked}
            onChange={(e) => setBlocked(e.target.value)}
            placeholder="https://hub.example"
            style={{ width: "100%" }}
          />
        </>
      )}
    </section>
  );
}
