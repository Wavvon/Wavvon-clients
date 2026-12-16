import type { Hub } from "@shared/types";
import type {
  RecoveryContactsSectionActions,
  RecoveryPerson,
  User,
} from "@wavvon/ui";
import { absoluteCrest } from "@wavvon/ui";
import {
  attestRotationRequest,
  getRecoveryContacts,
  getRotationRequestBundle,
  listRecoveryRequestsToAttest,
  openRotationRequest,
  removeRecoveryContact,
  setRecoveryContacts,
} from "@wavvon/sdk";
import { asHubApiError, hubFetchWithToken } from "../http";
import { clientForToken, SESSION_RETRY } from "../hubClients";
import { loadIdentity } from "../../identity/store";
import { getSession, hubCapabilities } from "../session";
import { NO_HUB_SESSION } from "./myProfile";
import { fetchAllPages } from "./paged";
import { listFriends } from "./friends";

const PAGE_SIZE = 500;
const MAX_PAGES = 40;

/** The member-facing recovery calls against one joined hub, which need not be
 *  the active one: the app holds a live session for each. */
export function recoveryActionsOnHub(hub: Hub): RecoveryContactsSectionActions {
  const session = () => {
    const s = getSession(hub.hub_id);
    if (!s) throw new Error(NO_HUB_SESSION);
    return s;
  };
  const call = (path: string, init?: RequestInit) => {
    const s = session();
    return hubFetchWithToken(s.hub_url, s.token, path, init);
  };
  const client = () => {
    const s = session();
    return clientForToken(s.hub_url, s.token);
  };
  const unauthenticated = { retry: SESSION_RETRY };
  const localIdentity = async () => {
    const identity = await loadIdentity();
    if (!identity) throw new Error("No local identity");
    return identity;
  };

  return {
    getContacts: async () => asHubApiError(hub.hub_url, async () => getRecoveryContacts(await client())),
    async setContacts(threshold, contactPubkeys) {
      await asHubApiError(hub.hub_url, async () => setRecoveryContacts(await client(), threshold, contactPubkeys));
    },
    async removeContact(pubkey) {
      await asHubApiError(hub.hub_url, async () => removeRecoveryContact(await client(), pubkey));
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
      return asHubApiError(hub.hub_url, async () => listRecoveryRequestsToAttest(await client()));
    },
    // Signed with the roster key the hub knows this account by, not the derived master.
    openRotationRequest: async (oldPubkey, reason) => {
      const identity = await localIdentity();
      return asHubApiError(hub.hub_url, () =>
        openRotationRequest(hub.hub_url, identity.seed_hex, oldPubkey, reason, unauthenticated),
      );
    },
    getRotationRequest: (id) =>
      asHubApiError(hub.hub_url, () => getRotationRequestBundle(hub.hub_url, id, unauthenticated)),
    attestRotationRequest: async (bundle) => {
      const identity = await localIdentity();
      const knownHubKey = getSession(hub.hub_id)?.hub_pubkey;
      await asHubApiError(hub.hub_url, () =>
        attestRotationRequest(hub.hub_url, identity.seed_hex, knownHubKey, bundle, unauthenticated),
      );
    },
  };
}
