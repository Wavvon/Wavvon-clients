import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatPubkey } from "@wavvon/core";
import type {
  RecoveryContactItem,
  RecoveryAdminRequest,
  RecoveryRequestBundle,
  RecoveryRequestToAttest,
  RecoveryPerson,
} from "../../types";
import { SettingRow } from "../SettingRow";

export type { RecoveryContactItem, RecoveryAdminRequest, RecoveryRequestBundle, RecoveryRequestToAttest, RecoveryPerson } from "../../types";

export interface RecoveryContactsSectionActions {
  getContacts: () => Promise<{ threshold: number; contacts: RecoveryContactItem[] }>;
  setContacts: (threshold: number, contactPubkeys: string[]) => Promise<void>;
  removeContact: (pubkey: string) => Promise<void>;

  /** This hub's members and the account's friends, to pick contacts from
   *  and to find the account you were, by name rather than by key. */
  listPeople: () => Promise<RecoveryPerson[]>;
  /** Open requests naming this account as a contact; `null` when the hub
   *  cannot list them (no `recovery.attest.requests`), which keeps the
   *  request-id field. */
  listRequestsToAttest: () => Promise<RecoveryRequestToAttest[] | null>;

  /** Admin queue — omitted on platforms/roles where it doesn't apply. */
  listAdminRequests?: () => Promise<RecoveryAdminRequest[]>;
  approveRequest?: (id: string) => Promise<void>;
  denyRequest?: (id: string) => Promise<void>;

  /** Requester side: this device's active identity always signs as the new
   *  key (identity-recovery.md — "O-new opens the request"); the caller
   *  supplies the old (lost) pubkey. Crypto happens inside the callback so
   *  web can sign in JS and desktop can sign in Rust without ever exposing
   *  the master seed here. */
  openRotationRequest: (oldPubkey: string, reason?: string) => Promise<RecoveryRequestBundle>;
  getRotationRequest: (id: string) => Promise<RecoveryRequestBundle>;
  /** Signs the bundle as this device's active identity and submits it. */
  attestRotationRequest: (bundle: RecoveryRequestBundle) => Promise<void>;
}

interface Props {
  isAdmin: boolean;
  actions: RecoveryContactsSectionActions;
}

/** The admin queue of recovery requests, on the hub admin page. A member's own
 *  side of recovery (contacts, asking, vouching) is the Recupero settings page. */
export function RecoveryContactsSection({ isAdmin, actions }: Props) {
  const { t } = useTranslation();
  const [adminRequests, setAdminRequests] = useState<RecoveryAdminRequest[]>([]);
  const [adminError, setAdminError] = useState<string | null>(null);

  useEffect(() => {
    if (isAdmin && actions.listAdminRequests) void loadAdminRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  async function loadAdminRequests() {
    setAdminError(null);
    try {
      setAdminRequests(await actions.listAdminRequests!());
    } catch (e) {
      setAdminError(String(e));
    }
  }

  async function handleDecide(requestId: string, decision: "approve" | "deny") {
    try {
      if (decision === "approve") await actions.approveRequest!(requestId);
      else await actions.denyRequest!(requestId);
      await loadAdminRequests();
    } catch (e) {
      setAdminError(String(e));
    }
  }

  return (
    <div>
      {isAdmin && actions.listAdminRequests && (
        <SettingRow
          title={t("recovery.queue.label")}
          state={adminRequests.length === 0
            ? t("recovery.queue.empty")
            : t("recovery.queue.state.waiting", { count: adminRequests.length })}
          attention={adminRequests.length > 0}
          meta={adminRequests.length > 0 ? String(adminRequests.length) : undefined}
        >
          <p className="muted">{t("recovery.queue.hint")}</p>
          {adminError && <p className="error-text">{adminError}</p>}
          {adminRequests.length === 0 && !adminError && <p className="muted">{t("recovery.queue.empty")}</p>}
          {adminRequests.map((req) => (
            <div key={req.id} className="status-readout" style={{ marginTop: "var(--space-2)" }}>
              <div><strong>{t("recovery.old_key")}</strong> <code>{formatPubkey(req.old_pubkey)}</code></div>
              <div><strong>{t("recovery.new_key")}</strong> <code>{formatPubkey(req.new_pubkey)}</code></div>
              {req.reason && <div className="muted">{req.reason}</div>}
              <div className="muted">
                {t("recovery.queue.progress", { count: req.attestation_count, status: req.status })}
              </div>
              {(req.status === "ready_for_review" || req.status === "pending") && (
                <div className="settings-row" style={{ marginTop: 8 }}>
                  <button className="btn-small" onClick={() => handleDecide(req.id, "approve")}>{t("recovery.queue.approve")}</button>
                  <button className="btn-small danger" onClick={() => handleDecide(req.id, "deny")}>
                    {t("recovery.queue.deny")}
                  </button>
                </div>
              )}
            </div>
          ))}
        </SettingRow>
      )}
    </div>
  );
}
