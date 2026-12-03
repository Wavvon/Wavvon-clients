export type DmPeerCheck = { peer: string } | { refused: "no_peer" | "peer_changed" };

/**
 * The other member of a 1:1 DM, as the hub lists it, held to the one this
 * device saw first.
 *
 * The member list comes from the hub at send time and decides who the message
 * is encrypted to. A list naming nobody else used to send it in the clear, and
 * a new name would have been encrypted to whoever the hub put there
 * (Wavvon-clients#546). Either way the send stops: it is never downgraded or
 * redirected. `pinned` is null the first time; the caller stores the answer.
 */
export function checkDmPeer(members: string[], me: string, pinned: string | null): DmPeerCheck {
  const others = [...new Set(members)].filter((m) => m !== me);
  if (others.length !== 1) return { refused: "no_peer" };
  if (pinned && pinned !== others[0]) return { refused: "peer_changed" };
  return { peer: others[0] };
}
