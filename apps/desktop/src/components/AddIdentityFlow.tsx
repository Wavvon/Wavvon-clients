import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { OnboardingFrame, RecoverIdentityFlow, type RecoveryAttemptView } from "@wavvon/ui";
import {
  createAccount,
  listAccounts,
  renameAccount,
  switchAccountGuarded,
  takeDroppedIdentities,
  type AccountSummary,
} from "../accounts/store";
import { currentRecoveryAttempt, recoverActions } from "../identity/recovery";
import { desktopDeviceLabel } from "../utils/deviceLabel";
import { hubErrorText } from "@wavvon/ui";

type Step = "choose" | "recover" | "label" | "pair";

interface Linked extends AccountSummary {
  is_new: boolean;
}

/** The words for a pairing refusal (pairing.rs `pairing_err`). */
const PAIR_ERROR_KEY: Record<string, string> = {
  "pairing:expired": "identity_setup.pair.error_expired",
  "pairing:refused": "identity_setup.pair.error_refused",
  "pairing:unreachable": "identity_setup.pair.error_unreachable",
  "pairing:timeout": "identity_setup.pair.error_expired_unapproved",
  "pairing:wrong_identity": "identity_setup.pair.error_wrong_identity",
  "pairing:invalid_code": "identity_setup.pair.error_invalid_code",
};

/**
 * Bringing an identity onto this device: create one, recover one with its
 * guardians, or link this device from one that has it. The same steps, words
 * and look as web's IdentitySetupScreen; the work is the Rust shell's.
 * Creating makes keys only: no phrase, no home hub, no recovery
 * (identity-control-ux.md §1); those are chosen later in Settings → Identity &
 * recovery, which says what is missing. "initial" is the first account of a
 * fresh install, "add" one more beside the others (with a way back out).
 */
