import { useTranslation } from "react-i18next";
import type { Hub } from "@shared/types";
import { RecoveryContactsSection, type RecoveryContactsSectionActions } from "@wavvon/ui";
import {
  getRecoveryContacts, setRecoveryContacts, removeRecoveryContact,
  openRotationRequest, getRotationRequestBundle, attestRotationRequest,
} from "@platform";
import { listRecoveryPeople, listRecoveryRequestsToAttest } from "../../../platform/commands/recoveryPeople";

export function RecoveryTab({ hubs }: { hubs: Hub[] }) {
  const { t } = useTranslation();
  const activeHubUrl = hubs.find((h) => h.is_active)?.hub_url;

  // Member-facing cards only (designate/request/vouch) — the admin queue
  // lives in the hub settings' Requests page.
  const recoveryActions: RecoveryContactsSectionActions = {
    getContacts: getRecoveryContacts,
    setContacts: setRecoveryContacts,
    removeContact: removeRecoveryContact,
    listPeople: listRecoveryPeople,
    listRequestsToAttest: listRecoveryRequestsToAttest,
    openRotationRequest: (oldPubkey, reason) => openRotationRequest(activeHubUrl ?? "", oldPubkey, reason),
    getRotationRequest: (id) => getRotationRequestBundle(activeHubUrl ?? "", id),
    attestRotationRequest: (bundle) => attestRotationRequest(activeHubUrl ?? "", bundle),
  };

  return (
    <section>
      <h1>{t("settings.menu.user.recovery")}</h1>
      {activeHubUrl && <RecoveryContactsSection isAdmin={false} actions={recoveryActions} />}
    </section>
  );
}
