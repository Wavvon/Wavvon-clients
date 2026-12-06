import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LANGUAGES } from "@wavvon/i18n";
import { loadTheme, type ThemePackage } from "../../themes/theme";
import { useBlobUrl } from "../../themes/useBlobUrl";
import { loadLangPack } from "../../languages/langPack";
import type { HubLanguagesInfo } from "../../languages/hubLanguages";
import { useDraftSection } from "../settings/SettingsDraft";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { LockedGroup } from "../settings/LockedGroup";

/** The hub default theme (`hub.theme`, themes.md §4). */
export interface HubThemeActions {
  /** The current package, or null when the hub has none. */
  fetchCurrent: () => Promise<Uint8Array | null>;
  /** Stores a package; the hub validates it again and refuses what the client would. */
  upload: (bytes: Uint8Array) => Promise<void>;
  remove: () => Promise<void>;
  /** When the current theme was uploaded (RFC 3339), on a hub advertising
   *  `hub.theme.uploadedat`; absent elsewhere, and the date is not shown. */
  uploadedAt?: () => Promise<string | null>;
}

/** The hub's language packs and default language (`hub.languages`,
 *  language-packs.md §3). Owner only. */
export interface HubLanguagesActions {
  list: () => Promise<HubLanguagesInfo>;
  /** Stores a package; a pack with the same code is replaced. */
  upload: (bytes: Uint8Array) => Promise<void>;
  remove: (sha256: string) => Promise<void>;
  setDefault: (code: string | null) => Promise<void>;
}

/** The file extension of a theme package, after the theme's own name: the hub keeps no file name. */
export const THEME_EXTENSION = ".wavvontheme";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function ThemeCard({ actions }: { actions: HubThemeActions }) {
  const { t, i18n } = useTranslation();
  const [current, setCurrent] = useState<ThemePackage | null | undefined>(undefined);
  const [uploadedAt, setUploadedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function refresh() {
    const bytes = await actions.fetchCurrent();
    setCurrent(bytes ? loadTheme(bytes) : null);
    setUploadedAt(bytes && actions.uploadedAt ? await actions.uploadedAt().catch(() => null) : null);
  }

  useEffect(() => {
    refresh().catch((e) => setError(message(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions]);

  const previewPath = current?.manifest.preview;
  const previewUrl = useBlobUrl(previewPath ? current?.files[previewPath] : undefined, previewPath);
  const colors = current?.manifest.colors.dark ?? current?.manifest.colors.light ?? {};

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(message(e) || t("settings.theme.invalid"));
    } finally {
      setBusy(false);
    }
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void run(async () => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      // The same check the hub runs, so a broken package is named here.
      loadTheme(bytes);
      await actions.upload(bytes);
    });
  }

  const uploaded = uploadedAt ? new Date(uploadedAt) : null;
  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("hub.admin.look.theme_section")}</h2>
      <SettingsCard>
        <SettingsListRow title={t("hub.admin.look.theme")} description={t("hub.admin.look.theme_hint")}>
          <span
            className="htl-tile"
            aria-hidden="true"
            style={previewUrl ? { backgroundImage: `url("${previewUrl}")` } : current ? { background: colors["--bg"] ?? "var(--bg)" } : undefined}
          />
        </SettingsListRow>
        {current === undefined && !error && <SettingsListRow title={t("hub.admin.theme.loading")} />}
        {current === null && (
          <SettingsListRow title={t("hub.admin.theme.none")}>
            <button type="button" className="btn-small" disabled={busy} onClick={() => fileRef.current?.click()}>{t("hub.admin.theme.upload")}</button>
          </SettingsListRow>
        )}
        {current && (
          <SettingsListRow
            title={`${current.manifest.name}${THEME_EXTENSION}`}
            description={uploaded && !Number.isNaN(uploaded.getTime()) ? t("hub.admin.look.uploaded", { date: uploaded.toLocaleDateString(i18n.language, { day: "numeric", month: "long" }) }) : undefined}
          >
            <button type="button" className="btn-small" disabled={busy} onClick={() => fileRef.current?.click()}>{t("hub.admin.theme.replace")}</button>
            <button type="button" className="btn-small danger" disabled={busy} onClick={() => void run(actions.remove)}>{t("hub.admin.theme.remove")}</button>
          </SettingsListRow>
        )}
      </SettingsCard>
      {error && <p role="alert" className="error-text">{error}</p>}
      <input ref={fileRef} type="file" accept=".wavvontheme,application/zip" hidden onChange={onFile} aria-label={t("hub.admin.theme.upload")} />
    </div>
  );
}

