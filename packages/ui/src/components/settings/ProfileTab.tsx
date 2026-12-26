import { useTranslation } from "react-i18next";
import type { Hub, PerAccountProps, ProfileAccountRef, ProfileEditorActions } from "../../types";
import { ProfileEditorSection } from "./ProfileEditorSection";
import type { CrestChoiceActions } from "../profile/useCrestDraft";

interface Props extends PerAccountProps<ProfileAccountRef> {
  hubs: Hub[];
  hubsReady?: boolean;
  awayHubs?: string[];
  publicKey: string | null;
  onHubProfileSaved?: (hubId: string) => void;
  actions: ProfileEditorActions;
  /** Which hub's crest to wear (hub-crest.md); active account only. */
  crest?: CrestChoiceActions;
}

// Who the selected account is: one card, drawn as others see it and edited in
// place, over the default profile and each joined hub. Whose profile this is
// comes from the account picker in the settings shell.
export function ProfileTab(props: Props) {
  const { t } = useTranslation();
  const managingIsActive = props.managing?.id === props.activeId;

  return (
    <section>
      <h1>{t("settings.tabs.profile")}</h1>
      <p>{t("settings.profile.subtitle")}</p>
      {props.managing && (
        <ProfileEditorSection
          hubs={props.hubs}
          hubsReady={props.hubsReady}
          awayHubs={props.awayHubs}
          account={props.managing}
          isActive={managingIsActive}
          publicKey={props.publicKey}
          onHubProfileSaved={props.onHubProfileSaved}
          actions={props.actions}
          crest={props.crest}
        />
      )}
    </section>
  );
}