export function AddIdentityFlow({ variant, onDone, onCancel }: {
  variant: "initial" | "add";
  onDone: (account: AccountSummary) => void;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>("choose");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [label, setLabel] = useState("");
  const [pending, setPending] = useState<AccountSummary | null>(null);
  const [pairCode, setPairCode] = useState("");
  const [pairLabel, setPairLabel] = useState(desktopDeviceLabel);
  const [pairStatus, setPairStatus] = useState<"idle" | "claiming" | "waiting">("idle");
  const [pairFingerprint, setPairFingerprint] = useState("");
  // The identities an update removed (identity-control-rollout.md §1), said once.
  const [dropped, setDropped] = useState<string[] | null>(null);
  // A recovery running on this device opens its status page straight away.
  const [attempt, setAttempt] = useState<RecoveryAttemptView | null>(null);
  const pairing = useRef(false);

  useEffect(() => {
    void takeDroppedIdentities().then(setDropped).catch(() => undefined);
    void currentRecoveryAttempt().then((a) => {
      if (!a) return;
      setAttempt(a);
      setStep("recover");
    });
    return () => {
      if (pairing.current) void invoke("pairing_cancel");
    };
  }, []);

  const recover = useMemo(() => recoverActions((account) => {
    void switchAccountGuarded(account.id).finally(() => onDone(account));
  }), [onDone]);

  async function suggestedLabel(): Promise<string> {
    const n = (await listAccounts().catch(() => [])).length;
    return t("identity_setup.label.suggestion", { n });
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  // A new row asks for a name; an identity already here keeps its own.
  async function afterResolve(account: AccountSummary, isNew: boolean) {
    if (!isNew) {
      onDone(account);
      return;
    }
    setPending(account);
    setLabel(account.label || (await suggestedLabel()));
    setStep("label");
  }

  const create = () => run(async () => {
    const account = await createAccount({ deviceLabel: desktopDeviceLabel() });
    await afterResolve(account, true);
  });

  const finishLabel = () => run(async () => {
    if (!pending) return;
    onDone(await renameAccount(pending.id, label.trim().slice(0, 48)));
  });

  // The new device's side of linking: the code is the master-signed offer
  // itself, so the identity arrives over the channel the user trusts (their
  // other device's screen), not from whichever hub answers.
  async function pair() {
    setError(null);
    setPairStatus("claiming");
    pairing.current = true;
    try {
      const claimed = await invoke<{ fingerprint: string }>("pairing_claim", { code: pairCode.trim(), deviceLabel: pairLabel.trim() });
      setPairFingerprint(claimed.fingerprint);
      setPairStatus("waiting");
      const linked = await invoke<Linked>("pairing_wait_complete");
      pairing.current = false;
      await afterResolve(linked, linked.is_new);
    } catch (e) {
      pairing.current = false;
      const code = String(e);
      if (code !== "pairing:aborted") setError(PAIR_ERROR_KEY[code] ? t(PAIR_ERROR_KEY[code]) : code);
      setPairStatus("idle");
    }
  }

  function leavePairing() {
    if (pairing.current) void invoke("pairing_cancel");
    pairing.current = false;
    setPairStatus("idle");
    setStep("choose");
    setError(null);
  }

  const err = error && <p style={{ color: "var(--danger)" }}>{hubErrorText(error)}</p>;

  if (step === "label" && pending) {
    return (
      <OnboardingFrame>
        <h2>{t("identity_setup.label.title")}</h2>
        <p className="onboarding-lede">{t("identity_setup.label.hint")}</p>
        <label className="onboarding-field-label">{t("identity_setup.label.field_label")}</label>
        <input
          type="text"
          autoFocus
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && label.trim()) void finishLabel(); }}
          placeholder={t("identity_setup.label.placeholder")}
          aria-label={t("identity_setup.label.field_label")}
          maxLength={48}
          style={{ width: "100%", marginBottom: 12 }}
        />
        {err}
        <button className="btn-primary" onClick={() => void finishLabel()} disabled={busy || !label.trim()}>
          {t("identity_setup.label.continue")}
        </button>
      </OnboardingFrame>
    );
  }

  if (step === "recover") {
    return (
      <OnboardingFrame>
        <RecoverIdentityFlow
          actions={recover}
          attempt={attempt}
          defaultDeviceLabel={desktopDeviceLabel()}
          onBack={() => { setStep("choose"); setError(null); }}
          onDone={() => undefined}
        />
      </OnboardingFrame>
    );
  }

  if (step === "pair") {
    return (
      <OnboardingFrame>
        <h2>{t("identity_setup.pair.title")}</h2>
        <p className="muted" style={{ fontSize: "var(--text-sm)" }}>{t("identity_setup.pair.hint")}</p>
        <label className="onboarding-field-label">{t("identity_setup.pair.device_name_label")}</label>
        <input
          type="text"
          value={pairLabel}
          onChange={(e) => setPairLabel(e.target.value)}
          placeholder={t("identity_setup.pair.device_name_placeholder")}
          aria-label={t("identity_setup.pair.device_name_label")}
          style={{ width: "100%", marginBottom: 8 }}
        />
        <label className="onboarding-field-label">{t("identity_setup.pair.code_label")}</label>
        <textarea
          rows={3}
          value={pairCode}
          onChange={(e) => setPairCode(e.target.value)}
          placeholder={t("identity_setup.pair.code_placeholder")}
          aria-label={t("identity_setup.pair.code_label")}
          style={{ width: "100%", marginBottom: 8, fontFamily: "monospace" }}
        />
        <button className="btn-primary" onClick={() => void pair()} disabled={pairStatus !== "idle" || !pairCode.trim() || !pairLabel.trim()}>
          {pairStatus === "waiting" ? t("identity_setup.pair.waiting") : pairStatus === "claiming" ? t("identity_setup.pair.linking") : t("identity_setup.pair.submit")}
        </button>
        {pairStatus === "waiting" && (
          <p className="muted" style={{ fontSize: "var(--text-sm)", marginTop: 8 }}>{t("identity_setup.pair.waiting_hint")}</p>
        )}
        {pairStatus === "waiting" && pairFingerprint && (
          <p style={{ fontSize: "var(--text-sm)", marginTop: 8 }}>
            {t("settings.pairing.own_fingerprint", { fingerprint: pairFingerprint })}
          </p>
        )}
        {err}
        <br />
        <button className="btn-ghost" onClick={leavePairing}>{t("modal.back")}</button>
      </OnboardingFrame>
    );
  }

  return (
    <OnboardingFrame>
      <h1>{variant === "add" ? t("identity_setup.add.title") : t("identity_setup.choose.headline")}</h1>
      <p className="onboarding-lede">{variant === "add" ? t("identity_setup.add.hint") : t("identity_setup.choose.hint")}</p>
      {dropped && dropped.length > 0 && (
        <p className="identity-banner identity-banner-info" role="status">
          {t("identity.notice.upgrade_unlinked", { list: dropped.map((l) => l || t("identity.unnamed")).join(", ") })}
        </p>
      )}
      {/* Each option says what it does to your keys: that is the only
          difference between them. */}
      <button className="choice primary" disabled={busy} onClick={() => void create()}>
        <span className="choice-title">{t("identity_setup.choose.create")}</span>
        <span className="choice-hint">{t("identity_setup.choose.create_hint")}</span>
      </button>
      <button className="choice" onClick={() => setStep("recover")}>
        <span className="choice-title">{t("identity_setup.choose.recover")}</span>
        <span className="choice-hint">{t("identity_setup.choose.recover_hint")}</span>
      </button>
      <button className="choice" onClick={() => setStep("pair")}>
        <span className="choice-title">{t("identity_setup.pair.title")}</span>
        <span className="choice-hint">{t("identity_setup.choose.pair_hint")}</span>
      </button>
      {err}
      {variant === "add" && onCancel && (
        <button className="btn-ghost" style={{ marginTop: 12 }} onClick={onCancel}>
          {t("identity_setup.add.cancel")}
        </button>
      )}
    </OnboardingFrame>
  );
}
