import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { MemberAdminInfo, RoleInfo } from "../../types";
import { BadgeAwardsList } from "./BadgeAwardsList";
import { BadgeCatalogue } from "./BadgeCatalogue";
import type { BadgeCatalogueActions } from "./BadgeCatalogueActions";
import { LegacyBadgeGrant } from "./LegacyBadgeGrant";
import { CrestEditor, type CrestEditorActions } from "./CrestEditor";

export interface BadgesSectionActions {
  /** Present only on hubs advertising `badges.catalogue`. */
  badgeCatalogue?: BadgeCatalogueActions;
  /** The one-off grant a hub without the catalogue keeps. `icon` is optional:
   *  desktop's Tauri command doesn't accept it yet. */
  grantUserBadge?: (subjectPubkey: string, label: string, description?: string, icon?: string) => Promise<void>;
  /** Present only on hubs advertising `hub.crest`, for badges.manage. */
  crest?: CrestEditorActions;
}

interface Props {
  actions: BadgesSectionActions;
  members: MemberAdminInfo[];
  listRoles?: () => Promise<RoleInfo[]>;
  initialTab?: Tab;
}

export type BadgesTab = Tab;
type Tab = "catalogue" | "awarded" | "crest";

/** Hub settings > Badges: what the hub can award and who holds what. A badge
 *  never opens a door, so none of this touches admission. */
export function BadgesSection({ actions, members, listRoles, initialTab }: Props) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>(initialTab ?? "catalogue");
  const [count, setCount] = useState<number | null>(null);
  const [awarded, setAwarded] = useState<number | null>(null);
  const catalogue = actions.badgeCatalogue;

  const tabs: { id: Tab; label: string }[] = [
    { id: "catalogue", label: count === null ? t("hub.admin.badges.tab.catalogue_plain") : t("hub.admin.badges.tab.catalogue", { count }) },
    { id: "awarded", label: awarded === null ? t("hub.admin.badges.tab.awarded_plain") : t("hub.admin.badges.tab.awarded", { count: awarded }) },
    ...(actions.crest ? [{ id: "crest" as const, label: t("hub.admin.crest.tab") }] : []),
  ];

  return (
    <section>
      <h1>{t("hub.admin.badges.title")}</h1>
      <p className="muted">{t("hub.admin.badges.intro")}</p>
      {catalogue ? (
        <>
          <div className="profile-tabs" role="tablist" aria-label={t("hub.admin.badges.title")}>
            {tabs.map((x) => (
              <button
                key={x.id}
                type="button"
                role="tab"
                aria-selected={tab === x.id}
                className={`profile-tab${tab === x.id ? " active" : ""}`}
                onClick={() => setTab(x.id)}
              >
                {x.label}
              </button>
            ))}
          </div>
          <div role="tabpanel" hidden={tab !== "catalogue"}>
            <BadgeCatalogue
              actions={catalogue}
              members={members}
              listRoles={listRoles}
              onCount={setCount}
              onAwarded={setAwarded}
            />
          </div>
          {tab === "awarded" && <BadgeAwardsList actions={catalogue} members={members} />}
          {tab === "crest" && actions.crest && <CrestEditor actions={actions.crest} listBadges={catalogue.listBadgeDefs} />}
        </>
      ) : actions.grantUserBadge ? (
        <LegacyBadgeGrant grant={actions.grantUserBadge} />
      ) : (
        <p className="muted">{t("hub.admin.badges.unsupported")}</p>
      )}
    </section>
  );
}
