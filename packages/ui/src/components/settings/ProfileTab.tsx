import { useTranslation } from "react-i18next";
import type { Hub, PerAccountProps, ProfileAccountRef, ProfileEditorActions, MyCertification } from "../../types";
import { ProfileEditorSection } from "./ProfileEditorSection";
import { MyCertificationsSection } from "./MyCertificationsSection";
import { CrestChoiceSection, type CrestChoiceActions } from "./CrestChoiceSection";
import { loadHiddenBadgeSet, saveHiddenBadgeSet } from "../../utils/hiddenBadges";
import type { TrustRoot } from "../../utils/trustRoots";

interface Props extends PerAccountProps<ProfileAccountRef> {
  hubs: Hub[];
  publicKey: string | null;
  onHubProfileSaved?: (hubId: string) => void;
  actions: ProfileEditorActions;
  /** The viewer's trust roots, and how to add one from a badge in front of
   *  them (server-tags.md Part 4). Omitted where a platform has nowhere
   *  synced to keep them. */
  trustRoots?: TrustRoot[];
  onTrustIssuer?: (issuerPubkey: string, label?: string) => void;
  showBirthdays?: boolean;
  onShowBirthdaysChange?: (show: boolean) => void;
  /** Which hub's crest to wear (hub-crest.md); active account only. */
  crest?: CrestChoiceActions;
}

// Who the selected account is: one profile editor over every context (the
// default profile plus each joined hub — hub contexts need the active
// account's live sessions), and its earned badges (active account only).
export function ProfileTab(props: Props) {
  const { t } = useTranslation();
  const managingIsActive = props.managing?.id === props.activeId;

  return (
    <section style={{ maxWidth: 1080 }}>
      <h1 style={{ marginBottom: 4 }}>{t("settings.tabs.profile")}</h1>
      <p className="muted" style={{ fontSize: "var(--text-sm)", marginBottom: 20 }}>
        {t("settings.profile.subtitle")}
      </p>
      {/* Editor card and the badges/certifications panel side by side on wide
          screens; the panel stacks under the card on narrow ones. Whose
          profile this is comes from the account picker in the settings shell. */}
      <div className="profile-two-col">
        {props.managing && (
          <ProfileEditorSection
            hubs={props.hubs}
            account={props.managing}
            isActive={managingIsActive}
            publicKey={props.publicKey}
            onHubProfileSaved={props.onHubProfileSaved}
            actions={props.actions}
            showBirthdays={props.showBirthdays}
            onShowBirthdaysChange={props.onShowBirthdaysChange}
          />
        )}
        {managingIsActive && (
          <div>
          {props.crest && <CrestChoiceSection actions={props.crest} />}
          <MyCertificationsSection
            publicKey={props.publicKey}
            listMyCertifications={props.actions.listMyCertifications as (pubkey: string) => Promise<MyCertification[]>}
            loadHiddenBadges={() => loadHiddenBadgeSet(props.managing?.id)}
            saveHiddenBadges={(hidden) => saveHiddenBadgeSet(hidden, props.managing?.id)}
            trustRoots={props.trustRoots}
            /* hub_id *is* the hub's public key in this client — sessions are keyed by it. */
            myHubPubkeys={props.hubs.map((h) => h.hub_id)}
            onTrustIssuer={props.onTrustIssuer}
          />
          </div>
        )}
      </div>
    </section>
  );
}
