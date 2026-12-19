import { FriendApprovalCard, type FriendApprovalView } from "@wavvon/ui";
import { pendingApprovals } from "../../platform/identityStatus";
import { approveFriendRecovery, declineFriendRecovery } from "../../platform/commands/recovery";

/** A friend's recovery requests waiting in Activity (identity-control-ux.md §6). */
export function FriendApprovals({ approvals, nameOf }: {
  approvals: FriendApprovalView[];
  nameOf: (identityId: string) => string;
}) {
  return (
    <>
      {approvals.map((a) => (
        <FriendApprovalCard
          key={a.requestHash}
          approval={a}
          name={nameOf(a.identityId)}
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
