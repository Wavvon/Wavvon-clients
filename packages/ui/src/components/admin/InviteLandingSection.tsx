import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Avatar } from "../Avatar";
import { ImagePicker } from "../ImagePicker";
import { landingBackdrop } from "../layout/OnboardingFrame";
import { useDraftSection } from "../settings/SettingsDraft";
import { CrestMark } from "../users/CrestMark";
import type { CrestEditorActions, OwnCrest } from "./CrestEditor";
import type { ServerTagsSectionActions } from "./ServerTagsSection";

export interface InviteLandingActions {
  /** The current look; `imageUrl` is absolute, so the preview can load it. */
  load: () => Promise<{ imageUrl: string | null; colors: [string, string] | null; languages: string[] }>;
  /** A `data:` URL, or "" to remove the image. */
  saveImage: (dataUrl: string) => Promise<void>;
  /** Two `#rrggbb` colours, or null to remove them. */
  saveColors: (colors: [string, string] | null) => Promise<void>;
  /** Up to five language codes, such as "it" or "pt-BR". */
  saveLanguages: (codes: string[]) => Promise<void>;
}

const DEFAULT_COLORS: [string, string] = ["#2f6b2a", "#e8b33c"];
const MAX_LANGUAGES = 5;

interface Look {
  imageUrl: string | null;
  colors: [string, string] | null;
  languages: string;
  tags: string;
  showJoin: boolean;
}

const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

/**
 * General › Identity: the hub card (hub-crest.md) edited in place, on the
 * invite landing a stranger sees. Name, description and icon belong to the
 * page's own draft; background, languages, self-tags and the join button
 * are this section's, and all go out on Save.
 */
