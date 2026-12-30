import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { identityErrorText } from "../../utils/identityErrorText";
import { useTranslation } from "react-i18next";
import { formatPubkey } from "@wavvon/core";
import type { GuardianKind, RecoveryPolicyView } from "../../identityTypes";
import { GUARDIAN_KIND_KEY, GUARDIAN_KIND_TITLE_KEY, WAIT_DAY_CHOICES } from "../../identityTypes";
import { QrCode } from "./QrCode";
import { FriendGuardianEnrol, type FriendGuardianActions } from "./FriendGuardianEnrol";
import { HubCardContext } from "../HubCardPopover";
import { hubErrorText } from "../../utils/hubErrorText";
import { HubWait } from "./HubWait";
import { askConfirm } from "../ConfirmDialog";
import { PLACE_KEY, onPhone, placeText, thisDevicePlace, type GuardianPlace } from "./guardianPlace";

// The recovery setup of identity-control-ux.md §3, master only: home hubs,
// then one screen with one guardian and the wait (simple recovery), or, for the
// stronger one, guardians, how many must agree, the wait, and a review. Only
// the wait of a simple recovery is preselected.

/** One step of the flow, run with the busy flag and the error line. */
type Task = () => Promise<unknown>;

export interface HubOption {
  url: string;
  name: string;
}

/** A guardian in the policy being written. Secrets stay with the app, keyed by `factorId`. */
export interface DraftGuardian {
  factorId: string;
  kind: GuardianKind;
  /** The user's own words for it. */
  label?: string;
  /** "Where will you keep it?" */
  place?: string;
  addedAt?: number;
  passkeyHubs?: string[];
  friendId?: string;
  adminHubUrl?: string;
}

export interface PolicyReview {
  /** A rule the hubs enforce is broken: shown in red, signing is off. */
  refusal: string | null;
  /** Guardians kept in the same place. */
  samePlace: { factorIds: string[]; place: string }[];
  /** The home hub that could complete a recovery by itself. */
  hubAlone: string | null;
  /** Proving every guardian ends the master's cancel. */
  /** Null when it could not be worked out. */
  locks: boolean | null;
}

/** A home hub that offers the hub-admin guardian, and its admins' own words
 *  on how they decide (null when they wrote none, or on an older hub). */
export interface AdminGuardianHub {
  url: string;
  text: string | null;
}

export interface RecoverySetupActions {
  /** Signs the home hub list and writes it to every hub in it. */
  saveHomeHubs: (urls: string[]) => Promise<void>;
  /** The home hubs, of `urls`, that offer the hub-admin guardian. */
  /** The hubs that offer it. Rejects when none does but one did not answer. */
  adminHubs: (urls: string[]) => Promise<AdminGuardianHub[]>;
  /** A fresh recovery phrase, kept by the app until signing. */
  newPhrase: () => Promise<{ factorId: string; words: string[] }>;
  enrolTotp: () => Promise<{ factorId: string; otpauthUri: string; secret: string }>;
  confirmTotp: (factorId: string, code: string) => Promise<void>;
  /** Takes back from the hubs the authenticators enrolled here and not among `kept`. */
  dropTotps: (kept: string[]) => void;
  /** A new passkey guardian; the app remembers which registrations already existed. */
  startPasskey: () => Promise<string>;
  /** Opens that hub's passkey page (a new tab on web, the system browser on desktop). */
  registerPasskey: (factorId: string, hubUrl: string) => Promise<void>;
  /** The home hubs where this passkey is registered now. */
  passkeyHubs: (factorId: string) => Promise<string[]>;
  /** A passkey guardian of the published policy, to be registered on home
   *  hubs added since: its credentials are kept and the new ones join them. */
  extendPasskey: (factorId: string) => Promise<void>;
  /** The admin of that home hub as a guardian. */
  adminGuardian: (hubUrl: string) => Promise<string>;
  /** Why a friend can't be picked yet, or null when it can. */
  friendUnavailable: string | null;
  /** Inviting friends and adding the ones who accepted; required when `friendUnavailable` is null. */
  friends?: FriendGuardianActions;
  review: (guardians: DraftGuardian[], threshold: number, waitDays: number) => Promise<PolicyReview>;
  /** Signs the policy and writes it, with the private friend table, to every home hub. */
  sign: (guardians: DraftGuardian[], threshold: number, waitDays: number) => Promise<void>;
}

type Step = "hubs" | "simple" | "guardians" | "threshold" | "wait" | "review";

/** How far the enrolment of one guardian has got. */
interface EnrolProgress {
  phrase?: { factorId: string; words: string[] };
  checking?: boolean;
  totp?: { factorId: string; otpauthUri: string; secret: string };
  totpDone?: boolean;
  passkey?: string;
  registered?: string[];
  /** Proven, and waiting for the place it is kept in. */
  ready?: Omit<DraftGuardian, "place" | "label">;
}

/** Where an unsigned setup stands, to go on from it. */
export interface SetupState {
  step: Step;
  /** Several guardians and how many agree, rather than the one of a simple recovery. */
  strong: boolean;
  hubs: string[];
  guardians: DraftGuardian[];
  threshold: number | null;
  waitDays: number | null;
  /** The guardian being added. */
  enrolling: GuardianKind | null;
  /** The signed passkey being registered on more hubs. */
  extending: DraftGuardian | null;
  progress: EnrolProgress;
}

