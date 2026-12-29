import { Avatar } from "../Avatar";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { landingBackdrop } from "../layout/OnboardingFrame";
import { MessageDisclosureLine } from "../MessageDisclosureLine";
import { EditIcon } from "../Icons";
import { EmojiPicker } from "../content/EmojiPicker";
import { InlineField } from "../profile/InlineField";
import { useDraftSection } from "../settings/SettingsDraft";
import { Switch } from "../settings/Switch";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { CrestMark } from "../users/CrestMark";
import { fileToDataUrl } from "../../utils/imageFile";
import { createdMonth } from "../../utils/hubCard";
import { LanguagePicker } from "./LanguagePicker";
import type { MessageDisclosure } from "../../utils/messageDisclosure";
import type { CrestEditorActions, OwnCrest } from "./CrestEditor";
import type { ServerTagsSectionActions } from "./OtherHubsPage";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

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
    /** Unix seconds; null on a hub without `hub.createdat`. */
    createdAt?: number | null;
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

interface Look {
  imageUrl: string | null;
  colors: [string, string] | null;
  languages: string[];
  tags: string[];
  tagEmoji: Record<string, string>;
  showJoin: boolean;
  nsfw: boolean;
}

const EMPTY: Look = { imageUrl: null, colors: null, languages: [], tags: [], tagEmoji: {}, showJoin: true, nsfw: false };

interface Props {
  name: string;
  description: string;
  icon: string;
  /** Seeds the fallback tile, so it matches the hub's icon everywhere else. */
  hubId?: string;
  onNameChange: (v: string) => void;
  onDescriptionChange: (v: string) => void;
  onIconChange: (dataUrl: string) => void;
  actions: InviteLandingActions;
  tagsActions: Pick<ServerTagsSectionActions, "getDiscoveryTags" | "setDiscoveryTags">;
  /** The hub's crest: its levels on the card and the join button. Absent without `hub.crest` or `badges.manage`. */
  crest?: CrestEditorActions;
  onOpenCrest?: () => void;
  /** The hub advertises `hub.tagemoji`: each tag may carry an emoji. */
  tagEmoji?: boolean;
  /** The hub address, for the verified mark beside the name as a visitor sees it. */
  hubUrl?: string;
}

