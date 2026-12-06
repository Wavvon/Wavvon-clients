import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { landingBackdrop } from "../layout/OnboardingFrame";
import { MessageDisclosureLine } from "../MessageDisclosureLine";
import { InlineField } from "../profile/InlineField";
import { EditIcon } from "../Icons";
import { useDraftSection } from "../settings/SettingsDraft";
import { Switch } from "../settings/Switch";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { CrestMark } from "../users/CrestMark";
import { fileToDataUrl } from "../../utils/imageFile";
import { languageName } from "../../utils/hubCard";
import type { MessageDisclosure } from "../../utils/messageDisclosure";
import type { CrestEditorActions, OwnCrest } from "./CrestEditor";
import type { ServerTagsSectionActions } from "./OtherHubsPage";

export interface InviteLandingActions {
  /** The card as the hub serves it; `imageUrl` is absolute, so the preview can load it. */
  load: () => Promise<{
    imageUrl: string | null;
    colors: [string, string] | null;
    languages: string[];
    /** The saved description, which the directory lists. */
    description: string | null;
    /** `member_count_approx` of the public crest: rounded down to ten. */
    memberCountApprox?: number | null;
    onlineCount?: number | null;
    /** Null when the hub does not advertise `webhooks.disclosure`. */
    disclosures?: MessageDisclosure[] | null;
  }>;
  /** A `data:` URL, or "" to remove the image. */
  saveImage: (dataUrl: string) => Promise<void>;
  /** Two `#rrggbb` colours, or null to remove them. */
  saveColors: (colors: [string, string] | null) => Promise<void>;
  /** Up to five language codes, such as "it" or "pt-BR". */
  saveLanguages: (codes: string[]) => Promise<void>;
}

const DEFAULT_COLORS: [string, string] = ["#1e3a8a", "#0ea5e9"];
const MAX_LANGUAGES = 5;

interface Look {
  imageUrl: string | null;
  colors: [string, string] | null;
  languages: string[];
  tags: string[];
  showJoin: boolean;
  nsfw: boolean;
}

const EMPTY: Look = { imageUrl: null, colors: null, languages: [], tags: [], showJoin: true, nsfw: false };
const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

interface Props {
  name: string;
  description: string;
  icon: string;
  onNameChange: (v: string) => void;
  onDescriptionChange: (v: string) => void;
  onIconChange: (dataUrl: string) => void;
  actions: InviteLandingActions;
  tagsActions: Pick<ServerTagsSectionActions, "getDiscoveryTags" | "setDiscoveryTags">;
  /** The hub's crest: its levels on the card and the join button. Absent without `hub.crest` or `badges.manage`. */
  crest?: CrestEditorActions;
  onOpenCrest?: () => void;
}

