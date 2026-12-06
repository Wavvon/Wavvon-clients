import type {
  RecoveryContactItem,
  RecoveryRequestBundle,
  RecoveryRequestToAttest,
  RecoveryPerson,
} from "../../types";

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
