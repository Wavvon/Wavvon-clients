import { useCallback, useState } from "react";
import { loadIdentity } from "@identity/index";
import { getHomeHubDesignation, leaveHub, hubSupports, readInfo } from "@platform";
import { homeHubStatus } from "@wavvon/ui";
import type { Hub } from "@shared/types";
import { errorText } from "@wavvon/ui";

interface Pending {
  hubId: string;
  hubName: string;
}

/** Gate `handleRemoveHub` behind a confirmation, and work out what the dialog
 *  should warn about.
 *
 *  The warning is the only part that needs anything asynchronous: whether this
 *  hub is in the identity's signed home hub list, and whether it is the last
 *  one. That answer decides nothing here — removal is local either way — it
 *  only decides what the user is told (decisions.md, "Leave hub does not
 *  leave").
 *
 *  A lookup that fails leaves `homeHub` null and the dialog silent on the
 *  subject. Guessing "not a home hub" would be the wrong way to be wrong: the
 *  warning exists precisely because nothing else would mention it. */
export function useRemoveHubConfirm(removeHub: (hubId: string) => Promise<void>, onError: (message: string) => void) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [homeHub, setHomeHub] = useState<{ isHomeHub: boolean; isLast: boolean } | null>(null);
  const [canLeave, setCanLeave] = useState(false);
  const [leaveNeedsInvite, setLeaveNeedsInvite] = useState(false);

  const requestRemoveHub = useCallback((hubId: string, hubs: Hub[]) => {
    const hub = hubs.find((h) => h.hub_id === hubId);
    setHomeHub(null);
    // A hub that does not advertise hub.leave answers 404, and offering the
    // action there would leave someone believing they left.
    setCanLeave(hubSupports(hubId, "hub.leave"));
    setLeaveNeedsInvite(false);
    setPending({ hubId, hubName: hub?.hub_name ?? hub?.hub_url ?? hubId });

    if (hub?.hub_url) {
      void readInfo<{ invite_only?: boolean; capabilities?: string[] }>(hub.hub_url)
        .then((info) => {
          // Leaving drops the roles and the invite gate is "has no roles", so
          // on an invite-only hub the return that is free today stops being.
          setLeaveNeedsInvite(info.invite_only === true);
          // A hub joined on another device is not known here until it answers.
          setCanLeave(info.capabilities?.includes("hub.leave") === true);
        })
        .catch(() => {});
    }

    void (async () => {
      try {
        const identity = await loadIdentity();
        if (!identity) return;
        const designation = await getHomeHubDesignation(identity.id);
        if (!designation) return;
        setHomeHub(homeHubStatus(designation.hubs, hub?.hub_url ?? ""));
      } catch {
        /* leave it null — the dialog then says nothing about home hubs */
      }
    })();
  }, []);

  /** Leave for real, where the hub offers it. Distinct from confirm(): that
   *  one forgets the hub locally and is reversible; this asks the hub to
   *  delete the profile and the roles, and is not. */
  const leave = useCallback(async () => {
    if (!pending) return;
    const { hubId } = pending;
    setPending(null);
    setHomeHub(null);
    // The hub answers first; only then does the app forget it, through the
    // same path as a plain removal so the hub list and the open hub follow.
    try {
      await leaveHub(hubId);
    } catch (e) {
      onError(errorText(e));
      return;
    }
    await removeHub(hubId);
  }, [pending, removeHub, onError]);

  const cancel = useCallback(() => {
    setPending(null);
    setHomeHub(null);
  }, []);

  const confirm = useCallback(async () => {
    if (!pending) return;
    const { hubId } = pending;
    setPending(null);
    setHomeHub(null);
    await removeHub(hubId);
  }, [pending, removeHub]);

  return { pending, homeHub, canLeave, leaveNeedsInvite, requestRemoveHub, cancel, confirm, leave };
}
