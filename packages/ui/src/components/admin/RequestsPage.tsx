import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { RECOVERY_QUEUE_CHANGED } from "../../utils/recoveryQueueChanged";
import type { MemberHistoryEntry, PendingUser, RecoveryAdminRequest, SurveyResponseAdmin } from "../../types";
import { Avatar } from "../Avatar";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { PendingHistoryMark } from "./PendingHistoryMark";
import { useNames, type NameSource } from "./useNames";
import { formatDateTime, formatPubkey } from "@wavvon/core";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

/** The recoveries this hub's admin is a guardian for (identity-recovery-guardians.md §2). */
export interface RecoveryQueueActions {
  list: () => Promise<RecoveryAdminRequest[]>;
  decide: (r: RecoveryAdminRequest, decision: "approve" | "decline") => Promise<void>;
  /** The code the recovering device shows for this request. */
  code: (r: RecoveryAdminRequest) => Promise<string | null>;
}

const RELOAD_MS = 15_000;

/** The recoveries nobody here has answered yet: what the badge counts. */
export const waitingRecoveries = (requests: RecoveryAdminRequest[]) => requests.filter((r) => !r.decision).length;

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
  /** Why this user cannot answer who wants in; the recoveries are a permission of their own. */
  admissionLocked?: string;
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
      setError(errorText(e));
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
      {error && <span className="error-text">{hubErrorText(error)}</span>}
    </div>
  );
}

/** H-Richieste: who waits for an answer, those who want in and those who want their seat back. */
export function RequestsPage({ pending, onApprove, onReject, rejectAny, loadApplication, loadHistory, hubName, names, recovery, admissionLocked, onLoaded }: Props) {
  const { t } = useTranslation();
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [requests, setRequests] = useState<RecoveryAdminRequest[]>([]);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    if (!recovery) return;
    try {
      const list = await recovery.list();
      setRequests(list);
      setError(null);
      for (const r of list) {
        if (asked.current.has(r.request_hash)) continue;
        asked.current.add(r.request_hash);
        recovery.code(r).then(
          (code) => { if (code) setCodes((m) => ({ ...m, [r.request_hash]: code })); },
          () => asked.current.delete(r.request_hash),
        );
      }
    } catch (e) {
      setError(errorText(e));
    }
  }
  useEffect(() => { void reload(); }, [recovery]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new request while the queue is open shows up without reopening it.
  useEffect(() => {
    const onChanged = () => void reload();
    window.addEventListener(RECOVERY_QUEUE_CHANGED, onChanged);
    // Nothing tells this page that another admin answered.
    const poll = setInterval(onChanged, RELOAD_MS);
    return () => {
      window.removeEventListener(RECOVERY_QUEUE_CHANGED, onChanged);
      clearInterval(poll);
    };
  }, [recovery]); // eslint-disable-line react-hooks/exhaustive-deps
  const waiting = waitingRecoveries(requests);
  useEffect(() => { onLoaded?.(waiting); }, [waiting]); // eslint-disable-line react-hooks/exhaustive-deps

  const nameOf = useNames(requests.map((r) => r.identity_id), names);

  async function decide(r: RecoveryAdminRequest, approve: boolean) {
    try {
      await recovery!.decide(r, approve ? "approve" : "decline");
      await reload();
    } catch (e) {
      setError(errorText(e));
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
          {admissionLocked && <p className="vs-row-desc jn-reason">{admissionLocked}</p>}
          {!admissionLocked && pending.length === 0 && <p className="md-empty">{t("hub.admin.onboarding.queue_empty")}</p>}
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
        <h2 className="vs-group-title">{t("hub.admin.join.requests.want_back", { count: waiting })}</h2>
        <SettingsCard>
          {!recovery && <p className="vs-row-desc jn-reason">{t("hub.admin.join.requests.recovery_admin_only")}</p>}
          {error && <p className="vs-row-desc jn-reason error-text">{hubErrorText(error)}</p>}
          {recovery && requests.length === 0 && !error && <p className="md-empty">{t("recovery.queue.empty")}</p>}
          {requests.map((r) => {
            const name = nameOf(r.identity_id);
            return (
              <SettingsListRow
                key={`${r.request_hash}:${r.factor_id}`}
                lead={person(r.identity_id, name)}
                title={t("hub.admin.join.requests.recovering", { name, device: r.device_label || t("identity.recovery_banner.unknown_device") })}
                description={
                  <>
                    {t("hub.admin.join.requests.recovery_opened", { date: formatDateTime(new Date(r.opened_at * 1000)) })}
                    {codes[r.request_hash] && <span className="jn-line">{t("recover.friend.request", { fingerprint: codes[r.request_hash] })}</span>}
                    <span className="jn-line">{t("hub.admin.join.requests.recovery_proven", { count: r.proven_factor_ids.length })}</span>
                    {r.decision && <span className="jn-line">{t(r.decision === "approve" ? "hub.admin.join.requests.recovery_decided_approve" : "hub.admin.join.requests.recovery_decided_decline")}</span>}
                  </>
                }
              >
                {!r.decision && <Decision onReject={() => void decide(r, false)} onApprove={() => void decide(r, true)} />}
              </SettingsListRow>
            );
          })}
        </SettingsCard>
      </div>
    </section>
  );
}
