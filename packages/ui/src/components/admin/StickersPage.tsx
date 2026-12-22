import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Sticker, StickerPack, StickerSettings } from "../../types";
import { parseHubError, stickerErrorKey, stickerSrc } from "../../utils/stickers";
import { ErrorRetry } from "../ErrorRetry";
import { useDraftSection } from "../settings/SettingsDraft";
import { SettingsListRow } from "../settings/SettingsListRow";
import { useSettingsSubpage } from "../settings/SettingsSubpage";
import { Switch } from "../settings/Switch";
import { LockedGroup } from "../settings/LockedGroup";
import { SettingsCard, SettingsCardRow } from "../settings/voice/SettingsCard";
import type { RolesSectionActions } from "./RolesSection";
import { StickerStorageSection, type StickerStorageActions } from "./StickerStorageSection";
import { PackView } from "./StickerPackPage";
import { hubErrorText } from "../../utils/hubErrorText";

export interface StickerPacksActions {
  listPacks: () => Promise<StickerPack[]>;
  createPack: (name: string) => Promise<StickerPack>;
  renamePack: (packId: string, name: string) => Promise<void>;
  deletePack: (packId: string) => Promise<void>;
  uploadSticker: (packId: string, name: string, file: File) => Promise<Sticker>;
  removeSticker: (packId: string, stickerId: string) => Promise<void>;
  /** `PATCH /stickers/packs/{pack}/stickers/{id}`, on hubs with `content.edit`. */
  renameSticker?: (packId: string, stickerId: string, name: string) => Promise<unknown>;
  /** `GET /stickers/limits`, on hubs with `content.edit`. */
  getLimits?: () => Promise<{ stickers_max_file_bytes: number }>;
}

export interface StickerSettingsActions {
  getSettings: () => Promise<StickerSettings>;
  saveSettings: (patch: Partial<StickerSettings>) => Promise<void>;
}

interface Props {
  hubUrl: string;
  /** `stickers.packs.manage`. */
  packs?: StickerPacksActions;
  /** `hub.settings`: the two switches and the limits. */
  settings?: StickerSettingsActions;
  /** `stickers.moderate`: the sticker archive. */
  storage?: StickerStorageActions;
  /** Why there are no `settings` / no `storage`: shown greyed in their place. */
  settingsReason?: string;
  storageReason?: string;
  /** The "members may use other hubs' stickers" switch edits @everyone;
   *  `canManageRoles` is the permission changing it needs. */
  rolesActions: Pick<RolesSectionActions, "listRoles" | "updateRole">;
  canManageRoles: boolean;
}

const EVERYONE = "builtin-everyone";
const EXTERNAL = "stickers.external";
const KB = 1024;
const MB = 1024 * 1024;

interface Field {
  key: Exclude<keyof StickerSettings, "stickers_export">;
  unit: number;
  min: number;
  max: number;
}

const FIELDS: Field[] = [
  { key: "stickers_max_file_bytes", unit: KB, min: 64, max: 4096 },
  { key: "stickers_per_pack", unit: 1, min: 1, max: 500 },
  { key: "sticker_packs_per_hub", unit: 1, min: 1, max: 200 },
  { key: "stickers_packs_cap_bytes", unit: MB, min: 16, max: 102400 },
  { key: "stickers_packs_warn_percent", unit: 1, min: 50, max: 99 },
  { key: "stickers_copies_cap_bytes", unit: MB, min: 64, max: 1048576 },
  { key: "stickers_orphan_gc_days", unit: 1, min: 1, max: 365 },
];

function limitsOf(s: StickerSettings): Record<string, string> {
  return Object.fromEntries(FIELDS.map((f) => [f.key, String(Math.round(s[f.key] / f.unit))]));
}

type View = { kind: "list" } | { kind: "pack"; id: string } | { kind: "limits" };

/** H-Sticker with its two second levels: one pack (H-Pacchetto) and "Limiti
 *  e archivio" (the sticker limits and the archive). The switches, the limits
 *  and every name are one draft, kept here so a back link does not drop it;
 *  creating and deleting a pack and adding or removing a sticker happen at once. */
