import { useState } from "react";
import { useTranslation } from "react-i18next";
import { identityErrorText } from "../../utils/identityErrorText";
import { hubErrorText } from "../../utils/hubErrorText";

/** A friend's invitation to be their recovery guardian, inside the DM it came in
 *  (decisions.md, "A guardian invitation is a direct message"). */
export function GuardianInviteCard({ name, answered, onAnswer }: {
  name: string;
  /** How this identity already answered, on any of its devices. */
  answered?: "accepted" | "declined";
  onAnswer: (accept: boolean) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function answer(accept: boolean) {
    setBusy(true);
    setError(null);
    try {
      await onAnswer(accept);
    } catch (e) {
      setError(identityErrorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="friend-approval guardian-invite" role="group" aria-label={t("identity.guardian_invite.card.aria", { name })}>
      <p>{t("identity.guardian_invite.card.body", { name })}</p>
      <p className="identity-warning-text">{t("identity.guardian_invite.card.only_if", { name })}</p>
      {answered ? (
        <p>{t(answered === "accepted" ? "identity.guardian_invite.card.accepted" : "identity.guardian_invite.card.declined")}</p>
      ) : (
        <>
          {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
          <div className="st-actions">
            <button type="button" className="btn-small" disabled={busy} onClick={() => void answer(false)}>{t("identity.guardian_invite.card.decline")}</button>
            <button type="button" className="btn-small btn-primary" disabled={busy} onClick={() => void answer(true)}>{t("identity.guardian_invite.card.accept")}</button>
          </div>
        </>
      )}
    </div>
  );
}
