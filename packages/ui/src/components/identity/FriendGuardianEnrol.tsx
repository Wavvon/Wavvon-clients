import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { GuardianInvite } from "../../identityTypes";
import { identityErrorText } from "../../utils/identityErrorText";
import { hubErrorText } from "../../utils/hubErrorText";

export interface FriendGuardianActions {
  /** The friends who can be asked (accepted friends of this identity). */
  candidates: () => Promise<{ id: string; name: string }[]>;
  /** Every friend asked so far, and whether their acceptance arrived. */
  invites: () => GuardianInvite[];
  /** Sends the invitation as an encrypted DM. */
  invite: (friendId: string, name: string) => Promise<void>;
  /** Stops waiting for a friend (or drops an acceptance not wanted any more). */
  forget: (friendId: string) => void;
  /** Turns a verified acceptance into a guardian of the policy being written; answers its factor id. */
  add: (friendId: string) => Promise<string>;
  /** Called back when an answer arrives while the wizard is open. */
  subscribe: (fn: () => void) => () => void;
}

/** A friend as a guardian (identity-control-ux.md §3): asked by DM, added once they accept. */
export function FriendGuardianEnrol({ friends, inPolicy, onAdded, onCancel }: {
  friends: FriendGuardianActions;
  /** Friends already in the draft. */
  inPolicy: string[];
  onAdded: (g: { factorId: string; friendId: string; name: string }) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [candidates, setCandidates] = useState<{ id: string; name: string }[] | null>(null);
  const [invites, setInvites] = useState<GuardianInvite[]>(friends.invites);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    friends.candidates().then(setCandidates, (e: unknown) => {
      setCandidates([]);
      setError(identityErrorText(e));
    });
    return friends.subscribe(() => setInvites(friends.invites()));
  }, [friends]);

  async function run(f: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(identityErrorText(e));
    } finally {
      setBusy(false);
      setInvites(friends.invites());
    }
  }

  const asked = new Set(invites.map((i) => i.friendId));
  const open = (candidates ?? []).filter((c) => !asked.has(c.id) && !inPolicy.includes(c.id));
  const shown = invites.filter((i) => !inPolicy.includes(i.friendId));

  return (
    <div className="recovery-enrol">
      <h3>{t("identity.wizard.card.friend.title")}</h3>
      <p className="st-lead">{t("identity.wizard.friend.lead")}</p>

      {shown.length > 0 && (
        <ul className="recovery-guardian-list" aria-label={t("identity.wizard.friend.asked")}>
          {shown.map((i) => (
            <li key={i.friendId}>
              <span>
                <strong>{i.name}</strong>{" "}
                <span className="muted">{t(i.accepted ? "identity.wizard.friend.accepted" : "identity.wizard.friend.waiting", { name: i.name })}</span>
              </span>
              <span className="st-actions">
                {i.accepted && (
                  <button type="button" className="btn-small btn-primary" disabled={busy}
                    onClick={() => void run(async () => onAdded({ factorId: await friends.add(i.friendId), friendId: i.friendId, name: i.name }))}>
                    {t("identity.wizard.friend.add")}
                  </button>
                )}
                <button type="button" className="btn-small" disabled={busy} onClick={() => { friends.forget(i.friendId); setInvites(friends.invites()); }}>
                  {t(i.accepted ? "identity.wizard.friend.drop" : "identity.wizard.friend.stop_waiting")}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {candidates === null ? (
        <p className="muted">{t("identity.wizard.friend.loading")}</p>
      ) : open.length === 0 ? (
        <p className="muted">{t("identity.wizard.friend.none")}</p>
      ) : (
        <div className="st-field-row">
          <label htmlFor="guardian-friend">{t("identity.wizard.friend.pick")}</label>
          <select id="guardian-friend" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">{t("identity.wizard.friend.pick_none")}</option>
            {open.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button type="button" className="btn-small btn-primary" disabled={busy || !pick}
            onClick={() => void run(async () => {
              const c = open.find((x) => x.id === pick);
              if (c) await friends.invite(c.id, c.name);
              setPick("");
            })}>
            {t("identity.wizard.friend.invite")}
          </button>
        </div>
      )}

      {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
      <div className="st-actions">
        <button type="button" className="btn-small" onClick={onCancel}>{t("identity.wizard.back")}</button>
      </div>
    </div>
  );
}
