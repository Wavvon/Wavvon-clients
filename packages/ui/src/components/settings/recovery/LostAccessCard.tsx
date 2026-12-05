import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { RecoveryContactsSectionActions, RecoveryPerson, RecoveryRequestBundle } from "../RecoveryContactsSection";
import { Avatar } from "../../Avatar";
import { formatPubkey } from "@wavvon/core";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";

const POLL_MS = 5000;

/** "Hai perso l'accesso?": ask your contacts to vouch for a new account, or check a request already made. */
export function LostAccessCard({ actions, people }: { actions: RecoveryContactsSectionActions; people: RecoveryPerson[] }) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const [search, setSearch] = useState("");
  const [oldPubkey, setOldPubkey] = useState("");
  const [reason, setReason] = useState("");
  const [request, setRequest] = useState<RecoveryRequestBundle | null>(null);
  const [status, setStatus] = useState<"idle" | "opening" | string>("idle");
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (poll.current) clearInterval(poll.current);
    if (request && request.status === "pending") {
      poll.current = setInterval(() => {
        actions.getRotationRequest(request.id).then(setRequest).catch(() => {});
      }, POLL_MS);
    }
    return () => { if (poll.current) clearInterval(poll.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.id, request?.status]);

  const matches = (p: RecoveryPerson) =>
    !search.trim() || (p.display_name ?? "").toLowerCase().includes(search.trim().toLowerCase());

  async function open() {
    const key = oldPubkey.trim();
    if (!key) return;
    setStatus("opening");
    try {
      setRequest(await actions.openRotationRequest(key, reason.trim() || undefined));
      setAsking(false);
      setStatus("idle");
    } catch (e) {
      setStatus(String(e));
    }
  }

  async function check() {
    const id = code.trim();
    if (!id) return;
    setChecking(true);
    setStatus("idle");
    try {
      setRequest(await actions.getRotationRequest(id));
      setAsking(false);
    } catch (e) {
      setStatus(String(e));
    } finally {
      setChecking(false);
    }
  }

  const form = asking ? (
    <>
      <label className="vs-row-title">{t("recovery.request.who_were_you")}</label>
      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("recovery.people.search")} aria-label={t("recovery.request.who_were_you")} />
      {search.trim() && (
        <div className="st-pick-list">
          {people.filter(matches).map((p) => (
            <label key={p.pubkey} className="st-pick" title={p.pubkey}>
              <input type="radio" name="recovery-old-account" checked={oldPubkey === p.pubkey} onChange={() => setOldPubkey(p.pubkey)} />
              <Avatar src={p.avatar} name={p.display_name || p.pubkey} pubkey={p.pubkey} size={22} />
              <span>{p.display_name || formatPubkey(p.pubkey)}</span>
            </label>
          ))}
        </div>
      )}
      <details>
        <summary className="muted">{t("recovery.request.by_key")}</summary>
        <input type="text" value={oldPubkey} onChange={(e) => setOldPubkey(e.target.value)} placeholder={t("recovery.request.old_pubkey_placeholder")} />
      </details>
      <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("recovery.request.reason_placeholder")} />
      <div className="st-actions">
        <button type="button" className="btn-small btn-primary" disabled={status === "opening" || !oldPubkey.trim()} onClick={() => void open()}>
          {status === "opening" ? t("recovery.request.opening") : t("recovery.request.open")}
        </button>
        <button type="button" className="btn-small" onClick={() => setAsking(false)}>{t("modal.cancel")}</button>
      </div>
    </>
  ) : null;

  const progress = request ? (
    <div className="status-readout">
      <div>{t("recovery.request.progress_sentence", { count: request.attestation_count, threshold: request.threshold })}</div>
      <details>
        <summary className="muted">{t("recovery.request.id_label")}</summary>
        <code>{request.id}</code>
        <div className="muted">{t("recovery.request.share_hint")}</div>
      </details>
      <div className="st-actions">
        <button type="button" className="btn-small" onClick={() => actions.getRotationRequest(request.id).then(setRequest).catch(() => {})}>
          {t("recovery.request.check_now")}
        </button>
        <button type="button" className="btn-small" onClick={() => setRequest(null)}>{t("recovery.request.dismiss")}</button>
      </div>
    </div>
  ) : null;

  const error = status !== "idle" && status !== "opening" ? <p className="vs-error" role="alert">{status}</p> : null;

  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("settings.recovery.page.lost")}</h2>
      <SettingsCard>
        <SettingsListRow
          title={t("settings.recovery.page.ask_title")}
          description={t("settings.recovery.page.ask_desc")}
          extra={form}
        >
          <button type="button" className="btn-small" disabled={asking} onClick={() => { setAsking(true); setStatus("idle"); }}>
            {t("settings.recovery.page.ask_button")}
          </button>
        </SettingsListRow>
        <SettingsListRow title={t("settings.recovery.page.have_code")} extra={progress || error ? <>{progress}{error}</> : undefined}>
          <input
            type="text"
            className="st-code"
            value={code}
            placeholder={t("settings.recovery.page.code")}
            aria-label={t("settings.recovery.page.have_code")}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void check(); }}
          />
          <button type="button" className="btn-small" disabled={checking || !code.trim()} onClick={() => void check()}>
            {t("settings.recovery.page.check")}
          </button>
        </SettingsListRow>
      </SettingsCard>
    </div>
  );
}