export function InviteLandingSection({
  name,
  description,
  onNameChange,
  onDescriptionChange,
  icon,
  onIconChange,
  memberCount,
  actions,
  tagsActions,
  crest,
  onOpenCrest,
}: {
  name: string;
  description: string;
  onNameChange: (v: string) => void;
  onDescriptionChange: (v: string) => void;
  icon: string;
  onIconChange: (dataUrl: string) => void;
  memberCount: number;
  actions: InviteLandingActions;
  tagsActions: Pick<ServerTagsSectionActions, "getDiscoveryTags" | "setDiscoveryTags">;
  /** The hub's crest, for the ladder and the join button; absent on a hub without one. */
  crest?: CrestEditorActions;
  onOpenCrest?: () => void;
}) {
  const { t } = useTranslation();
  const empty: Look = { imageUrl: null, colors: null, languages: "", tags: "", showJoin: true };
  const [look, setLook] = useState<Look>(empty);
  const [saved, setSaved] = useState<Look>(empty);
  const [ownCrest, setOwnCrest] = useState<OwnCrest | null>(null);
  const controlsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    Promise.all([actions.load(), tagsActions.getDiscoveryTags().catch(() => null), crest?.get().catch(() => null)]).then(
      ([l, tags, c]) => {
        if (!live) return;
        const next: Look = {
          imageUrl: l.imageUrl,
          colors: l.colors,
          languages: l.languages.join(", "),
          tags: tags?.self_tags.join(", ") ?? "",
          showJoin: c?.show_join_button ?? true,
        };
        setLook(next);
        setSaved(next);
        setOwnCrest(c ?? null);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [actions, tagsActions, crest]);

  const set = (patch: Partial<Look>) => setLook((cur) => ({ ...cur, ...patch }));
  const changed = <K extends keyof Look>(k: K) => JSON.stringify(look[k]) !== JSON.stringify(saved[k]);
  const tooManyLanguages = list(look.languages).length > MAX_LANGUAGES;

  useDraftSection(
    "invite-landing",
    (Object.keys(look) as (keyof Look)[]).some(changed),
    async () => {
      if (tooManyLanguages) throw new Error(t("hub.admin.landing.languages_max", { max: MAX_LANGUAGES }));
      try {
        if (changed("imageUrl")) await actions.saveImage(look.imageUrl ?? "");
        if (changed("colors")) await actions.saveColors(look.colors);
        if (changed("languages")) await actions.saveLanguages(list(look.languages));
        if (changed("tags")) {
          // The NSFW flag shares the route and is edited in Tags: keep what it holds now.
          const current = await tagsActions.getDiscoveryTags();
          await tagsActions.setDiscoveryTags(list(look.tags), current.nsfw);
        }
        if (changed("showJoin") && crest) {
          const c = await crest.get();
          await crest.save({
            enabled: c.enabled,
            badge_id: c.badge_id,
            show_join_button: look.showJoin,
            // An image level sent without its image keeps the stored one.
            levels: c.levels.map((l) =>
              l.kind === "editor"
                ? { level: l.level, kind: "editor", icon: l.icon ?? undefined, text: l.text ?? undefined, colors: l.colors }
                : { level: l.level, kind: "image", colors: [], alt: l.alt ?? undefined },
            ),
          });
        }
      } catch (e) {
        throw new Error(t("hub.admin.landing.save_failed", { error: e instanceof Error ? e.message : String(e) }));
      }
      setSaved(look);
    },
    () => setLook(saved),
  );

  function changeColor(index: 0 | 1, value: string) {
    const next: [string, string] = [...(look.colors ?? DEFAULT_COLORS)];
    next[index] = value;
    set({ colors: next });
  }

  const shown = look.colors ?? DEFAULT_COLORS;

  return (
    <div className="settings-section">
      <p className="muted" style={{ fontSize: "var(--text-sm)", marginTop: 0 }}>{t("hub.admin.landing.hint")}</p>
      <div className="invite-landing-preview" role="group" aria-label={t("hub.admin.landing.preview_aria")}>
        <div className="onboarding-side hub invite-landing-side" style={landingBackdrop(look.imageUrl, look.colors)}>
          <button
            type="button"
            className="invite-landing-edit-bg"
            onClick={() => controlsRef.current?.querySelector<HTMLElement>("button, input")?.focus()}
          >
            {t("hub.admin.landing.edit_background")}
          </button>
          <div className="onboarding-side-scrim">
            <p className="onboarding-mark">{t("onboarding.frame.invited")}</p>
            <div className="hubcard-head">
              <Avatar src={icon || undefined} name={name} size={40} />
              <input
                type="text"
                className="profile-inline-input invite-landing-name"
                value={name}
                onChange={(e) => onNameChange(e.target.value)}
                aria-label={t("hub.admin.overview.name")}
                placeholder={t("hub.admin.overview.state.unnamed")}
              />
            </div>
            <div className="invite-landing-icon">
              <ImagePicker
                onPick={onIconChange}
                onClear={() => onIconChange("")}
                hasValue={!!icon}
                buttonLabel={t("hub.admin.overview.icon_pick")}
              />
            </div>
            <textarea
              className="profile-inline-input invite-landing-description"
              rows={3}
              value={description}
              onChange={(e) => onDescriptionChange(e.target.value)}
              aria-label={t("hub.admin.overview.description")}
              placeholder={t("hub.admin.overview.description")}
            />
            <p className="hubcard-counts">{t("onboarding.frame.members", { count: memberCount })}</p>
            <input
              type="text"
              className="profile-inline-input"
              value={look.languages}
              onChange={(e) => set({ languages: e.target.value })}
              aria-label={t("hub.admin.landing.languages")}
              placeholder={t("hub.admin.landing.languages_placeholder")}
            />
            {tooManyLanguages && <p className="error-text">{t("hub.admin.landing.languages_max", { max: MAX_LANGUAGES })}</p>}
            <input
              type="text"
              className="profile-inline-input"
              value={look.tags}
              onChange={(e) => set({ tags: e.target.value })}
              aria-label={t("hub.admin.landing.tags")}
              placeholder={t("hub.admin.landing.tags_placeholder")}
            />
            {crest && (
              <div className="hubcard-ladder">
                {ownCrest?.levels.map((l) => (
                  <CrestMark
                    key={l.level}
                    card={false}
                    crest={{
                      hub_url: "", hub_name: ownCrest.hub_name, level: l.level, level_name: l.name, kind: l.kind,
                      icon: l.icon ?? undefined, text: l.text ?? undefined, colors: l.colors, image_url: l.image_url ?? undefined,
                      alt: l.alt ?? undefined, verified: true,
                    }}
                  />
                ))}
                {onOpenCrest && (
                  <button type="button" className="btn-small btn-secondary" onClick={onOpenCrest}>{t("hub.admin.landing.edit_crest")}</button>
                )}
              </div>
            )}
            {crest && (
              <label className="checkbox-label">
                <input type="checkbox" checked={look.showJoin} onChange={(e) => set({ showJoin: e.target.checked })} />
                {t("hub.admin.landing.show_join")}
              </label>
            )}
          </div>
        </div>
        <div className="invite-landing-next" aria-hidden="true">
          <span className="muted">{t("onboarding.frame.step", { step: 1, total: 3 })}</span>
          <span className="invite-landing-bar" />
          <span className="invite-landing-bar short" />
        </div>
      </div>

      <div ref={controlsRef} className="invite-landing-controls">
        <div>
          <div className="settings-label">{t("hub.admin.landing.background")}</div>
          <p className="muted" style={{ fontSize: "var(--text-sm)", margin: 0 }}>{t("hub.admin.landing.background_hint")}</p>
        </div>
        <div className="settings-row" style={{ gap: "var(--space-2)", flexWrap: "wrap", alignItems: "center" }}>
          <ImagePicker
            onPick={(url) => set({ imageUrl: url })}
            onClear={() => set({ imageUrl: null })}
            hasValue={!!look.imageUrl}
            buttonLabel={t("hub.admin.landing.image_pick")}
            width={1280}
            height={720}
            quality={0.82}
          />
          <input
            type="color"
            value={shown[0]}
            onChange={(e) => changeColor(0, e.target.value)}
            aria-label={t("hub.admin.landing.color_first")}
          />
          <input
            type="color"
            value={shown[1]}
            onChange={(e) => changeColor(1, e.target.value)}
            aria-label={t("hub.admin.landing.color_second")}
          />
          <button type="button" className="btn-small btn-secondary" onClick={() => set({ colors: null })} disabled={!look.colors}>
            {t("hub.admin.landing.colors_clear")}
          </button>
        </div>
      </div>
    </div>
  );
}
