import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { MemberHistoryEntry, PendingUser, RecoveryAdminRequest, SurveyResponseAdmin } from "../../types";
import { Avatar } from "../Avatar";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { PendingHistoryMark } from "./PendingHistoryMark";
import { useNames, type NameSource } from "./useNames";
import { formatPubkey } from "@wavvon/core";

export interface RecoveryQueueActions {
  list: () => Promise<RecoveryAdminRequest[]>;
  approve: (id: string) => Promise<void>;
  deny: (id: string) => Promise<void>;
}

interface Props {
  pending: PendingUser[];
  onApprove: (publicKey: string) => void;
  /** Rejects with a reason the person will read; resolves once they have left the queue. */
  onReject?: (publicKey: string, reason: string) => Promise<void>;
  /** `admission.rejectany`: a joiner who filed no application can be rejected too. */
  rejectAny: boolean;
  loadApplication?: (publicKey: string) => Promise<SurveyResponseAdmin | null>;
  loadHistory?: (pubkey: string) => Promise<MemberHistoryEntry[]>;
  hubName?: (pubkey: string) => string | undefined;
  names: NameSource;
  recovery?: RecoveryQueueActions;
  onLoaded?: (count: number) => void;
}

function Answers({ pubkey, load }: { pubkey: string; load: (pk: string) => Promise<SurveyResponseAdmin | null> }) {
  const { t } = useTranslation();
  const [response, setResponse] = useState<SurveyResponseAdmin | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    load(pubkey).then((r) => { if (!cancelled) setResponse(r); }, () => { if (!cancelled) setResponse(null); });
    return () => { cancelled = true; };
  }, [pubkey, load]);
  if (response === undefined) return <>{t("hub.admin.survey.loading")}</>;
  if (!response || response.answers.length === 0) return <>{t("hub.admin.join.requests.no_form")}</>;
  return (
    <>
      {response.answers
        .map((a) => `«${a.prompt}» ${a.checked !== undefined ? (a.checked ? "✓" : "✗") : a.choice_label ?? a.text_answer ?? "—"}`)
        .join(" · ")}
    </>
  );
}

function Decision({ onApprove, onReject, rejectDisabled }: { onApprove: () => void; onReject: () => void; rejectDisabled?: boolean }) {
  const { t } = useTranslation();
  return (
    <>
      <button type="button" className="btn-small danger" disabled={rejectDisabled} onClick={onReject}>{t("hub.admin.join.requests.reject")}</button>
      <button type="button" className="btn-primary btn-small" onClick={onApprove}>{t("hub.admin.join.requests.approve")}</button>
    </>
  );
}

function RejectForm({ onReject, onCancel }: { onReject: (reason: string) => Promise<void>; onCancel: () => void }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await onReject(reason.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }
  return (
    <div className="jn-reject">
      <input
        type="text"
        value={reason}
        autoFocus
        placeholder={t("hub.admin.members.pending.reject_reason")}
        aria-label={t("hub.admin.members.pending.reject_reason")}
        onChange={(e) => setReason(e.target.value)}
      />
      <button type="button" className="btn-small danger" disabled={busy} onClick={() => void submit()}>{t("hub.admin.join.requests.reject")}</button>
      <button type="button" className="btn-secondary btn-small" onClick={onCancel}>{t("hub.admin.join.requests.cancel")}</button>
      {error && <span className="error-text">{error}</span>}
    </div>
  );
}

/** H-Richieste: who waits for an answer, those who want in and those who want their seat back. */
export function RequestsPage({ pending, onApprove, onReject, rejectAny, loadApplication, loadHistory, hubName, names, recovery, onLoaded }: Props) {
  const { t } = useTranslation();
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [requests, setRequests] = useState<RecoveryAdminRequest[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    if (!recovery) return;
    try {
      setRequests(await recovery.list());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  useEffect(() => { void reload(); }, [recovery]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onLoaded?.(requests.length); }, [requests.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const nameOf = useNames(requests.map((r) => r.new_pubkey), names);

  async function decide(id: string, approve: boolean) {
    try {
      await (approve ? recovery!.approve(id) : recovery!.deny(id));
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const person = (pk: string, name: string): ReactNode => <span className="jn-av"><Avatar name={name} pubkey={pk} size={30} /></span>;

  return (
    <section>
      <h1>{t("settings.menu.hub.requests")}</h1>
      <p className="st-lead">{t("hub.admin.join.requests.lead")}</p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.join.requests.want_in", { count: pending.length })}</h2>
        <SettingsCard>
          {pending.length === 0 && <p className="vs-row-desc jn-reason">{t("hub.admin.onboarding.queue_empty")}</p>}
          {pending.map((p) => {
            const name = p.display_name || t("hub.admin.members.pending.no_name");
            const canReject = !!onReject && (p.has_application || rejectAny);
            return (
              <SettingsListRow
                key={p.public_key}
                lead={person(p.public_key, name)}
                title={name}
                description={
                  <>
                    {p.has_application && loadApplication ? <Answers pubkey={p.public_key} load={loadApplication} /> : t("hub.admin.join.requests.no_form")}
                    {!canReject && <span className="jn-line">{t("hub.admin.join.requests.reject_unsupported")}</span>}
                    {loadHistory && <PendingHistoryMark pubkey={p.public_key} load={loadHistory} hubName={hubName} />}
                    {p.ban_evasion_match && (
                      <span className="jn-line" title={p.ban_evasion_match}>
                        {t("hub.admin.members.pending.ban_evasion", { banned: formatPubkey(p.ban_evasion_match) })}
                      </span>
                    )}
                  </>
                }
                extra={rejecting === p.public_key && onReject && (
                  <RejectForm onReject={(reason) => onReject(p.public_key, reason)} onCancel={() => setRejecting(null)} />
                )}
              >
                <Decision rejectDisabled={!canReject} onReject={() => setRejecting(p.public_key)} onApprove={() => onApprove(p.public_key)} />
              </SettingsListRow>
            );
          })}
        </SettingsCard>
        <p className="st-lead jn-note">{t("hub.admin.join.requests.reject_note")}</p>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.join.requests.want_back", { count: requests.length })}</h2>
        <SettingsCard>
          {!recovery && <p className="vs-row-desc jn-reason">{t("hub.admin.join.requests.recovery_admin_only")}</p>}
          {error && <p className="vs-row-desc jn-reason error-text">{error}</p>}
          {recovery && requests.length === 0 && !error && <p className="vs-row-desc jn-reason">{t("recovery.queue.empty")}</p>}
          {requests.map((r) => {
            const name = nameOf(r.new_pubkey);
            return (
              <SettingsListRow
                key={r.id}
                lead={person(r.new_pubkey, name)}
                title={t("hub.admin.join.requests.new_account", { name })}
                description={
                  <>
                    {r.threshold
                      ? t("hub.admin.join.requests.confirmations", { count: r.attestation_count, total: r.threshold })
                      : t("hub.admin.join.requests.confirmations_open", { count: r.attestation_count })}
                    {r.reason && <span className="jn-line">{r.reason}</span>}
                  </>
                }
              >
                <Decision onReject={() => void decide(r.id, false)} onApprove={() => void decide(r.id, true)} />
              </SettingsListRow>
            );
          })}
        </SettingsCard>
      </div>
    </section>
  );
}