export function StickersPage({ hubUrl, packs: packActions, settings: settingsActions, storage, settingsReason, storageReason, rolesActions, canManageRoles }: Props) {
  const { t } = useTranslation();
  const [view, setView] = useState<View>({ kind: "list" });
  const [packs, setPacks] = useState<StickerPack[] | null>(null);
  const [packsError, setPacksError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<StickerSettings | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [limitsDraft, setLimitsDraft] = useState<Record<string, string>>({});
  const [exportDraft, setExportDraft] = useState(false);
  const [external, setExternal] = useState<boolean | null>(null);
  const [externalDraft, setExternalDraft] = useState<boolean | null>(null);
  const [packNames, setPackNames] = useState<Record<string, string>>({});
  const [stickerNames, setStickerNames] = useState<Record<string, string>>({});
  const [maxFile, setMaxFile] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadPacks() {
    if (!packActions) return;
    setPacksError(null);
    try {
      setPacks(await packActions.listPacks());
    } catch (e) {
      setPacksError(t(stickerErrorKey(e, "manage")));
    }
  }

  async function loadSettings() {
    if (!settingsActions) return;
    setSettingsError(null);
    try {
      const s = await settingsActions.getSettings();
      setSettings(s);
      setLimitsDraft(limitsOf(s));
      setExportDraft(s.stickers_export);
      setMaxFile(s.stickers_max_file_bytes);
      if (canManageRoles) {
        const roles = await rolesActions.listRoles();
        const on = roles.find((r) => r.id === EVERYONE)?.permissions.includes(EXTERNAL) ?? false;
        setExternal(on);
        setExternalDraft(on);
      }
    } catch (e) {
      setSettingsError(t(stickerErrorKey(e, "manage")));
    }
  }

  useEffect(() => {
    void loadPacks();
    void loadSettings();
    if (!settingsActions && packActions?.getLimits) {
      packActions.getLimits().then((l) => setMaxFile(l.stickers_max_file_bytes), () => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patch: Partial<StickerSettings> = {};
  if (settings) {
    for (const f of FIELDS) {
      const next = Number(limitsDraft[f.key]) * f.unit;
      if (Number.isFinite(next) && next !== settings[f.key]) patch[f.key] = Math.round(next);
    }
    if (exportDraft !== settings.stickers_export) patch.stickers_export = exportDraft;
  }
  const externalChanged = externalDraft !== null && externalDraft !== external;
  useDraftSection(
    "sticker-settings",
    Object.keys(patch).length + (externalChanged ? 1 : 0),
    async () => {
      try {
        if (Object.keys(patch).length > 0) await settingsActions!.saveSettings(patch);
      } catch (e) {
        throw new Error(t(stickerErrorKey(e, "settings")));
      }
      if (externalChanged) {
        try {
          const roles = await rolesActions.listRoles();
          const everyone = roles.find((r) => r.id === EVERYONE);
          if (!everyone) throw new Error("no everyone role");
          const without = everyone.permissions.filter((p) => p !== EXTERNAL);
          await rolesActions.updateRole(EVERYONE, { permissions: externalDraft ? [...without, EXTERNAL] : without });
        } catch (e) {
          const { body } = parseHubError(e);
          throw new Error(t(body.includes("Cannot modify built-in")
            ? "hub.admin.sticker_settings.external_unsupported"
            : stickerErrorKey(e, "manage")));
        }
      }
      await loadSettings();
    },
    () => {
      if (settings) {
        setLimitsDraft(limitsOf(settings));
        setExportDraft(settings.stickers_export);
      }
      setExternalDraft(external);
    },
  );

  const allStickers = (packs ?? []).flatMap((p) => p.stickers.map((s) => ({ pack: p.id, s })));
  const packRenames = (packs ?? []).filter((p) => packNames[p.id] !== undefined && packNames[p.id].trim() !== p.name);
  const stickerRenames = allStickers.filter(({ s }) => stickerNames[s.id] !== undefined && stickerNames[s.id].trim() !== s.name);
  useDraftSection(
    "sticker-names",
    packRenames.length + stickerRenames.length,
    async () => {
      for (const p of packRenames) {
        const name = packNames[p.id].trim();
        if (!name) throw new Error(t("hub.admin.stickers.name_empty"));
        try {
          await packActions!.renamePack(p.id, name);
        } catch (e) {
          throw new Error(t(stickerErrorKey(e, "manage")));
        }
      }
      for (const { pack, s } of stickerRenames) {
        const name = stickerNames[s.id].trim();
        if (!name) throw new Error(t("hub.admin.stickers.name_empty"));
        try {
          await packActions!.renameSticker!(pack, s.id, name);
        } catch (e) {
          throw new Error(t(stickerErrorKey(e, "manage")));
        }
      }
      setPackNames({});
      setStickerNames({});
      await loadPacks();
    },
    () => {
      setPackNames({});
      setStickerNames({});
    },
  );

  async function createPack() {
    if (!packActions) return;
    setBusy(true);
    setError(null);
    try {
      const pack = await packActions.createPack(t("hub.admin.stickers.new_pack_name"));
      await loadPacks();
      setView({ kind: "pack", id: pack.id });
    } catch (e) {
      setError(t(stickerErrorKey(e, "manage")));
    } finally {
      setBusy(false);
    }
  }

  const packName = (p: StickerPack) => packNames[p.id] ?? p.name;
  const openPack = view.kind === "pack" ? packs?.find((p) => p.id === view.id) : undefined;

  if (view.kind === "pack" && openPack && packActions) {
    return (
      <PackView
        pack={openPack}
        name={packName(openPack)}
        onName={(v) => setPackNames((n) => ({ ...n, [openPack.id]: v }))}
        stickerName={(s) => stickerNames[s.id] ?? s.name}
        onStickerName={packActions.renameSticker ? (id, v) => setStickerNames((n) => ({ ...n, [id]: v })) : undefined}
        hubUrl={hubUrl}
        maxFile={maxFile}
        actions={packActions}
        reload={loadPacks}
        onBack={() => setView({ kind: "list" })}
      />
    );
  }

  if (view.kind === "limits") {
    return (
      <LimitsView
        settings={settingsActions ? settings : undefined}
        settingsError={settingsError}
        retry={loadSettings}
        draft={limitsDraft}
        onDraft={(key, v) => setLimitsDraft((d) => ({ ...d, [key]: v }))}
        storage={storage}
        settingsReason={settingsReason}
        storageReason={storageReason}
        hubUrl={hubUrl}
        onBack={() => setView({ kind: "list" })}
      />
    );
  }

  const showLimits = !!settingsActions || !!storage;
  const showSwitches = !!settingsActions && !!settings;
  return (
    <section>
      <h1>{t("settings.menu.hub.stickers")}</h1>
      <p className="st-lead">{t("hub.admin.stickers.lead")}</p>
      <div className="vs-group">
        <div className="pp-group-head">
          <h2 className="vs-group-title">{t("hub.admin.stickers.packs")}</h2>
          {showLimits && (
            <button type="button" className="st-link" onClick={() => setView({ kind: "limits" })}>
              {t("hub.admin.stickers.limits_link")}
            </button>
          )}
        </div>
        {(packActions || settingsActions) && (
          <SettingsCard>
            {packActions && packs === null && (
              packsError
                ? <ErrorRetry message={packsError} onRetry={loadPacks} />
                : <p className="muted md-empty">{t("hub.admin.stickers.loading")}</p>
            )}
            {packs?.map((p) => (
              <SettingsListRow
                key={p.id}
                lead={(
                  <span className="ct-pack-thumb" aria-hidden="true">
                    {p.stickers[0] && <img src={stickerSrc(hubUrl, p.stickers[0].sha256)} alt="" />}
                  </span>
                )}
                title={packName(p)}
                description={t("hub.admin.stickers.pack_state", { count: p.stickers.length })}
              >
                <button type="button" className="btn-small" onClick={() => setView({ kind: "pack", id: p.id })}>
                  {t("hub.admin.stickers.open")}
                </button>
              </SettingsListRow>
            ))}
            {packActions && (
              <div className="ct-add-row">
                <button type="button" className="btn-small" disabled={busy} onClick={() => void createPack()}>
                  {t("hub.admin.stickers.new_pack")}
                </button>
              </div>
            )}
            {settingsActions && !settings && settingsError && <ErrorRetry message={settingsError} onRetry={loadSettings} />}
            {showSwitches && (
              <SettingsListRow title={t("hub.admin.sticker_settings.export")}>
                <Switch label={t("hub.admin.sticker_settings.export")} checked={exportDraft} onChange={setExportDraft} />
              </SettingsListRow>
            )}
            {showSwitches && canManageRoles && externalDraft !== null && (
              <SettingsListRow title={t("hub.admin.sticker_settings.external")} description={t("hub.admin.sticker_settings.external_desc")}>
                <Switch label={t("hub.admin.sticker_settings.external")} checked={externalDraft} onChange={setExternalDraft} />
              </SettingsListRow>
            )}
          </SettingsCard>
        )}
        {error && <p className="vs-error" role="alert">{hubErrorText(error)}</p>}
      </div>
    </section>
  );
}

function LimitsView({
  settings, settingsError, retry, draft, onDraft, storage, settingsReason, storageReason, hubUrl, onBack,
}: {
  settings: StickerSettings | null | undefined;
  settingsError: string | null;
  retry: () => Promise<void>;
  draft: Record<string, string>;
  onDraft: (key: string, value: string) => void;
  storage?: StickerStorageActions;
  settingsReason?: string;
  storageReason?: string;
  hubUrl: string;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  useSettingsSubpage({ title: t("hub.admin.stickers.limits_title"), onBack });
  return (
    <>
      <section>
        <h1>{t("hub.admin.stickers.limits_title")}</h1>
        {settings === undefined && <LockedGroup title={t("hub.admin.sticker_settings.limits")} reason={settingsReason ?? ""} />}
        {settings === null && (settingsError ? <ErrorRetry message={settingsError} onRetry={retry} /> : <p className="muted">{t("hub.admin.sticker_settings.loading")}</p>)}
        {settings && (
          <div className="vs-group">
            <h2 className="vs-group-title">{t("hub.admin.sticker_settings.limits")}</h2>
            <SettingsCard>
              {FIELDS.map((f) => (
                <SettingsCardRow key={f.key} title={t(`hub.admin.sticker_settings.field.${f.key}`)} htmlFor={`sticker-set-${f.key}`}>
                  <input
                    id={`sticker-set-${f.key}`}
                    type="number"
                    className="hb-number"
                    min={f.min}
                    max={f.max}
                    value={draft[f.key] ?? ""}
                    onChange={(e) => onDraft(f.key, e.target.value)}
                  />
                </SettingsCardRow>
              ))}
            </SettingsCard>
          </div>
        )}
      </section>
      {storage
        ? <StickerStorageSection actions={storage} hubUrl={hubUrl} />
        : (
          <section>
            <LockedGroup as="h1" title={t("hub.admin.sticker_storage.title")} reason={storageReason ?? ""} />
          </section>
        )}
    </>
  );
}