const STEP_KEY = {
  hubs: "identity.wizard.step.hubs",
  simple: "identity.wizard.step.simple",
  guardians: "identity.wizard.step.guardians",
  threshold: "identity.wizard.step.threshold",
  wait: "identity.wizard.step.wait",
  review: "identity.wizard.step.review",
} as const satisfies Record<Step, string>;
const KINDS: GuardianKind[] = ["phrase", "totp", "passkey", "friend", "admin"];
const SIMPLE_KINDS: GuardianKind[] = ["passkey", "phrase", "totp", "friend", "admin"];
const SIMPLE_WAIT_DAYS = 3;
const CARD_KEY = {
  phrase: { title: GUARDIAN_KIND_TITLE_KEY.phrase, body: "identity.wizard.card.phrase.body" },
  totp: { title: GUARDIAN_KIND_TITLE_KEY.totp, body: "identity.wizard.card.totp.body" },
  passkey: { title: GUARDIAN_KIND_TITLE_KEY.passkey, body: "identity.wizard.card.passkey.body" },
  friend: { title: GUARDIAN_KIND_TITLE_KEY.friend, body: "identity.wizard.card.friend.body" },
  admin: { title: GUARDIAN_KIND_TITLE_KEY.admin, body: "identity.wizard.card.admin.body" },
} as const satisfies Record<GuardianKind, { title: string; body: string }>;

interface Props {
  identityId: string;
  /** This device's name, offered as a place to keep a guardian. */
  deviceLabel: string;
  /** Hubs the identity has joined, offered as home hubs. */
  joined: HubOption[];
  /** The current home hubs. */
  homeHubs: string[];
  /** The published policy, when editing it. */
  policy: RecoveryPolicyView | null;
  /** Where to start: "hubs" for "Choose a home hub", "simple" for one guardian, "guardians" for several. */
  start: Step;
  /** Opens the enrolment of one kind straight away (Regenerate phrase, Replace). */
  openKind?: GuardianKind;
  /** A guardian to drop from the draft first (Replace, Remove). */
  drop?: string;
  /** A passkey guardian to register on the new home hubs straight away. */
  extend?: string;
  actions: RecoverySetupActions;
  /** A setup left unsigned, to go on with. */
  resume?: SetupState;
  /** What is chosen and not signed yet; null while nothing is. */
  onState?: (state: SetupState | null) => void;
  onClose: () => void;
}

const clean = (url: string) => url.trim().replace(/\/+$/, "");

