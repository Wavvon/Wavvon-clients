import { useEffect, useState } from "react";
import { identityErrorText } from "../../utils/identityErrorText";
import i18n from "@wavvon/i18n";
import { useTranslation } from "react-i18next";
import { formatPubkey } from "@wavvon/core";
import { GUARDIAN_KIND_TITLE_KEY, type GuardianKind } from "../../identityTypes";
import { hubErrorText } from "../../utils/hubErrorText";
import { HubWait } from "./HubWait";

// "Recover an identity" (identity-control-ux.md §7) and the recovering
// device's status page (§6): the home hub, how to find the identity, the
// guardians of its policy, then the wait. The request lives on the hubs, so
// this page can close and come back.

/** One step of the flow, run with the busy flag and the error line. */
type Task = () => Promise<unknown>;

export interface RecoveryFactorState {
  factorId: string;
  kind: GuardianKind;
  proven: boolean;
  /** A passkey: how many home hubs can check it. */
  passkeyPages?: number;
}

export interface RecoveryAttemptView {
  identityId: string;
  runningHub: string;
  threshold: number;
  factors: RecoveryFactorState[];
  /** "open" | "cancelled" | "void" | "completed" | "expired" */
  state: string;
  /** When the identity moves here unless the master cancels; null until enough guardians are proven. */
  waitEndsAt: number | null;
  /** The master can no longer cancel it. */
  final?: boolean;
  /** It runs under guardians replaced since. */
  earlier?: boolean;
  /** The running hub does not answer: what was proven is not known. */
  unknown?: boolean;
  /** The running hub vouched: the recovery can complete. */
  vouched: boolean;
  /** The new controller key's fingerprint, to tell the request apart. */
  fingerprint: string;
}

export interface BackupHint {
  identityId: string;
  label: string;
  homeHubs: string[];
}

export interface RecoverActions {
  /** Reads a `.wavvon-backup`: the identity id, label and home hubs. Picks the file itself. */
  openBackup: (password: string) => Promise<BackupHint | null>;
  /** The identities whose policy holds this phrase, asked at `hubUrl`. */
  findByPhrase: (hubUrl: string, words: string) => Promise<string[]>;
  /** Whether `hubUrl` can find an identity by a passkey (capability `recovery.passkey.lookup`). */
  passkeyLookupAvailable: (hubUrl: string) => Promise<boolean>;
  /** Starts a passkey lookup at `hubUrl` and opens its page in a browser; returns the lookup id. */
  startPasskeyLookup: (hubUrl: string) => Promise<string>;
  /** What that lookup found: null until the page ran with a passkey that names someone. */
  readPasskeyLookup: (hubUrl: string, lookupId: string) => Promise<string[] | null>;
  /** Opens the request at the home hubs; `deviceLabel` is how the master's banner names this device. */
  start: (identityId: string, hubs: string[], deviceLabel: string, phrase?: string) => Promise<RecoveryAttemptView>;
  provePhrase: (words: string) => Promise<RecoveryAttemptView>;
  proveTotp: (factorId: string, code: string) => Promise<RecoveryAttemptView>;
  /** Opens the passkey page of one home hub (index into the pages). */
  openPasskeyPage: (factorId: string, index: number) => Promise<void>;
  refresh: () => Promise<RecoveryAttemptView>;
  /** Builds the recovery record once vouched and makes this device the master. */
  complete: () => Promise<void>;
  /** Starts over from another policy of the identity, newest first; null when there is none. */
  otherGuardians: () => Promise<RecoveryAttemptView | null>;
  /** Forgets the attempt on this device (the request expires on the hubs). */
  /** `mayBeOpen`: its request may still run, so the next start takes its place. */
  abandon: (mayBeOpen?: boolean) => Promise<void>;
}

interface Props {
  actions: RecoverActions;
  /** An attempt already running on this device. */
  attempt: RecoveryAttemptView | null;
  /** This device's description for the master's banner ("Chrome on Windows"). */
  defaultDeviceLabel: string;
  onBack: () => void;
  onDone: () => void;
}

type How = "phrase" | "passkey" | "backup" | "link";

const HOW_KEY = {
  phrase: "recover.how_phrase",
  passkey: "recover.how_passkey",
  backup: "recover.how_backup",
  link: "recover.how_link",
} as const satisfies Record<How, string>;
const FACTOR_HOW_KEY = {
  phrase: "recover.factor.how.phrase",
  totp: "recover.factor.how.totp",
  passkey: "recover.factor.how.passkey",
  friend: "recover.factor.how.friend",
  admin: "recover.factor.how.admin",
} as const satisfies Record<GuardianKind, string>;
const ATTEMPT_STATE_KEY = {
  cancelled: "recover.status.state.cancelled",
  void: "recover.status.state.void",
  completed: "recover.status.state.completed",
  expired: "recover.status.state.expired",
} as const;

