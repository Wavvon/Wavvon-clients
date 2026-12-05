import { invoke } from "@tauri-apps/api/core";
import type {
  RecoveryAdminRequest,
  RecoveryContactsSectionActions,
  RecoveryContactItem,
  RecoveryRequestBundle,
  RecoveryRequestToAttest,
  RecoveryPerson,
} from "@wavvon/ui";
import type { Friend, User } from "../types";

interface RecoveryContactsResponse {
  owner_pubkey: string;
  contacts: RecoveryContactItem[];
  threshold: number;
}

/** The Tauri side of `RecoveryContactsSection`, in one place because two
 *  screens render that section — settings (your own contacts) and the hub
 *  admin page (the operator's view) — and a second copy is how they drift.
 *  `admin` adds the queue of requests an admin approves or denies, as web
 *  does on the hub admin page. */
export function buildRecoveryActions(hubUrl: string, admin = false): RecoveryContactsSectionActions {
  return {
    ...(admin
      ? {
          listAdminRequests: () => invoke<RecoveryAdminRequest[]>("list_admin_recovery_requests", { hubUrl }),
          approveRequest: (requestId: string) => invoke<void>("decide_recovery_request", { hubUrl, requestId, approve: true }),
          denyRequest: (requestId: string) => invoke<void>("decide_recovery_request", { hubUrl, requestId, approve: false }),
        }
      : {}),
    async getContacts() {
      const r = await invoke<RecoveryContactsResponse>("get_recovery_contacts", { hubUrl });
      return { threshold: r.threshold, contacts: r.contacts };
    },
    async setContacts(threshold, contactPubkeys) {
      await invoke("set_recovery_contacts", { hubUrl, threshold, contacts: contactPubkeys });
    },
    async removeContact(pubkey) {
      await invoke("remove_recovery_contact", { hubUrl, pubkey });
    },
    async listPeople() {
      const [members, friends] = await Promise.all([
        invoke<User[]>("list_users_on_hub", { hubUrl }),
        invoke<Friend[]>("list_friends").catch(() => [] as Friend[]),
      ]);
      const byKey = new Map<string, RecoveryPerson>();
      for (const u of members) byKey.set(u.public_key, { pubkey: u.public_key, display_name: u.display_name, avatar: u.avatar });
      for (const f of friends) {
        if (!byKey.has(f.public_key)) byKey.set(f.public_key, { pubkey: f.public_key, display_name: f.display_name });
      }
      return [...byKey.values()];
    },
    async listRequestsToAttest() {
      return invoke<RecoveryRequestToAttest[] | null>("list_recovery_requests_to_attest", { hubUrl });
    },
    async openRotationRequest(oldPubkey, reason) {
      return invoke<RecoveryRequestBundle>("submit_rotation_request", { hubUrl, oldPubkey, reason });
    },
    async getRotationRequest(id) {
      return invoke<RecoveryRequestBundle>("get_rotation_request_bundle", { hubUrl, id });
    },
    async attestRotationRequest(bundle) {
      await invoke("attest_rotation_request", { hubUrl, id: bundle.id });
    },
  };
}