/** H-Scheda: the hub card a stranger sees, edited in place. */
export function HubCardPage({ name, description, icon, hubId, onNameChange, onDescriptionChange, onIconChange, actions, tagsActions, crest, onOpenCrest, tagEmoji = false, hubUrl }: Props) {
  const { t, i18n } = useTranslation();
  const [look, setLook] = useState<Look>(EMPTY);
  const [saved, setSaved] = useState<Look>(EMPTY);
  // Until the hub answers, the look controls are disabled: an edit made
  // earlier would be overwritten by the load (Wavvon-clients#769).
  const [loaded, setLoaded] = useState(false);
  const [counts, setCounts] = useState<{ members: number | null; online: number | null }>({ members: null, online: null });
  const [disclosures, setDisclosures] = useState<MessageDisclosure[]>([]);
  const [ownCrest, setOwnCrest] = useState<OwnCrest | null>(null);
  const [bgOpen, setBgOpen] = useState(false);
  const [tagEdit, setTagEdit] = useState("");
  const [imageError, setImageError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [createdAt, setCreatedAt] = useState<number | null>(null);
  const bgRef = useRef<HTMLDivElement>(null);
  const iconInput = useRef<HTMLInputElement>(null);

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
          tagEmoji: tags?.emoji ?? {},
          showJoin: c?.show_join_button ?? true,
          nsfw: tags?.nsfw ?? false,
        };
        setLook(next);
        setSaved(next);
        setCounts({ members: l.memberCountApprox ?? null, online: l.onlineCount ?? null });
        setCreatedAt(l.createdAt ?? null);
        setDisclosures(l.disclosures ?? []);
        setOwnCrest(c ?? null);
        setLoadError(null);
        setLoaded(true);
      },
      (e) => { if (live) setLoadError(errorText(e)); },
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

  useDraftSection(
    "hub-card",
    loaded ? (Object.keys(look) as (keyof Look)[]).filter(changed).length : 0,
    async () => {
      try {
        if (changed("imageUrl")) await actions.saveImage(look.imageUrl ?? "");
        if (changed("colors")) await actions.saveColors(look.colors);
        if (changed("languages")) await actions.saveLanguages(look.languages);
        if (changed("tags") || changed("nsfw") || (tagEmoji && changed("tagEmoji"))) {
          await tagsActions.setDiscoveryTags(look.tags, look.nsfw, tagEmoji ? look.tagEmoji : undefined);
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
        throw new Error(t("hub.admin.landing.save_failed", { error: errorText(e) }));
      }
      setSaved(look);
    },
    () => {
      setLook(saved);
      setTagEdit("");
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

  function setEmoji(tag: string, emoji: string) {
    const next = { ...look.tagEmoji };
    if (emoji) next[tag] = emoji;
    else delete next[tag];
    set({ tagEmoji: next });
  }

  function removeTag(tag: string) {
    const next = { ...look.tagEmoji };
    delete next[tag];
    set({ tags: look.tags.filter((x) => x !== tag), tagEmoji: next });
  }

  // A click on a row's free space, after its last chip, starts typing there.
  function focusRowInput(e: React.MouseEvent<HTMLFieldSetElement>) {
    if (e.target === e.currentTarget) e.currentTarget.querySelector<HTMLInputElement>("input.hce-chip-input")?.focus();
  }

  function commitTag() {
    const tag = tagEdit.trim().replace(/^#+/, "");
    if (tag && !look.tags.includes(tag)) set({ tags: [...look.tags, tag] });
    setTagEdit("");
  }

  const backdrop = landingBackdrop(look.imageUrl, look.colors) ?? landingBackdrop(null, DEFAULT_COLORS);
  const top = ownCrest?.enabled ? ownCrest.levels[ownCrest.levels.length - 1] : undefined;
  const countParts = [
    counts.online === null ? null : (
      <span key="online" className="hubcard-count"><i className="hubcard-dot online" aria-hidden="true" />{t("hub.admin.card.online", { count: counts.online })}</span>
    ),
    counts.members === null ? null : (
      <span key="members" className="hubcard-count">
        <i className="hubcard-dot" aria-hidden="true" />
        {counts.members === 0 ? t("hub.admin.card.members_few") : t("hub.admin.card.members", { count: counts.members })}
      </span>
    ),
  ].filter((c) => c !== null);

  return (
    <section>
      <h1>{t("settings.menu.hub.card")}</h1>
      <p className="st-lead">{t("hub.admin.card.lead")}</p>
      {loadError && <p role="alert" className="error-text">{hubErrorText(loadError)}</p>}

      <div className="hce-card" role="group" aria-label={t("hub.admin.landing.preview_aria")}>
        <div className="hce-banner" style={backdrop} ref={bgRef}>
          <button type="button" className="hce-pen" aria-label={t("hub.admin.card.change_background")} title={t("hub.admin.card.change_background")} aria-expanded={bgOpen} disabled={!loaded} onClick={() => setBgOpen((v) => !v)}>
            <EditIcon size={14} />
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
            <span className="hce-icon">
              {icon ? <img src={icon} alt="" /> : <Avatar name={name} pubkey={hubId} size={64} />}
            </span>
            <button type="button" className="hce-pen hce-pen-corner" aria-label={t("hub.admin.card.change_icon")} title={t("hub.admin.card.change_icon")} onClick={() => iconInput.current?.click()}>
              <EditIcon size={14} />
            </button>
            <input ref={iconInput} type="file" accept="image/*" hidden onChange={(e) => { void pickImage(e.target.files?.[0], 128, 128, onIconChange); e.target.value = ""; }} />
          </div>
          {imageError && <p role="alert" className="error-text">{hubErrorText(imageError)}</p>}
          <div className="hce-name">
            <InlineField value={name} onChange={onNameChange} placeholder={t("hub.admin.overview.state.unnamed")} ariaLabel={t("hub.admin.overview.name")} maxLength={64} />
            {hubUrl && <span className="hubcard-verified" title={t("hub_card.verified", { url: hubUrl })} aria-label={t("hub_card.verified", { url: hubUrl })}>✓</span>}
          </div>
          {(countParts.length > 0 || top) && (
            <span className="hce-counts">
              {countParts}
              {top && ownCrest && (
                <span className="hubcard-count">
                  <CrestMark
                    card={false}
                    crest={{
                      hub_url: "", hub_name: ownCrest.hub_name, level: top.level, level_name: top.name, kind: top.kind,
                      icon: top.icon ?? undefined, text: top.text ?? undefined, colors: top.colors, image_url: top.image_url ?? undefined,
                      alt: top.alt ?? undefined, verified: true,
                    }}
                  />
                  {t("hub.admin.card.levels", { count: ownCrest.levels.length })}
                </span>
              )}
            </span>
          )}
          {createdAt !== null && <p className="hubcard-created">{t("hub_card.created", { date: createdMonth(createdAt, i18n.language) })}</p>}
          <div className="hce-desc">
            <InlineField value={description} onChange={onDescriptionChange} placeholder={t("hub.admin.overview.description")} ariaLabel={t("hub.admin.overview.description")} multiline />
          </div>
          <fieldset className="hce-chips vs-fieldset" disabled={!loaded} onClick={focusRowInput}>
            <LanguagePicker value={look.languages} onChange={(languages) => set({ languages })} />
          </fieldset>
          <fieldset className="hce-chips vs-fieldset" disabled={!loaded} onClick={focusRowInput}>
            {look.tags.map((tag) => {
              const emoji = look.tagEmoji[tag];
              return (
                <span key={tag} className="hce-chip">
                  {tagEmoji && (
                    <>
                      <EmojiPicker
                        unicodeOnly
                        buttonClassName="hce-chip-emoji"
                        triggerLabel={t("hub.admin.card.tag_emoji", { tag })}
                        triggerContent={emoji ?? <span className="hce-chip-emoji-empty" aria-hidden="true">🙂</span>}
                        onPick={(e) => setEmoji(tag, e)}
                      />
                      {emoji && (
                        <button type="button" className="hce-chip-x hce-chip-reveal" title={t("hub.admin.card.tag_emoji_clear", { tag })} aria-label={t("hub.admin.card.tag_emoji_clear", { tag })} onClick={() => setEmoji(tag, "")}>
                          ⌫
                        </button>
                      )}
                    </>
                  )}
                  {emoji ? tag : `#${tag}`}
                  <button type="button" className="hce-chip-x" title={t("hub.admin.card.remove_tag", { tag })} aria-label={t("hub.admin.card.remove_tag", { tag })} onClick={() => removeTag(tag)}>
                    ×
                  </button>
                </span>
              );
            })}
            <input
              type="text"
              className="hce-chip-input"
              value={tagEdit}
              maxLength={32}
              placeholder={look.tags.length === 0 ? t("hub.admin.landing.tags") : ""}
              onChange={(e) => setTagEdit(e.target.value)}
              onBlur={commitTag}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitTag();
                if (e.key === "Escape") { e.stopPropagation(); setTagEdit(""); e.currentTarget.blur(); }
              }}
              aria-label={t("hub.admin.landing.tags")}
            />
          </fieldset>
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
              disabled={!loaded}
              onChange={(e) => set({ showJoin: e.target.value === "join" })}
            >
              <option value="join">{t("hub.admin.card.join")}</option>
              <option value="none">{t("hub.admin.card.button_none")}</option>
            </select>
          </SettingsListRow>
        )}
        <SettingsListRow title={t("hub.admin.card.adult")} description={t("hub.admin.card.adult_hint")}>
          <Switch label={t("hub.admin.card.adult")} checked={look.nsfw} disabled={!loaded} onChange={(v) => set({ nsfw: v })} />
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