const errText = identityErrorText;

/** The words as the phrase was made: people type capitals and extra spaces. */
const phraseOf = (words: string) => words.trim().toLowerCase().split(/\s+/).join(" ");

const ID_RE = /\b([0-9a-f]{64})\b/i;

export function RecoverIdentityFlow({ actions, attempt: initial, defaultDeviceLabel, onBack, onDone }: Props) {
  const { t } = useTranslation();
  const [attempt, setAttempt] = useState<RecoveryAttemptView | null>(initial);
  const [hubUrl, setHubUrl] = useState("");
  const [how, setHow] = useState<How | null>(null);
  const [words, setWords] = useState("");
  const [link, setLink] = useState("");
  const [password, setPassword] = useState("");
  const [backup, setBackup] = useState<BackupHint | null>(null);
  const [found, setFound] = useState<string[] | null>(null);
  const [label, setLabel] = useState(defaultDeviceLabel);
  const [codes, setCodes] = useState<Record<string, string>>({});
  // A passkey lookup: the one started at the hub, and whether that hub offers it.
  const [lookup, setLookup] = useState<{ hub: string; id: string } | null>(null);
  const [lookupEmpty, setLookupEmpty] = useState(false);
  const [passkeyOffered, setPasskeyOffered] = useState<boolean | "unreachable" | null>(null);
  const [passkeyRetry, setPasskeyRetry] = useState(0);
  const [noOther, setNoOther] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Runs one step with the busy flag and the error line; false when it failed. */
  function run(f: Task) {
    setBusy(true);
    setError(null);
    return f()
      .then(() => true, (e: unknown) => {
        setError(errText(e));
        return false;
      })
      .finally(() => setBusy(false));
  }


  // The status page follows the request while it is open.
  useEffect(() => {
    if (!attempt || attempt.state !== "open") return;
    const timer = setInterval(() => {
      actions.refresh().then(setAttempt, () => undefined);
    }, 30_000);
    return () => clearInterval(timer);
  }, [attempt?.state]); // eslint-disable-line react-hooks/exhaustive-deps

  const hubs = backup?.homeHubs.length ? backup.homeHubs : hubUrl.trim() ? [hubUrl.trim().replace(/\/+$/, "")] : [];
  const firstHub = hubs[0] ?? "";

  useEffect(() => {
    setPasskeyOffered(null);
    setLookup(null);
    setLookupEmpty(false);
    setPasskeyRetry(0);
  }, [firstHub]);

  // Asks the typed hub whether it can find an identity by a passkey; a
  // moment after the typing stops, so a half-typed address is not asked.
  // A hub that did not answer is not a hub without the feature: say so, and
  // ask again a little later.
  useEffect(() => {
    if (!firstHub) return;
    let stale = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      actions.passkeyLookupAvailable(firstHub).then((ok) => { if (!stale) setPasskeyOffered(ok); }, () => {
        if (stale) return;
        setPasskeyOffered("unreachable");
        retryTimer = setTimeout(() => setPasskeyRetry((n) => n + 1), 5000);
      });
    }, passkeyRetry ? 0 : 400);
    return () => { stale = true; clearTimeout(timer); clearTimeout(retryTimer); };
  }, [firstHub, passkeyRetry]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (how === "passkey" && (passkeyOffered === false || passkeyOffered === "unreachable")) setHow(null);
  }, [how, passkeyOffered]);

  const passkeyReason = !firstHub
    ? t("recover.passkey.needs_hub")
    : passkeyOffered === false
      ? t("recover.passkey.not_offered")
      : passkeyOffered === "unreachable"
        ? t("recover.passkey.unreachable")
      : passkeyOffered === null
        ? t("recover.passkey.checking")
        : null;

  async function begin(identityId: string) {
    await run(async () => setAttempt(await actions.start(identityId, hubs, label.trim(), how === "phrase" ? phraseOf(words) : undefined)));
  }

  if (attempt) {
    const proven = attempt.factors.filter((f) => f.proven).length;
    return (
      <div className="recover-flow">
        <h2>{t("recover.status.title")}</h2>
        <p className="muted">{t("recover.status.request", { id: formatPubkey(attempt.identityId), fingerprint: attempt.fingerprint })}</p>
        {attempt.state === "open" && (
          <>
            <p>{attempt.unknown ? t("recover.status.unknown", { hub: attempt.runningHub }) : t("recover.status.progress", { proven, k: attempt.threshold, n: attempt.factors.length })}</p>
            {attempt.waitEndsAt && proven >= attempt.threshold && (
              <p className="identity-warning-text">
                {t(attempt.final ? "recover.status.moves_on_final" : "recover.status.moves_on", { when: new Date(attempt.waitEndsAt * 1000).toLocaleString(i18n.language, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) })}
              </p>
            )}
            <ul className="recovery-guardian-list">
              {attempt.factors.map((f) => (
                <li key={f.factorId}>
                  <span>
                    <strong>{t(GUARDIAN_KIND_TITLE_KEY[f.kind])}</strong>{" "}
                    {f.proven ? <span className="muted">✓ {t("recover.factor.proven")}</span> : <span className="muted">{t(FACTOR_HOW_KEY[f.kind])}</span>}
                  </span>
                  {!f.proven && f.kind === "phrase" && (
                    <span className="recover-factor-input">
                      <textarea rows={2} value={words} aria-label={t("recover.factor.phrase_aria")} onChange={(e) => setWords(e.target.value)} />
                      <button type="button" className="btn-small" disabled={busy || !words.trim()} onClick={() => void run(async () => setAttempt(await actions.provePhrase(phraseOf(words))))}>
                        {t("recover.factor.prove")}
                      </button>
                    </span>
                  )}
                  {!f.proven && f.kind === "totp" && (
                    <span className="recover-factor-input">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={codes[f.factorId] ?? ""}
                        aria-label={t("identity.wizard.totp.code")}
                        placeholder={t("identity.wizard.totp.code")}
                        onChange={(e) => setCodes({ ...codes, [f.factorId]: e.target.value.replace(/\D/g, "") })}
                      />
                      <button
                        type="button"
                        className="btn-small"
                        disabled={busy || (codes[f.factorId] ?? "").length !== 6}
                        onClick={() => void run(async () => setAttempt(await actions.proveTotp(f.factorId, codes[f.factorId] ?? "")))}
                      >
                        {t("recover.factor.prove")}
                      </button>
                    </span>
                  )}
                  {!f.proven && f.kind === "passkey" && (
                    <span className="recover-factor-input">
                      {Array.from({ length: f.passkeyPages ?? 0 }, (_, i) => (
                        <button key={i} type="button" className="btn-small" disabled={busy} onClick={() => void run(() => actions.openPasskeyPage(f.factorId, i))}>
                          {t("recover.factor.passkey_open", { n: i + 1 })}
                        </button>
                      ))}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {attempt.unknown && (
              <div className="st-actions">
                <span className="muted">{t("recover.status.unknown_start_over")}</span>
                <button type="button" className="btn-small" disabled={busy} onClick={() => void run(async () => { await actions.abandon(true); setAttempt(null); })}>{t("recover.status.start_over")}</button>
              </div>
            )}
            {proven < attempt.threshold && !attempt.unknown && (
              <div className="st-actions">
                <span className="muted">{t(noOther ? "recover.status.no_other_guardians" : attempt.earlier ? "recover.status.using_previous" : proven > 0 ? "recover.status.other_guardians_again" : "recover.status.other_guardians_lead")}</span>
                <button
                  type="button"
                  className="btn-small"
                  disabled={busy || noOther}
                  onClick={() => void run(async () => {
                    const next = await actions.otherGuardians();
                    if (next) setAttempt(next);
                    else setNoOther(true);
                  })}
                >
                  {t(attempt.earlier ? "recover.status.try_others" : "recover.status.other_guardians")}
                </button>
              </div>
            )}
            <div className="st-actions">
              <button type="button" className="btn-small" disabled={busy} onClick={() => void run(async () => { setAttempt(await actions.refresh()); setNoOther(false); })}>{t("recover.status.refresh")}</button>
              <button type="button" className="btn-small btn-primary" disabled={busy || !attempt.vouched} onClick={() => void run(async () => { await actions.complete(); onDone(); })}>
                {t("recover.status.complete")}
              </button>
            </div>
            {!attempt.vouched && <p className="muted">{t("recover.status.can_close")}</p>}
          </>
        )}
        {attempt.state !== "open" && (
          <>
            <p className="error-text">{t(ATTEMPT_STATE_KEY[attempt.state as keyof typeof ATTEMPT_STATE_KEY] ?? "recover.status.state.void")}</p>
            <div className="st-actions">
              <button type="button" className="btn-small" onClick={() => void run(async () => { await actions.abandon(); setAttempt(null); setNoOther(false); })}>{t("recover.status.start_over")}</button>
            </div>
          </>
        )}
        {busy && <HubWait />}
        {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
      </div>
    );
  }

  return (
    <div className="recover-flow">
      <h2>{t("recover.title")}</h2>
      <p className="st-lead">{t("recover.lead")}</p>

      <label className="recover-field">
        {t("recover.hub")}
        <input type="url" value={backup ? backup.homeHubs.join(", ") : hubUrl} disabled={!!backup} placeholder="https://" onChange={(e) => setHubUrl(e.target.value)} />
      </label>

      <fieldset className="recover-how">
        <legend>{t("recover.how")}</legend>
        {(["phrase", "passkey", "backup", "link"] as How[]).map((h) => {
          const reason = h === "passkey" ? passkeyReason : null;
          return (
            <label key={h} className="recovery-choice" title={reason ?? undefined}>
              <input type="radio" name="recover-how" checked={how === h} disabled={!!reason} onChange={() => { setHow(h); setFound(null); }} /> {t(HOW_KEY[h])}
              {reason && <span className="muted"> ({reason})</span>}
            </label>
          );
        })}
      </fieldset>

      {how === "phrase" && (
        <>
          <textarea rows={3} value={words} aria-label={t("recover.factor.phrase_aria")} placeholder={t("recover.phrase_placeholder")} onChange={(e) => setWords(e.target.value)} />
          <div className="st-actions">
            <button type="button" className="btn-small" disabled={busy || !words.trim() || !hubs.length} onClick={() => void run(async () => setFound(await actions.findByPhrase(hubs[0], phraseOf(words))))}>
              {t("recover.find")}
            </button>
          </div>
        </>
      )}
      {how === "passkey" && (
        <>
          <p className="muted">{t(lookup ? "recover.passkey.after" : "recover.passkey.lead")}</p>
          <div className="st-actions">
            <button
              type="button"
              className={`btn-small${lookup ? "" : " btn-primary"}`}
              disabled={busy || !firstHub}
              onClick={() => void run(async () => {
                setFound(null);
                setLookupEmpty(false);
                setLookup({ hub: firstHub, id: await actions.startPasskeyLookup(firstHub) });
              })}
            >
              {t(lookup ? "recover.passkey.open_again" : "recover.passkey.open")}
            </button>
            {lookup && (
              <button
                type="button"
                className="btn-small btn-primary"
                disabled={busy}
                onClick={() => void run(async () => {
                  const ids = await actions.readPasskeyLookup(lookup.hub, lookup.id);
                  setLookupEmpty(ids === null);
                  if (ids) setFound(ids);
                })}
              >
                {t("recover.passkey.used")}
              </button>
            )}
          </div>
          {lookupEmpty && <p className="error-text">{t("recover.passkey.nothing_yet")}</p>}
        </>
      )}
      {how === "backup" && (
        <>
          <input type="password" value={password} placeholder={t("recover.backup_password")} aria-label={t("recover.backup_password")} onChange={(e) => setPassword(e.target.value)} />
          <div className="st-actions">
            <button
              type="button"
              className="btn-small"
              disabled={busy || !password}
              onClick={() => void run(async () => { const b = await actions.openBackup(password); if (b) { setBackup(b); setFound([b.identityId]); } })}
            >
              {t("recover.open_backup")}
            </button>
          </div>
          {backup && <p className="muted">{t("recover.backup_read", { label: backup.label || formatPubkey(backup.identityId) })}</p>}
        </>
      )}
      {how === "link" && (
        <>
          <input type="text" value={link} placeholder={t("recover.link_placeholder")} aria-label={t("recover.how_link")} onChange={(e) => { setLink(e.target.value); const m = ID_RE.exec(e.target.value); setFound(m ? [m[1].toLowerCase()] : null); }} />
          {link && !found && <p className="error-text">{t("recover.link_invalid")}</p>}
        </>
      )}

      {found && found.length === 0 && <p className="error-text">{t("recover.not_found")}</p>}
      {found && found.length > 0 && (
        <>
          <label className="recover-field">
            {t("recover.device_label")}
            <input type="text" value={label} maxLength={48} onChange={(e) => setLabel(e.target.value)} />
          </label>
          <ul className="recovery-hub-list">
            {found.map((id) => (
              <li key={id}>
                <code>{formatPubkey(id)}</code>
                <button type="button" className="btn-small btn-primary" disabled={busy || !hubs.length} onClick={() => void begin(id)}>{t("recover.start")}</button>
              </li>
            ))}
          </ul>
        </>
      )}

      {busy && <HubWait />}
      {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
      <div className="st-actions">
        <button type="button" className="btn-small" onClick={onBack}>{t("identity.wizard.back")}</button>
      </div>
    </div>
  );
}