function hostOf(url: string): string {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`).host.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

/** The joined or home hub a typed address names, matched by host so that
 *  "hub.example.com" finds "https://hub.example.com". */
function sameHub(typed: string, url: string): boolean {
  return hostOf(typed) === hostOf(clean(url));
}

const errText = identityErrorText;

/** The guardians that still stand on these home hubs: a passkey keeps the
 *  hubs it is registered on among them (and goes when none is left), an admin
 *  guardian goes with its hub. The signed policy drops the same. */
function onHubs(list: DraftGuardian[], hubs: string[]): DraftGuardian[] {
  return list.flatMap((g) => {
    if (g.kind === "admin" && g.adminHubUrl) return hubs.includes(clean(g.adminHubUrl)) ? [g] : [];
    if (g.kind !== "passkey" || !g.passkeyHubs) return [g];
    const on = g.passkeyHubs.filter((h) => hubs.includes(clean(h)));
    if (on.length === g.passkeyHubs.length) return [g];
    return on.length ? [{ ...g, passkeyHubs: on }] : [];
  });
}

export function RecoverySetupWizard({ identityId, deviceLabel, joined, homeHubs, policy, start, openKind, drop, extend, actions, resume, onState, onClose }: Props) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>(resume?.step ?? start);
  const [hubs, setHubs] = useState<string[]>(resume?.hubs ?? homeHubs.map(clean));
  const [savedHubs, setSavedHubs] = useState<string[]>(homeHubs.map(clean));
  const [address, setAddress] = useState("");
  // A hub typed by address that is being joined through the app's own join
  // flow (invite included); it is ticked once it shows up among the joined.
  const [joining, setJoining] = useState<string | null>(null);
  const hubCard = useContext(HubCardContext);
  const [guardians, setGuardians] = useState<DraftGuardian[]>(() =>
    onHubs(resume?.guardians ??
      (policy?.guardians ?? [])
        .filter((g) => g.factorId !== drop)
        .map((g) => ({ factorId: g.factorId, kind: g.kind, label: g.label, place: g.place, addedAt: g.addedAt, passkeyHubs: g.passkeyHubs, friendId: g.friendId, adminHubUrl: g.adminHubUrl })),
      homeHubs.map(clean),
    ),
  );
  // Home hubs saved from this wizard take their passkey credentials and admin
  // guardian with them, here as in the policy that gets signed.
  useEffect(() => {
    setGuardians((list) => {
      const next = onHubs(list, savedHubs);
      return next.length === list.length && next.every((g, i) => g === list[i]) ? list : next;
    });
  }, [savedHubs]);
  const [strong, setStrong] = useState(resume?.strong ?? (start === "guardians" || guardians.length > 1));
  const [threshold, setThreshold] = useState<number | null>(resume ? resume.threshold : policy?.threshold ?? null);
  const [waitDays, setWaitDays] = useState<number | null>(resume ? resume.waitDays : policy?.waitDays ?? null);
  const k = strong ? threshold : 1;
  const days = waitDays ?? (strong ? null : SIMPLE_WAIT_DAYS);
  const [enrolling, setEnrolling] = useState<GuardianKind | null>(resume ? resume.enrolling : openKind ?? null);
  const [progress, setProgress] = useState<EnrolProgress>(resume?.progress ?? {});
  const [attempt, setAttempt] = useState(0);
  const advance = (next: EnrolProgress) => setProgress((p) => ({ ...p, ...next }));
  function enrol(kind: GuardianKind | null, extend: DraftGuardian | null = null) {
    setProgress({});
    setAttempt((n) => n + 1);
    setEnrolling(kind);
    setExtending(extend);
  }
  // A passkey guardian being registered on home hubs added since it was made.
  const [extending, setExtending] = useState<DraftGuardian | null>(() => (resume ? resume.extending : guardians.find((g) => g.factorId === extend) ?? null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<PolicyReview | null>(null);
  const [adminOffered, setAdminOffered] = useState<AdminGuardianHub[] | null>(null);
  const [adminUnknown, setAdminUnknown] = useState<string | null>(null);

  useEffect(() => {
    if ((step !== "guardians" && step !== "simple") || !savedHubs.length) return;
    let stale = false;
    actions.adminHubs(savedHubs).then(
      (h) => { if (!stale) { setAdminOffered(h); setAdminUnknown(null); } },
      (e) => { if (!stale) { setAdminOffered([]); setAdminUnknown(errText(e)); } },
    );
    return () => { stale = true; };
  }, [step, savedHubs]); // eslint-disable-line react-hooks/exhaustive-deps

  const reviewing = k !== null && days !== null && guardians.length > 0 && (step === "review" || (step === "simple" && !enrolling && !extending));
  useEffect(() => {
    setReview(null);
    if (!reviewing || k === null || days === null) return;
    let stale = false;
    actions.review(guardians, k, days).then((r) => { if (!stale) setReview(r); }, (e) => { if (!stale) setReview({ refusal: errText(e), samePlace: [], hubAlone: null, locks: null }); });
    return () => { stale = true; };
  }, [reviewing, savedHubs, guardians, k, days]); // eslint-disable-line react-hooks/exhaustive-deps

  // A cancelled, removed or replaced authenticator leaves its secret on the hubs.
  const idle = !enrolling && !extending;
  useEffect(() => {
    if (idle) actions.dropTotps(guardians.map((g) => g.factorId));
  }, [idle, guardians]); // eslint-disable-line react-hooks/exhaustive-deps

  // K stays within 1..guardians as guardians come and go.
  useEffect(() => {
    if (threshold !== null && threshold > guardians.length) setThreshold(null);
  }, [guardians.length, threshold]);

  // Against the policy as it was at the start: signing changes the published one.
  const [signed] = useState(() => ({
    guardians: (policy?.guardians ?? []).map((g) => g.factorId).join(),
    threshold: policy?.threshold ?? null,
    waitDays: policy?.waitDays ?? null,
  }));
  const [extended, setExtended] = useState(false);
  const started = (!!enrolling || !!extending) && Object.keys(progress).length > 0;
  const unsigned = !!resume || extended || started || guardians.map((g) => g.factorId).join() !== signed.guardians || (!!policy && (k !== signed.threshold || days !== signed.waitDays));
  const report = useRef(onState);
  report.current = onState;
  useEffect(() => {
    report.current?.(unsigned ? { step, strong, hubs, guardians, threshold, waitDays, enrolling: started ? enrolling : null, extending: started ? extending : null, progress: started ? progress : {} } : null);
  }, [unsigned, step, strong, hubs, guardians, threshold, waitDays, started, enrolling, extending, progress]);

  const chooser: Step = strong ? "guardians" : "simple";
  function goStrong(on: boolean) {
    setStrong(on);
    setStep(on ? "guardians" : "simple");
  }

  async function cancel() {
    if (unsigned && !(await askConfirm({ title: t("identity.wizard.discard.title"), body: t("identity.wizard.discard.body"), confirmLabel: t("identity.wizard.discard.confirm"), danger: true }))) return;
    actions.dropTotps([]);
    onClose();
  }

  async function saveHubs() {
    setBusy(true);
    setError(null);
    try {
      await actions.saveHomeHubs(hubs);
      setSavedHubs(hubs);
      setStep(chooser);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function sign() {
    if (k === null || days === null) return;
    setBusy(true);
    setError(null);
    try {
      await actions.sign(guardians, k, days);
      onClose();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  function added(g: DraftGuardian) {
    setGuardians((list) => [...list.filter((x) => x.factorId !== g.factorId), { ...g, addedAt: g.addedAt ?? Math.floor(Date.now() / 1000) }]);
    enrol(null);
  }

  useEffect(() => {
    const hub = joining ? joined.find((j) => sameHub(joining, j.url)) : undefined;
    if (hub) {
      const u = clean(hub.url);
      setHubs((list) => (list.includes(u) ? list : [...list, u]));
      setJoining(null);
    }
  }, [joined, joining]);

  function addAddress() {
    const typed = clean(address);
    setAddress("");
    if (!typed || hubs.some((h) => sameHub(typed, h))) return;
    const known = joined.find((j) => sameHub(typed, j.url))?.url ?? homeHubs.find((h) => sameHub(typed, h));
    if (known) {
      setHubs([...hubs, clean(known)]);
      return;
    }
    const u = typed;
    if (!hubCard) {
      setError(t("identity.wizard.hubs.must_join"));
      return;
    }
    setError(null);
    setJoining(u);
    hubCard.join(u);
  }

  const guardianName = (g: DraftGuardian) => g.label || t(GUARDIAN_KIND_KEY[g.kind]);
  const hubsDirty = hubs.length !== savedHubs.length || hubs.some((h) => !savedHubs.includes(h));
  const steps: Step[] = strong ? ["hubs", "guardians", "threshold", "wait", "review"] : ["hubs", "simple"];
  const stepsLeft = steps.length - 1 - steps.indexOf(step);

  const guardianList = guardians.length > 0 && (
      <ul className="recovery-guardian-list">
        {guardians.map((g) => (
          <li key={g.factorId}>
            <span>
              <strong>{g.label || t(GUARDIAN_KIND_TITLE_KEY[g.kind])}</strong>
              {g.label && <span className="muted"> · {t(GUARDIAN_KIND_KEY[g.kind])}</span>}
              {g.place && <span className="muted"> · {t("identity.guardian.kept", { place: placeText(t, g.place) })}</span>}
            {g.adminHubUrl && <span className="muted"> · {hostOf(g.adminHubUrl)}</span>}
              {g.kind === "passkey" && g.passkeyHubs && (
                <span className="muted"> · {t("identity.guardian.passkey_hubs", { count: g.passkeyHubs.length, total: savedHubs.length })}</span>
              )}
            </span>
            <span className="st-actions">
              {g.kind === "passkey" && g.passkeyHubs && savedHubs.some((h) => !g.passkeyHubs!.includes(h)) && (
                <button type="button" className="btn-small" disabled={!!enrolling || !!extending} onClick={() => enrol(null, g)}>
                  {t("identity.wizard.passkey.extend")}
                </button>
              )}
              <button type="button" className="btn-small" onClick={() => { setGuardians(guardians.filter((x) => x.factorId !== g.factorId)); enrol(g.kind); }}>
                {t("identity.guardian.replace")}
              </button>
              <button type="button" className="btn-small" onClick={() => setGuardians(guardians.filter((x) => x.factorId !== g.factorId))}>
                {t("identity.guardian.remove")}
              </button>
            </span>
          </li>
        ))}
      </ul>
    );

  const enrolPanel = extending ? (
      <EnrolGuardian
        key={attempt}
        deviceLabel={deviceLabel}
        kind="passkey"
        identityId={identityId}
        homeHubs={savedHubs}
        adminOffered={[]}
        actions={actions}
        extend={extending}
        progress={progress}
        onProgress={advance}
        onAdded={(g) => { added(g); setExtended(true); }}
        onCancel={() => enrol(null)}
      />
    ) : enrolling ? (
      <EnrolGuardian
        key={attempt}
        deviceLabel={deviceLabel}
        kind={enrolling}
        identityId={identityId}
        homeHubs={savedHubs}
        adminOffered={adminOffered ?? []}
        friendsInPolicy={guardians.flatMap((g) => (g.kind === "friend" && g.friendId ? [g.friendId] : []))}
        actions={actions}
        noPlace={!strong}
        progress={progress}
        onProgress={advance}
        onAdded={added}
        onCancel={() => enrol(null)}
      />
    ) : (
      <div className="recovery-kind-cards">
        {(strong ? KINDS : SIMPLE_KINDS).map((kind) => {
          const reason =
            kind === "admin" && adminOffered !== null && adminOffered.length === 0 ? (adminUnknown ?? t("identity.wizard.admin.none"))
            : kind === "friend" ? actions.friendUnavailable
            : kind === "phrase" && guardians.some((g) => g.kind === "phrase") ? t("identity.wizard.phrase.one")
            : null;
          return (
            <button key={kind} type="button" className="recovery-kind-card" disabled={!!reason} onClick={() => enrol(kind)}>
              <strong>{t(CARD_KEY[kind].title)}</strong>
            {!strong && kind === "passkey" && <span className="recovery-kind-tag">{t("identity.wizard.simple.recommended")}</span>}
              <span className="muted">{reason ?? t(!strong && kind === "passkey" ? "identity.wizard.simple.passkey" : CARD_KEY[kind].body)}</span>
            </button>
          );
        })}
      </div>
    );

  const warnings = (
    <>
      {review?.hubAlone && <p className="identity-warning-text">{t("identity.wizard.warn.hub_alone", { hub: review.hubAlone, days: days ?? 1 })}</p>}
      {guardians.length === 1 && <p className="identity-warning-text">{t("identity.wizard.warn.single")}</p>}
      {review?.locks === false && <p className="identity-warning-text">{t("identity.wizard.warn.never_locks")}</p>}
      {review?.locks && k === guardians.length && <p className="identity-warning-text">{t("identity.wizard.threshold.all")}</p>}
      {review?.samePlace.map((w) => (
        <p key={w.place} className="identity-warning-text">
          {t("identity.wizard.review.same_place", {
            list: w.factorIds.map((id) => { const g = guardians.find((x) => x.factorId === id); return g ? guardianName(g) : id; }).join(", "),
            // The SDK compares places in lower case, and answers so.
            place: placeText(t, guardians.find((g) => g.factorId === w.factorIds[0])?.place ?? w.place),
          })}
        </p>
      ))}
      {review?.refusal && <p className="error-text" role="alert">{t("identity.wizard.review.refused", { reason: review.refusal })}</p>}
      {(busy || (reviewing && !review)) && <HubWait />}
      {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
    </>
  );
  const signButton = (
    <button type="button" className="btn-small btn-primary" disabled={busy || !reviewing || !review || !!review.refusal} onClick={() => void sign()}>
      {t("identity.wizard.review.sign")}
    </button>
  );
  const waitChoices = (
    <div className="recovery-choice-row" role="radiogroup" aria-label={t("identity.wizard.wait.title")}>
      {WAIT_DAY_CHOICES.map((d) => (
        <label key={d} className="recovery-choice">
          <input type="radio" name="recovery-wait" checked={days === d} onChange={() => setWaitDays(d)} /> {t("identity.wizard.wait.days", { count: d })}
        </label>
      ))}
    </div>
  );

  return (
    <div className="recovery-wizard" role="dialog" aria-label={t("identity.wizard.title")}>
      <ol className="recovery-wizard-steps">
        {steps.map((s, i) => (
          <li key={s} className={s === step ? "current" : undefined}>{i + 1}. {t(STEP_KEY[s])}</li>
        ))}
      </ol>

      {unsigned && (
        <p className="identity-warning-text" role="status">{t("identity.wizard.not_saved", { count: stepsLeft })}</p>
      )}

      {step === "hubs" && (
        <section>
          <h2>{t("identity.wizard.hubs.title")}</h2>
          <p className="st-lead">{t("identity.wizard.hubs.lead")}</p>
          {joined.length === 0 && <p className="muted">{t("identity.wizard.hubs.none_joined")}</p>}
          <ul className="recovery-hub-list">
            {[...joined.map((j) => clean(j.url)), ...hubs.filter((h) => !joined.some((j) => clean(j.url) === h))].map((url) => (
              <li key={url}>
                <label>
                  <input
                    type="checkbox"
                    checked={hubs.includes(url)}
                    onChange={(e) => setHubs(e.target.checked ? [...hubs, url] : hubs.filter((h) => h !== url))}
                  />
                  {" "}{joined.find((j) => clean(j.url) === url)?.name ?? hostOf(url)} <span className="muted">{hostOf(url)}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="st-field-row">
            <input
              type="text"
              value={address}
              placeholder={t("identity.wizard.hubs.address")}
              aria-label={t("identity.wizard.hubs.address")}
              onChange={(e) => setAddress(e.target.value)}
            />
            <button
              type="button"
              className="btn-small"
              disabled={!address.trim()}
              onClick={addAddress}
            >
              {t("identity.wizard.hubs.add")}
            </button>
          </div>
          {joining ? (
            <p className="muted" role="status">
              {t("identity.wizard.hubs.joining", { hub: hostOf(joining) })}{" "}
              <button type="button" className="btn-link" onClick={() => setJoining(null)}>{t("identity.wizard.hubs.stop_waiting")}</button>
            </p>
          ) : (
            <p className="muted">{t("identity.wizard.hubs.must_join")}</p>
          )}
          {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
          <div className="st-actions">
            <button type="button" className="btn-small" onClick={() => void cancel()}>{t("modal.cancel")}</button>
            {!hubsDirty && savedHubs.length > 0 ? (
              <button type="button" className="btn-small btn-primary" onClick={() => setStep(chooser)}>{t("identity.wizard.next")}</button>
            ) : (
              <button type="button" className="btn-small btn-primary" disabled={busy || hubs.length === 0} onClick={() => void saveHubs()}>
                {t("identity.wizard.hubs.save")}
              </button>
            )}
          </div>
        </section>
      )}

      {step === "simple" && (
        <section>
          <h2>{t("identity.wizard.simple.title")}</h2>
          <p className="st-lead">{t("identity.wizard.simple.lead")}</p>
          {guardianList}
          {(enrolling || extending || guardians.length === 0) && enrolPanel}
          {!enrolling && !extending && (
            <>
              <h3>{t("identity.wizard.wait.title")}</h3>
              <p className="muted">{t("identity.wizard.simple.wait")}</p>
              {waitChoices}
              {warnings}
              <div className="st-actions">
                <button type="button" className="btn-small" onClick={() => void cancel()}>{t("modal.cancel")}</button>
                <button type="button" className="btn-small" onClick={() => setStep("hubs")}>{t("identity.wizard.back")}</button>
                {signButton}
              </div>
              <div className="recovery-stronger">
                <span className="muted">{t("identity.wizard.simple.stronger_body")}</span>
                <button type="button" className="btn-small" disabled={busy} onClick={() => goStrong(true)}>{t("identity.wizard.simple.stronger")}</button>
              </div>
            </>
          )}
        </section>
      )}

      {step === "guardians" && (
        <section>
          <h2>{t("identity.wizard.guardians.title")}</h2>
          <p className="st-lead">{t("identity.wizard.guardians.lead")}</p>
          {guardianList}
          {enrolPanel}

          {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
          {/* Adding one has its own Back or Cancel. */}
          {!enrolling && !extending && (
            <>
              <div className="st-actions">
                <button type="button" className="btn-small" onClick={() => void cancel()}>{t("modal.cancel")}</button>
                {start !== "guardians" && <button type="button" className="btn-small" onClick={() => setStep("hubs")}>{t("identity.wizard.back")}</button>}
                <button type="button" className="btn-small" disabled={guardians.length > 1} title={guardians.length > 1 ? t("identity.wizard.simple.one_only") : undefined} onClick={() => goStrong(false)}>
                  {t("identity.wizard.simple.title")}
                </button>
                <button type="button" className="btn-small btn-primary" disabled={guardians.length < 2 || !!enrolling} onClick={() => setStep("threshold")}>
                  {t("identity.wizard.next")}
                </button>
              </div>
              {guardians.length < 2 && <p className="muted">{t("identity.wizard.guardians.min")}</p>}
            </>
          )}
        </section>
      )}

      {step === "threshold" && (
        <section>
          <h2>{t("identity.wizard.threshold.title")}</h2>
          <p className="st-lead">{t("identity.wizard.threshold.lead", { count: guardians.length })}</p>
          <div className="recovery-choice-row" role="radiogroup" aria-label={t("identity.wizard.threshold.title")}>
            {Array.from({ length: guardians.length }, (_, i) => i + 1).map((k) => (
              <label key={k} className="recovery-choice">
                <input type="radio" name="recovery-k" checked={threshold === k} onChange={() => setThreshold(k)} /> {k}
              </label>
            ))}
          </div>
          <div className="st-actions">
            <button type="button" className="btn-small" onClick={() => setStep("guardians")}>{t("identity.wizard.back")}</button>
            <button type="button" className="btn-small btn-primary" disabled={threshold === null} onClick={() => setStep("wait")}>{t("identity.wizard.next")}</button>
          </div>
        </section>
      )}

      {step === "wait" && (
        <section>
          <h2>{t("identity.wizard.wait.title")}</h2>
          <p className="st-lead">{t("identity.wizard.wait.lead")}</p>
          {waitChoices}
          <div className="st-actions">
            <button type="button" className="btn-small" onClick={() => setStep("threshold")}>{t("identity.wizard.back")}</button>
            <button type="button" className="btn-small btn-primary" disabled={waitDays === null} onClick={() => setStep("review")}>{t("identity.wizard.next")}</button>
          </div>
        </section>
      )}

      {step === "review" && threshold !== null && waitDays !== null && (
        <section>
          <h2>{t("identity.wizard.review.title")}</h2>
          <p>{t("identity.wizard.review.summary", { k: threshold, n: guardians.length, days: waitDays, hubs: savedHubs.map(hostOf).join(", ") })}</p>
          <ul className="recovery-guardian-list">
            {guardians.map((g) => (
              <li key={g.factorId}>
                <span>
                  <strong>{g.label || t(GUARDIAN_KIND_TITLE_KEY[g.kind])}</strong>
                  {g.place && <span className="muted"> · {t("identity.guardian.kept", { place: placeText(t, g.place) })}</span>}
                  {g.adminHubUrl && <span className="muted"> · {hostOf(g.adminHubUrl)}</span>}
                </span>
              </li>
            ))}
          </ul>
          {warnings}
          <div className="st-actions">
            <button type="button" className="btn-small" onClick={() => setStep("wait")}>{t("identity.wizard.back")}</button>
            {signButton}
          </div>
        </section>
      )}
    </div>
  );
}

// ---- one guardian's enrolment ----

const PLACES = Object.keys(PLACE_KEY) as GuardianPlace[];

function WhereKept({ deviceLabel, onDone, onCancel }: { deviceLabel: string; onDone: (place: string, label: string) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<GuardianPlace | "this_device" | null>(null);
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const needsName = choice === "password_manager" || choice === "elsewhere";
  const place = !choice ? "" : needsName ? name.trim() : choice === "this_device" ? thisDevicePlace(deviceLabel) : choice;
  return (
    <div className="recovery-where">
      <h3>{t("identity.wizard.place.title")}</h3>
      <p className="muted">{t("identity.wizard.place.lead")}</p>
      <div className="recovery-choice-row" role="radiogroup" aria-label={t("identity.wizard.place.title")}>
        <label className="recovery-choice">
          <input type="radio" name="recovery-place" checked={choice === "this_device"} onChange={() => setChoice("this_device")} />{" "}
          {deviceLabel ? t("identity.wizard.place.this_device_named", { name: deviceLabel }) : t("identity.page.this_device")}
        </label>
        {PLACES.filter((p) => p !== "this_phone" || !onPhone()).map((p) => (
          <label key={p} className="recovery-choice">
            <input type="radio" name="recovery-place" checked={choice === p} onChange={() => setChoice(p)} /> {t(PLACE_KEY[p])}
          </label>
        ))}
      </div>
      {needsName && (
        <input
          type="text"
          value={name}
          placeholder={t(choice === "password_manager" ? "identity.wizard.place.manager_name" : "identity.wizard.place.where")}
          aria-label={t(choice === "password_manager" ? "identity.wizard.place.manager_name" : "identity.wizard.place.where")}
          onChange={(e) => setName(e.target.value)}
        />
      )}
      <input
        type="text"
        value={label}
        maxLength={48}
        placeholder={t("identity.wizard.place.label")}
        aria-label={t("identity.wizard.place.label")}
        onChange={(e) => setLabel(e.target.value)}
      />
      <div className="st-actions">
        <button type="button" className="btn-small" onClick={onCancel}>{t("modal.cancel")}</button>
        <button type="button" className="btn-small btn-primary" disabled={!place} onClick={() => onDone(place, label.trim())}>{t("identity.wizard.place.save")}</button>
      </div>
    </div>
  );
}

function pickThree(n: number): number[] {
  const out = new Set<number>();
  const rnd = new Uint32Array(8);
  while (out.size < 3) {
    crypto.getRandomValues(rnd);
    for (const r of rnd) {
      if (out.size < 3) out.add(r % n);
    }
  }
  return [...out].sort((a, b) => a - b);
}

interface EnrolProps {
  kind: GuardianKind;
  identityId: string;
  deviceLabel: string;
  homeHubs: string[];
  adminOffered: AdminGuardianHub[];
  /** Friends already in the policy: the picker leaves them out. */
  friendsInPolicy?: string[];
  actions: RecoverySetupActions;
  onAdded: (g: DraftGuardian) => void;
  onCancel: () => void;
  progress: EnrolProgress;
  onProgress: (next: EnrolProgress) => void;
  /** The only guardian: where it is kept warns of nothing, so it is not asked. */
  noPlace?: boolean;
  /** A passkey guardian already in the policy, registered on the home hubs it does not cover yet. */
  extend?: DraftGuardian;
}

function EnrolGuardian(props: EnrolProps) {
  if (props.kind === "friend" && props.actions.friends) {
    return (
      <FriendGuardianEnrol
        friends={props.actions.friends}
        inPolicy={props.friendsInPolicy ?? []}
        onAdded={(g) => props.onAdded({ factorId: g.factorId, kind: "friend", label: g.name, friendId: g.friendId })}
        onCancel={props.onCancel}
      />
    );
  }
  return <EnrolOwn {...props} />;
}

function EnrolOwn({ kind, identityId, deviceLabel, homeHubs, adminOffered, actions, onAdded, onCancel, progress, onProgress, extend, noPlace }: EnrolProps) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { phrase, checking, totp, totpDone, passkey, ready, registered = extend?.passkeyHubs ?? [] } = progress;
  const setReady = (g: Omit<DraftGuardian, "place" | "label">) => (noPlace ? onAdded(g) : onProgress({ ready: g }));

  const asked = useMemo(() => (phrase ? pickThree(phrase.words.length) : []), [phrase]);
  const [typed, setTyped] = useState<string[]>(["", "", ""]);
  const [code, setCode] = useState("");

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


  useEffect(() => {
    if (Object.keys(progress).length) return;
    if (kind === "phrase") void run(async () => onProgress({ phrase: await actions.newPhrase() }));
    if (kind === "totp") void run(async () => onProgress({ totp: await actions.enrolTotp() }));
    if (kind === "passkey" && extend) void run(async () => { await actions.extendPasskey(extend.factorId); onProgress({ passkey: extend.factorId }); });
    else if (kind === "passkey") void run(async () => onProgress({ passkey: await actions.startPasskey() }));
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps

  if (ready) {
    return <WhereKept deviceLabel={deviceLabel} onCancel={onCancel} onDone={(place, label) => onAdded({ ...ready, place, label: label || undefined })} />;
  }

  return (
    <div className="recovery-enrol">
      <h3>{t(CARD_KEY[kind].title)}</h3>

      {kind === "phrase" && phrase && !checking && (
        <>
          <p className="identity-warning-text">{t("identity.wizard.phrase.write_down")}</p>
          <ol className="recovery-phrase-words">
            {phrase.words.map((w, i) => <li key={i}>{w}</li>)}
          </ol>
          <p className="muted">{t("identity.wizard.phrase.with")}</p>
          <ul className="recovery-phrase-meta">
            {homeHubs.map((h) => <li key={h}><code>{h}</code></li>)}
            <li>{t("identity.wizard.phrase.short_id")} <code>{formatPubkey(identityId)}</code></li>
          </ul>
          <div className="st-actions">
            <button type="button" className="btn-small" onClick={onCancel}>{t("modal.cancel")}</button>
            <button type="button" className="btn-small btn-primary" onClick={() => onProgress({ checking: true })}>{t("identity.wizard.phrase.written")}</button>
          </div>
        </>
      )}
      {kind === "phrase" && phrase && checking && (
        <>
          <p>{t("identity.wizard.phrase.confirm")}</p>
          {asked.map((pos, i) => (
            <label key={pos} className="recovery-word-check">
              {t("identity.wizard.phrase.word_n", { n: pos + 1 })}
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={typed[i]}
                onChange={(e) => setTyped(typed.map((v, j) => (j === i ? e.target.value : v)))}
              />
            </label>
          ))}
          <div className="st-actions">
            <button type="button" className="btn-small" onClick={() => onProgress({ checking: false })}>{t("identity.wizard.back")}</button>
            <button
              type="button"
              className="btn-small btn-primary"
              disabled={asked.some((pos, i) => typed[i].trim().toLowerCase() !== phrase.words[pos])}
              onClick={() => setReady({ factorId: phrase.factorId, kind: "phrase" })}
            >
              {t("identity.wizard.next")}
            </button>
          </div>
        </>
      )}

      {kind === "totp" && totp && !totpDone && (
        <>
          <p>{t("identity.wizard.totp.scan")}</p>
          <QrCode value={totp.otpauthUri} label={t("identity.wizard.totp.qr")} />
          <p className="muted">{t("identity.wizard.totp.secret")} <code>{totp.secret}</code></p>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            placeholder={t("identity.wizard.totp.code")}
            aria-label={t("identity.wizard.totp.code")}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          />
          <div className="st-actions">
            <button type="button" className="btn-small" onClick={onCancel}>{t("modal.cancel")}</button>
            <button
              type="button"
              className="btn-small btn-primary"
              disabled={busy || code.length !== 6}
              onClick={() => void run(async () => { await actions.confirmTotp(totp.factorId, code); onProgress({ totpDone: true }); })}
            >
              {t("identity.wizard.totp.confirm")}
            </button>
          </div>
        </>
      )}
      {kind === "totp" && totp && totpDone && (
        <>
          <p className="identity-warning-text">{t("identity.wizard.totp.replicated")}</p>
          <div className="st-actions">
            <button type="button" className="btn-small" onClick={onCancel}>{t("modal.cancel")}</button>
            <button type="button" className="btn-small btn-primary" onClick={() => setReady({ factorId: totp.factorId, kind: "totp" })}>{t("identity.wizard.next")}</button>
          </div>
        </>
      )}

      {kind === "passkey" && passkey && (
        <>
          <p>{t("identity.wizard.passkey.lead")}</p>
          <ul className="recovery-hub-list">
            {homeHubs.filter((h) => !extend?.passkeyHubs?.includes(h)).map((h) => (
              <li key={h}>
                <span>{hostOf(h)} {registered.includes(h) && <span className="muted">✓ {t("identity.wizard.passkey.done")}</span>}</span>
                <button type="button" className="btn-small" disabled={busy} onClick={() => void run(() => actions.registerPasskey(passkey, h))}>
                  {t("identity.wizard.passkey.register")}
                </button>
              </li>
            ))}
          </ul>
          <p className="muted">{t("identity.guardian.passkey_hubs", { count: registered.length, total: homeHubs.length })}</p>
          <div className="st-actions">
            <button type="button" className="btn-small" onClick={onCancel}>{t("modal.cancel")}</button>
            <button
              type="button"
              className="btn-small"
              disabled={busy}
              onClick={() => void run(async () => {
                const fresh = await actions.passkeyHubs(passkey);
                onProgress({ registered: [...new Set([...(extend?.passkeyHubs ?? []), ...fresh])] });
              })}
            >
              {t("identity.wizard.passkey.check")}
            </button>
            <button
              type="button"
              className="btn-small btn-primary"
              disabled={extend ? registered.length === (extend.passkeyHubs?.length ?? 0) : registered.length === 0}
              onClick={() => (extend ? onAdded({ ...extend, passkeyHubs: registered }) : setReady({ factorId: passkey, kind: "passkey", passkeyHubs: registered }))}
            >
              {t("identity.wizard.next")}
            </button>
          </div>
        </>
      )}

      {kind === "admin" && (
        <>
          <p>{t("identity.wizard.admin.lead")}</p>
          <ul className="recovery-hub-list">
            {homeHubs.map((h) => {
              const offer = adminOffered.find((o) => o.url === h);
              const offered = !!offer;
              return (
                <li key={h} className="recovery-admin-hub">
                  <span>
                    {hostOf(h)} {!offered && <span className="muted">{t("identity.wizard.admin.not_offered")}</span>}
                    {offer?.text && <span className="recovery-admin-text">{offer.text}</span>}
                  </span>
                  <button
                    type="button"
                    className="btn-small"
                    disabled={busy || !offered}
                    onClick={() => void run(async () => onAdded({ factorId: await actions.adminGuardian(h), kind: "admin", adminHubUrl: h }))}
                  >
                    {t("identity.wizard.admin.pick")}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="st-actions">
            <button type="button" className="btn-small" onClick={onCancel}>{t("modal.cancel")}</button>
          </div>
        </>
      )}

      {busy && !phrase && !totp && !passkey && kind !== "admin" && <HubWait />}
      {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
      {error && kind !== "admin" && !phrase && !totp && !passkey && (
        <div className="st-actions"><button type="button" className="btn-small" onClick={onCancel}>{t("modal.cancel")}</button></div>
      )}
    </div>
  );
}
