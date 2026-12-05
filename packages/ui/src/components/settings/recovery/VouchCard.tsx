import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatPubkey, formatRelative } from "@wavvon/core";
import type { RecoveryContactsSectionActions, RecoveryPerson, RecoveryRequestBundle, RecoveryRequestToAttest } from "../RecoveryContactsSection";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";

/** "Garantisci per qualcuno": open the code someone gave you, and confirm it is them. */
export function VouchCard({ actions, people }: { actions: RecoveryContactsSectionActions; people: RecoveryPerson[] }) {
  const { t } = useTranslation();
  const [toAttest, setToAttest] = useState<RecoveryRequestToAttest[] | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [attestStatus, setAttestStatus] = useState<Record<string, string>>({});
  const [code, setCode] = useState("");
  const [bundle, setBundle] = useState<RecoveryRequestBundle | null>(null);
  const [status, setStatus] = useState<"idle" | "looking" | "attesting" | "attested" | string>("idle");

  useEffect(() => {
    actions.listRequestsToAttest().then(setToAttest).catch(() => setToAttest(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const nameOf = (pubkey: string) => people.find((p) => p.pubkey === pubkey)?.display_name || formatPubkey(pubkey);
  const waiting = (toAttest ?? []).filter((r) => !dismissed.has(r.id));

  async function open() {
    const id = code.trim();
    if (!id) return;
    setStatus("looking");
    try {
      setBundle(await actions.getRotationRequest(id));
      setStatus("idle");
    } catch (e) {
      setStatus(String(e));
      setBundle(null);
    }
  }

  async function attest() {
    if (!bundle) return;
    setStatus("attesting");
    try {
      await actions.attestRotationRequest(bundle);
      setStatus("attested");
    } catch (e) {
      setStatus(String(e));
    }
  }

  async function confirmListed(req: RecoveryRequestToAttest) {
    setAttestStatus((s) => ({ ...s, [req.id]: "attesting" }));
    try {
      await actions.attestRotationRequest(await actions.getRotationRequest(req.id));
      setAttestStatus((s) => ({ ...s, [req.id]: "attested" }));
    } catch (e) {
      setAttestStatus((s) => ({ ...s, [req.id]: String(e) }));
    }
  }

  const review = bundle ? (
    <div className="status-readout">
      <div>{t("recovery.vouch.asks", { name: nameOf(bundle.old_pubkey) })}</div>
      <div className="muted">{t("recovery.vouch.progress", { count: bundle.attestation_count, threshold: bundle.threshold, status: bundle.status })}</div>
      {status === "attested" ? (
        <p className="muted">{t("recovery.vouch.attested")}</p>
      ) : (
        <div className="st-actions">
          <button type="button" className="btn-small btn-primary" disabled={status === "attesting" || bundle.status !== "pending"} onClick={() => void attest()}>
            {status === "attesting" ? t("recovery.vouch.signing") : t("recovery.vouch.confirm")}
          </button>
        </div>
      )}
    </div>
  ) : null;

  const failure = status !== "idle" && status !== "looking" && status !== "attesting" && status !== "attested" ? <p className="vs-error" role="alert">{status}</p> : null;

  const queue = waiting.length > 0 ? (
    <>
      <p className="muted">{t("recovery.vouch.warning")}</p>
      {waiting.map((req) => (
        <div key={req.id} className="status-readout">
          <div>{t("recovery.vouch.asks", { name: nameOf(req.old_pubkey) })}</div>
          {req.reason && <div className="muted">{req.reason}</div>}
          <div className="muted">
            {formatRelative(req.created_at)} · {t("recovery.request.progress_sentence", { count: req.attestation_count, threshold: req.threshold })}
          </div>
          {attestStatus[req.id] === "attested" ? (
            <p className="muted">{t("recovery.vouch.attested")}</p>
          ) : (
            <div className="st-actions">
              <button type="button" className="btn-small btn-primary" disabled={attestStatus[req.id] === "attesting"} onClick={() => void confirmListed(req)}>
                {attestStatus[req.id] === "attesting" ? t("recovery.vouch.signing") : t("recovery.vouch.confirm")}
              </button>
              <button type="button" className="btn-small" onClick={() => setDismissed((d) => new Set(d).add(req.id))}>{t("recovery.vouch.not_them")}</button>
            </div>
          )}
          {attestStatus[req.id] && !["attesting", "attested"].includes(attestStatus[req.id]) && <p className="vs-error">{attestStatus[req.id]}</p>}
        </div>
      ))}
    </>
  ) : null;

  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("settings.recovery.page.vouch")}</h2>
      <SettingsCard>
        <SettingsListRow
          title={t("settings.recovery.page.vouch_title")}
          description={t("settings.recovery.page.vouch_desc")}
          extra={review || failure || queue ? <>{review}{failure}{queue}</> : undefined}
        >
          <input
            type="text"
            className="st-code"
            value={code}
            placeholder={t("settings.recovery.page.code")}
            aria-label={t("settings.recovery.page.vouch_title")}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void open(); }}
          />
          <button type="button" className="btn-small" disabled={status === "looking" || !code.trim()} onClick={() => void open()}>
            {t("settings.recovery.page.open")}
          </button>
        </SettingsListRow>
      </SettingsCard>
    </div>
  );
}