/** H-Scheda: the hub card a stranger sees, edited in place. */
export function HubCardPage({ name, description, icon, onNameChange, onDescriptionChange, onIconChange, actions, tagsActions, crest, onOpenCrest }: Props) {
  const { t, i18n } = useTranslation();
  const [look, setLook] = useState<Look>(EMPTY);
  const [saved, setSaved] = useState<Look>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [counts, setCounts] = useState<{ members: number | null; online: number | null }>({ members: null, online: null });
  const [disclosures, setDisclosures] = useState<MessageDisclosure[]>([]);
  const [ownCrest, setOwnCrest] = useState<OwnCrest | null>(null);
  const [bgOpen, setBgOpen] = useState(false);
  const [langEdit, setLangEdit] = useState<string | null>(null);
  const [tagEdit, setTagEdit] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const bgRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    Promise.all([actions.load(), tagsActions.getDiscoveryTags().catch(() => null), crest?.get().catch(() => null)]).then(
      ([l, tags, c]) => {
        if (!live) return;
        const next: Look = {
          imageUrl: l.imageUrl,
          colors: l.colors,
          languages: l.languages,
          tags: tags?.self_tags ?? [],
          showJoin: c?.show_join_button ?? true,
          nsfw: tags?.nsfw ?? false,
        };
        setLook(next);
        setSaved(next);
        setCounts({ members: l.memberCountApprox ?? null, online: l.onlineCount ?? null });
        setDisclosures(l.disclosures ?? []);
        setOwnCrest(c ?? null);
        setLoaded(true);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [actions, tagsActions, crest]);

  useEffect(() => {
    if (!bgOpen) return;
    const away = (e: MouseEvent) => {
      if (!bgRef.current?.contains(e.target as Node)) setBgOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [bgOpen]);

  const set = (patch: Partial<Look>) => setLook((cur) => ({ ...cur, ...patch }));
  const changed = <K extends keyof Look>(k: K) => JSON.stringify(look[k]) !== JSON.stringify(saved[k]);
  const editedLanguages = langEdit === null ? look.languages : list(langEdit);
  const tooManyLanguages = editedLanguages.length > MAX_LANGUAGES;

  useDraftSection(
    "hub-card",
    loaded ? (Object.keys(look) as (keyof Look)[]).filter(changed).length : 0,
    async () => {
      if (tooManyLanguages) throw new Error(t("hub.admin.landing.languages_max", { max: MAX_LANGUAGES }));
      try {
        if (changed("imageUrl")) await actions.saveImage(look.imageUrl ?? "");
        if (changed("colors")) await actions.saveColors(look.colors);
        if (changed("languages")) await actions.saveLanguages(look.languages);
        if (changed("tags") || changed("nsfw")) await tagsActions.setDiscoveryTags(look.tags, look.nsfw);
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
    () => {
      setLook(saved);
      setLangEdit(null);
      setTagEdit(null);
    },
  );

  async function pickImage(file: File | undefined, width: number, height: number, then: (url: string) => void) {
    if (!file) return;
    try {
      setImageError(null);
      then(await fileToDataUrl(file, width, height));
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      setImageError(code === "not_image" ? t("settings.profile.cover.error_not_image") : code === "too_large" ? t("settings.profile.cover.error_too_large") : t("settings.profile.cover.error_load_failed"));
    }
  }

  function changeColor(index: 0 | 1, value: string) {
    const next: [string, string] = [...(look.colors ?? DEFAULT_COLORS)];
    next[index] = value;
    set({ colors: next, imageUrl: null });
  }

  function commitLanguages() {
    if (langEdit === null) return;
    set({ languages: list(langEdit) });
    setLangEdit(null);
  }

  function commitTag() {
    const tag = (tagEdit ?? "").trim().replace(/^#+/, "");
    if (tag && !look.tags.includes(tag)) set({ tags: [...look.tags, tag] });
    setTagEdit(null);
  }

  const backdrop = landingBackdrop(look.imageUrl, look.colors) ?? landingBackdrop(null, DEFAULT_COLORS);
  const top = ownCrest?.enabled ? ownCrest.levels[ownCrest.levels.length - 1] : undefined;
  const countLine = [
    counts.members === null ? null : counts.members === 0 ? t("hub.admin.card.members_few") : t("hub.admin.card.members", { count: counts.members }),
    counts.online === null ? null : t("hub.admin.card.online", { count: counts.online }),
  ].filter((c): c is string => c !== null);

  return (
    <section>
      <h1>{t("settings.menu.hub.card")}</h1>
      <p className="st-lead">{t("hub.admin.card.lead")}</p>

      <div className="hce-card" role="group" aria-label={t("hub.admin.landing.preview_aria")}>
        <div className="hce-banner" style={backdrop} ref={bgRef}>
          <button type="button" className="hce-bg-button" aria-expanded={bgOpen} onClick={() => setBgOpen((v) => !v)}>
            {t("hub.admin.card.change_background")}
          </button>
          {bgOpen && (
            <div className="hce-bg-panel">
              <label className="btn-small">
                {t("hub.admin.landing.image_pick")}
                <input type="file" accept="image/*" hidden onChange={(e) => { void pickImage(e.target.files?.[0], 1280, 720, (url) => set({ imageUrl: url })); e.target.value = ""; }} />
              </label>
              <input type="color" value={(look.colors ?? DEFAULT_COLORS)[0]} onChange={(e) => changeColor(0, e.target.value)} aria-label={t("hub.admin.landing.color_first")} />
              <input type="color" value={(look.colors ?? DEFAULT_COLORS)[1]} onChange={(e) => changeColor(1, e.target.value)} aria-label={t("hub.admin.landing.color_second")} />
              <button type="button" className="btn-small" disabled={!look.imageUrl && !look.colors} onClick={() => set({ imageUrl: null, colors: null })}>
                {t("hub.admin.landing.colors_clear")}
              </button>
            </div>
          )}
        </div>
        <div className="hce-body">
          <div className="hce-iconrow">
            <span className="hce-icon">{icon ? <img src={icon} alt="" /> : <span aria-hidden="true">{name.trim().slice(0, 2).toUpperCase()}</span>}</span>
            <label className="st-link hce-icon-link">
              {t("hub.admin.card.change_icon")}
              <input type="file" accept="image/*" hidden onChange={(e) => { void pickImage(e.target.files?.[0], 128, 128, onIconChange); e.target.value = ""; }} />
            </label>
          </div>
          {imageError && <p role="alert" className="error-text">{imageError}</p>}
          <div className="hce-name">
            <InlineField value={name} onChange={onNameChange} placeholder={t("hub.admin.overview.state.unnamed")} ariaLabel={t("hub.admin.overview.name")} maxLength={64} />
          </div>
          <div className="hce-desc">
            <InlineField value={description} onChange={onDescriptionChange} placeholder={t("hub.admin.overview.description")} ariaLabel={t("hub.admin.overview.description")} multiline />
          </div>
          {(countLine.length > 0 || top) && (
            <span className="hce-counts">
              {countLine.join(" · ")}
              {top && ownCrest && (
                <>
                  {countLine.length > 0 && " · "}
                  <CrestMark
                    card={false}
                    crest={{
                      hub_url: "", hub_name: ownCrest.hub_name, level: top.level, level_name: top.name, kind: top.kind,
                      icon: top.icon ?? undefined, text: top.text ?? undefined, colors: top.colors, image_url: top.image_url ?? undefined,
                      alt: top.alt ?? undefined, verified: true,
                    }}
                  />{" "}
                  {t("hub.admin.card.levels", { count: ownCrest.levels.length })}
                </>
              )}
            </span>
          )}
          <div className="hce-chips">
            {langEdit === null ? (
              <>
                {look.languages.map((l) => <span key={l} className="hce-chip">{languageName(l, i18n.language)}</span>)}
                <button type="button" className="hce-edit-link" onClick={() => setLangEdit(look.languages.join(", "))}>
                  {t("hub.admin.card.spoken_languages")} <EditIcon size={11} />
                </button>
              </>
            ) : (
              <input
                type="text"
                autoFocus
                className="hce-chip-input"
                value={langEdit}
                onChange={(e) => setLangEdit(e.target.value)}
                onBlur={commitLanguages}
                onKeyDown={(e) => { if (e.key === "Enter") commitLanguages(); if (e.key === "Escape") setLangEdit(null); }}
                aria-label={t("hub.admin.landing.languages")}
                placeholder={t("hub.admin.landing.languages_placeholder")}
              />
            )}
          </div>
          {tooManyLanguages && <p className="error-text">{t("hub.admin.landing.languages_max", { max: MAX_LANGUAGES })}</p>}
          <div className="hce-chips">
            {look.tags.map((tag) => (
              <button
                key={tag}
                type="button"
                className="hce-chip"
                title={t("hub.admin.card.remove_tag", { tag })}
                aria-label={t("hub.admin.card.remove_tag", { tag })}
                onClick={() => set({ tags: look.tags.filter((x) => x !== tag) })}
              >
                #{tag}
              </button>
            ))}
            {tagEdit === null ? (
              <button type="button" className="st-link" onClick={() => setTagEdit("")}>{t("hub.admin.card.add_tag")}</button>
            ) : (
              <input
                type="text"
                autoFocus
                className="hce-chip-input"
                value={tagEdit}
                maxLength={32}
                onChange={(e) => setTagEdit(e.target.value)}
                onBlur={commitTag}
                onKeyDown={(e) => { if (e.key === "Enter") commitTag(); if (e.key === "Escape") setTagEdit(null); }}
                aria-label={t("hub.admin.landing.tags")}
              />
            )}
          </div>
          {disclosures.map((d, i) => <MessageDisclosureLine key={`${i}-${d.host}`} disclosure={d} />)}
          {look.showJoin && <span className="hce-join" aria-hidden="true">{t("hub.admin.card.join")}</span>}
        </div>
      </div>

      <SettingsCard className="vs-card-spaced hce-settings">
        {crest && (
          <SettingsListRow title={t("hub.admin.card.button")} description={t("hub.admin.card.button_hint")}>
            <select
              aria-label={t("hub.admin.card.button")}
              value={look.showJoin ? "join" : "none"}
              onChange={(e) => set({ showJoin: e.target.value === "join" })}
            >
              <option value="join">{t("hub.admin.card.join")}</option>
              <option value="none">{t("hub.admin.card.button_none")}</option>
            </select>
          </SettingsListRow>
        )}
        <SettingsListRow title={t("hub.admin.card.adult")} description={t("hub.admin.card.adult_hint")}>
          <Switch label={t("hub.admin.card.adult")} checked={look.nsfw} onChange={(v) => set({ nsfw: v })} />
        </SettingsListRow>
      </SettingsCard>

      {onOpenCrest && (
        <p className="hce-crest-note">
          {t("hub.admin.card.crest_note")}{" "}
          <button type="button" className="st-link" onClick={onOpenCrest}>{t("hub.admin.card.crest_link")}</button>
        </p>
      )}
    </section>
  );
}
