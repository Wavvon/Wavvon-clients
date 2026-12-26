import { useEffect, useState } from "react";
import { listFriends } from "@platform";
import { FriendApprovalCard, type FriendApprovalView } from "@wavvon/ui";
import { pendingApprovals } from "../../platform/identityStatus";
import { approveFriendRecovery, declineFriendRecovery } from "../../platform/commands/recovery";

/** A friend's recovery requests waiting in Activity (identity-control-ux.md §6). */
export function FriendApprovals({ approvals, nameOf }: {
  approvals: FriendApprovalView[];
  nameOf: (identityId: string) => string;
}) {
  // A friend is often no member of the hub on screen, which knows no name for them.
  const [friends, setFriends] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    // Asked again for a name still missing: the home hub may have been down.
    if (approvals.every((a) => friends.has(a.identityId))) return;
    listFriends()
      .then((list) => setFriends(new Map(list.flatMap((f) => (f.display_name ? [[f.public_key, f.display_name] as const] : [])))))
      .catch(() => {});
  }, [approvals]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {approvals.map((a) => (
        <FriendApprovalCard
          key={a.requestHash}
          approval={a}
          name={friends.get(a.identityId) ?? nameOf(a.identityId)}
          onApprove={async () => {
            const stored = pendingApprovals().find((p) => p.requestHash === a.requestHash);
            if (stored) await approveFriendRecovery(stored);
          }}
          onDecline={() => declineFriendRecovery(a.requestHash)}
        />
      ))}
    </>
  );
}