function LanguagesCard({ actions }: { actions: HubLanguagesActions }) {
  const { t } = useTranslation();
  const [info, setInfo] = useState<HubLanguagesInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // The default language is part of the page's draft; packs upload and go at once.
  const [defaultDraft, setDefaultDraft] = useState<string | null | undefined>(undefined);
  const savedDefault = info?.default ?? null;
  useDraftSection(
    "hub-languages",
    defaultDraft !== undefined && defaultDraft !== savedDefault,
    async () => {
      await actions.setDefault(defaultDraft ?? null);
      setInfo(await actions.list());
      setDefaultDraft(undefined);
    },
    () => setDefaultDraft(undefined),
  );

  useEffect(() => {
    actions.list().then(setInfo).catch((e) => setError(message(e)));
  }, [actions]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setInfo(await actions.list());
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void run(async () => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      // The client's own envelope check, so a broken pack is named here.
      loadLangPack(bytes);
      await actions.upload(bytes);
    });
  }

  const codes = [
    ...LANGUAGES.map((l) => ({ code: l.id, label: l.label })),
    ...(info?.packs ?? []).filter((p) => !LANGUAGES.some((l) => l.id === p.code)).map((p) => ({ code: p.code, label: p.name })),
  ];

  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("hub.admin.look.language_section")}</h2>
      <SettingsCard>
        <SettingsListRow title={t("hub.admin.look.default_language")} description={t("hub.admin.look.default_language_hint")}>
          <select
            aria-label={t("hub.admin.look.default_language")}
            value={(defaultDraft === undefined ? savedDefault : defaultDraft) ?? ""}
            disabled={busy || !info}
            onChange={(e) => setDefaultDraft(e.target.value || null)}
          >
            <option value="">{t("hub.admin.languages.default_none")}</option>
            {codes.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
          </select>
        </SettingsListRow>
        {info?.packs.map((p) => (
          <SettingsListRow key={p.sha256} title={p.name} description={t("hub.admin.look.pack_uploaded")}>
            <button type="button" className="btn-small" disabled={busy} onClick={() => void run(() => actions.remove(p.sha256))}>
              {t("hub.admin.languages.remove")}
            </button>
          </SettingsListRow>
        ))}
        <div className="vs-row">
          <button type="button" className="btn-small" disabled={busy || !info} onClick={() => fileRef.current?.click()}>
            {t("hub.admin.look.upload_pack")}
          </button>
        </div>
      </SettingsCard>
      {error && <p role="alert" className="error-text">{error}</p>}
      <input ref={fileRef} type="file" accept=".wavvonlang,application/zip" hidden onChange={onFile} aria-label={t("hub.admin.look.upload_pack")} />
    </div>
  );
}

/** H-TemaLingue: the theme and the app language the hub offers whoever comes in. */
export function HubThemeLanguagesPage({ theme, themeReason, languages, languagesReason }: {
  theme?: HubThemeActions;
  /** Why there is no `theme`; the card is then shown greyed with it. */
  themeReason?: string;
  languages?: HubLanguagesActions;
  /** Why there is no `languages`; the card is then shown greyed with it. */
  languagesReason?: string;
}) {
  const { t } = useTranslation();
  return (
    <section>
      <h1>{t("settings.menu.hub.theme")}</h1>
      <p className="st-lead">{t("hub.admin.look.lead")}</p>
      {theme
        ? <ThemeCard actions={theme} />
        : <LockedGroup title={t("hub.admin.look.theme_section")} reason={themeReason ?? ""} />}
      {languages
        ? <LanguagesCard actions={languages} />
        : <LockedGroup title={t("hub.admin.look.language_section")} reason={languagesReason ?? ""} />}
    </section>
  );
}
