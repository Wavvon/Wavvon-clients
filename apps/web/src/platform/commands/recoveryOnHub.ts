import type { Hub } from "@shared/types";
import type {
  RecoveryContactsSectionActions,
  RecoveryPerson,
  RecoveryRequestToAttest,
  User,
} from "@wavvon/ui";
import { absoluteCrest } from "@wavvon/ui";
import { hubFetchWithToken } from "../http";
import { getSession, hubCapabilities, hubSupports } from "../session";
import { NO_HUB_SESSION } from "./myProfile";
import { fetchAllPages } from "./paged";
import { listFriends } from "./friends";
import { attestRotationRequest, getRotationRequestBundle, openRotationRequest } from "./hubAdmin";

const PAGE_SIZE = 500;
const MAX_PAGES = 40;

/** The member-facing recovery calls against one joined hub, which need not be
 *  the active one: the app holds a live session for each. */
export function recoveryActionsOnHub(hub: Hub): RecoveryContactsSectionActions {
  const call = (path: string, init?: RequestInit) => {
    const s = getSession(hub.hub_id);
    if (!s) throw new Error(NO_HUB_SESSION);
    return hubFetchWithToken(s.hub_url, s.token, path, init);
  };

  return {
    async getContacts() {
      return (await call("/recovery/contacts")).json();
    },
    async setContacts(threshold, contactPubkeys) {
      await call("/recovery/contacts", { method: "PUT", body: JSON.stringify({ threshold, contacts: contactPubkeys }) });
    },
    async removeContact(pubkey) {
      await call(`/recovery/contacts/${encodeURIComponent(pubkey)}`, { method: "DELETE" });
    },
    async listPeople() {
      const [members, friends] = await Promise.all([
        fetchAllPages<User>({
          capabilities: hubCapabilities(hub.hub_id),
          capability: "list.cursor",
          pageSize: PAGE_SIZE,
          maxPages: MAX_PAGES,
          cursorOf: (u) => u.public_key,
          fetchPage: async (params) => (await call(params ? `/users?${params}` : "/users")).json() as Promise<User[]>,
          label: "recoveryPeople",
        }).then((list) => list.map((u) => absoluteCrest(u, hub.hub_url))),
        listFriends().catch(() => []),
      ]);
      const byKey = new Map<string, RecoveryPerson>();
      for (const u of members) byKey.set(u.public_key, { pubkey: u.public_key, display_name: u.display_name, avatar: u.avatar });
      for (const f of friends) {
        if (!byKey.has(f.public_key)) byKey.set(f.public_key, { pubkey: f.public_key, display_name: f.display_name });
      }
      return [...byKey.values()];
    },
    async listRequestsToAttest() {
      if (!hubSupports(hub.hub_id, "recovery.attest.requests")) return null;
      return (await call("/recovery/requests/to-attest")).json() as Promise<RecoveryRequestToAttest[]>;
    },
    openRotationRequest: (oldPubkey, reason) => openRotationRequest(hub.hub_url, oldPubkey, reason),
    getRotationRequest: (id) => getRotationRequestBundle(hub.hub_url, id),
    attestRotationRequest: (bundle) => attestRotationRequest(hub.hub_url, bundle),
  };
}
