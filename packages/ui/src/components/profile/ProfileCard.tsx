import { useTranslation } from "react-i18next";
import { Avatar } from "../Avatar";
import { EditIcon } from "../Icons";
import type { FavoriteHub, Hub, MyCertification } from "../../types";
import { profileBannerStyle } from "../../utils/identityColor";
import { InlineField } from "./InlineField";
import { ProfileBadges, type CardHubBadge } from "./ProfileBadges";
import { ProfileBirthday } from "./ProfileBirthday";
import { ProfileCoverControls } from "./ProfileCover";
import { ProfileCrestPicker } from "./ProfileCrestPicker";
import { ProfileHubs } from "./ProfileHubs";
import type { CrestDraft } from "./useCrestDraft";
import type { Draft } from "./profileDraft";
import { toggleId } from "./hubBadges";

const BIO_MAX = 500;
const PRONOUNS_MAX = 40;
const STATUS_MAX = 140;
const ACTIVITIES_MAX = 500;

interface Props {
  accountId: string;
  draft: Draft;
  update: (patch: Partial<Draft>) => void;
  clean: boolean;
  onEditAvatar: () => void;
  /** Crest, badges and hubs: only where the account has hubs to draw them from. */
  extras?: {
    hubs: Hub[];
    crest: CrestDraft | null;
    publicKey: string | null;
    listCertifications: (pubkey: string) => Promise<MyCertification[]>;
    hiddenBadges: Set<string>;
    onToggleBadge: (signature: string) => void;
    hubBadges: CardHubBadge[];
    /** `earnedBadgeKey`s of the hub badges that are also portfolio certificates. */
    earnedKeys: ReadonlySet<string>;
  };
}

/** The member card drawn as others see it, every part editable in place. */
export function ProfileCard({ accountId, draft, update, clean, onEditAvatar, extras }: Props) {
  const { t } = useTranslation();
  const banner = profileBannerStyle({ pubkey: accountId, cover: draft.cover, accentColor: draft.accent_color });
  const onHubs = (favorite_hubs: FavoriteHub[], show_hubs: boolean) => update({ favorite_hubs, show_hubs });

  return (
    <div className="pc-card">
      <div className={`pc-cover${clean ? "" : " editing"}`} style={banner}>
        {!clean && (
          <ProfileCoverControls
            accent={draft.accent_color}
            hasImage={!!draft.cover}
            onAccent={(accent_color) => update({ accent_color, cover: null })}
            onImage={(cover) => update({ cover })}
          />
        )}
      </div>
      <div className="pc-body">
        <div className="pc-top">
          <span className="pc-avatar">
            <Avatar src={draft.avatar} name={draft.display_name} pubkey={accountId} size={76} />
            {!clean && (
              <button type="button" className="pc-avatar-pen" onClick={onEditAvatar} aria-label={t("profile.avatar_chooser.change_avatar")} title={t("profile.avatar_chooser.change_avatar")}>
                <EditIcon size={12} />
              </button>
            )}
          </span>
          {(!clean || draft.status_message) && (
            <span className="pc-status">
              <InlineField
                value={draft.status_message}
                onChange={(v) => update({ status_message: v })}
                placeholder={t("settings.profile.fields.status_placeholder")}
                ariaLabel={t("settings.profile.fields.status_label")}
                maxLength={STATUS_MAX}
                emoji
                clean={clean}
              />
            </span>
          )}
        </div>

        <div className="pc-identity">
          <div className="pc-name-row">
            <span className="pc-name" style={draft.name_color ? { color: draft.name_color } : undefined}>
              <InlineField
                id="profile-editor-name"
                value={draft.display_name}
                onChange={(v) => update({ display_name: v })}
                placeholder={t("settings.profile.default.name_placeholder")}
                ariaLabel={t("settings.profile.default.name_placeholder")}
                clean={clean}
              />
            </span>
            {!clean && (
              <input
                type="color"
                className="pc-name-color"
                value={draft.name_color ?? "#7dd3c8"}
                onChange={(e) => update({ name_color: e.target.value })}
                aria-label={t("settings.profile.banner.name_color_label")}
                title={t("settings.profile.banner.name_color_label")}
              />
            )}
            {!clean && (
              <button type="button" className="pc-link" disabled={!draft.name_color} title={t("settings.profile.card.name_color_reset_hint")} onClick={() => update({ name_color: null })}>
                {t("settings.profile.card.name_color_reset")}
              </button>
            )}
            {extras?.crest && <ProfileCrestPicker crest={extras.crest} clean={clean} />}
          </div>
          <span className="muted pc-meta">
            <InlineField
              value={draft.pronouns}
              onChange={(v) => update({ pronouns: v })}
              placeholder={t("settings.profile.fields.pronouns_placeholder")}
              ariaLabel={t("settings.profile.fields.pronouns_label")}
              maxLength={PRONOUNS_MAX}
              clean={clean}
            />
            {(!clean || (draft.pronouns && draft.birthday)) && <span> · </span>}
            <ProfileBirthday value={draft.birthday} onChange={(birthday) => update({ birthday })} clean={clean} />
          </span>
        </div>

        {(!clean || draft.bio) && (
          <div className="pc-block">
            <span className="pc-label">{t("settings.profile.fields.bio_label")}</span>
            <InlineField
              value={draft.bio}
              onChange={(v) => update({ bio: v })}
              placeholder={t("settings.profile.fields.bio_placeholder")}
              ariaLabel={t("settings.profile.fields.bio_label")}
              maxLength={BIO_MAX}
              multiline
              emoji
              clean={clean}
            />
          </div>
        )}

        {(!clean || draft.activities) && (
          <div className="pc-block">
            <span className="pc-label">{t("settings.profile.card.doing")}</span>
            <InlineField
              value={draft.activities}
              onChange={(v) => update({ activities: v })}
              placeholder={t("settings.profile.fields.activities_placeholder")}
              ariaLabel={t("settings.profile.card.doing")}
              maxLength={ACTIVITIES_MAX}
              multiline
              emoji
              clean={clean}
            />
          </div>
        )}

        {extras && (
          <>
            <ProfileBadges
              label={t("user.profile.badges")}
              publicKey={extras.publicKey}
              listCertifications={extras.listCertifications}
              hubs={extras.hubs}
              hidden={extras.hiddenBadges}
              onToggle={extras.onToggleBadge}
              hubBadges={extras.hubBadges}
              earnedKeys={extras.earnedKeys}
              hubHidden={draft.hidden_badges}
              onToggleHubBadge={(id) => update({ hidden_badges: toggleId(draft.hidden_badges, id) })}
              clean={clean}
            />
            <ProfileHubs label={t("settings.profile.tabs.hubs")} hubs={extras.hubs} favorites={draft.favorite_hubs} show={draft.show_hubs} onChange={onHubs} clean={clean} />
          </>
        )}
      </div>
    </div>
  );
}
