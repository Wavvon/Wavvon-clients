import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";
import { useBlobUrl } from "../../themes/useBlobUrl";
import { downloadTheme, loadTheme, type Scheme, type ThemePackage } from "../../themes/theme";
import { countChanges, resetRoles, schemeMap, setMap, setName, setRole } from "../../themes/themeDraft";
import { previewVars, resolveToken } from "../../themes/previewVars";
import { variantsOf } from "../../themes/themeSeed";
import { COLOR_ROLES, withRadiusPx, withShadow } from "../../themes/themeRoles";
import { useConfirm } from "../ConfirmDialog";
import { CloseIcon } from "../Icons";
import { useDraftSection } from "../settings/SettingsDraft";
import { TranslationOverlay } from "../translations/TranslationOverlay";
import { BackgroundPopover } from "./BackgroundPopover";
import { LayoutPopover } from "./LayoutPopover";
import { MediaPopover } from "./MediaPopover";
import { dottedRule, PART_IDS, roleUsage, rolesOfPart, type PartId } from "./previewPlaces";
import { RolePopover } from "./RolePopover";
import { ThemePreview } from "./ThemePreview";
import { CHIP_LABEL, MODE_LABEL, PART_LABEL } from "./themeLabels";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

export interface ThemeSeed {
  /** The id the theme is saved under; null for one that does not exist yet. */
  id: string | null;
  pkg: ThemePackage;
}

interface Props {
  seed: ThemeSeed;
  /** Where the editor was opened from: "Aspetto". */
  breadcrumb: string[];
  /** "Salva e usa" on the user side, "Pubblica sull'hub" on the hub side. */
  mainLabel: string;
  /** Stores the theme; the editor closes when it resolves. */
  onMain: (pkg: ThemePackage) => Promise<void>;
  onClose: () => void;
  initialScheme: Scheme;
}

type Popover = { kind: "part"; part: PartId } | { kind: "all" } | { kind: "background" } | { kind: "media" } | { kind: "layout" };

const message = (e: unknown) => (errorText(e));

function backgroundLayer(pkg: ThemePackage, url: string | null, color: string): CSSProperties | undefined {
  const bg = pkg.manifest.background;
  if (!bg || !url) return undefined;
  const veil = `rgba(0, 0, 0, ${bg.dim})`;
  return {
    backgroundColor: color,
    backgroundImage: `linear-gradient(${veil}, ${veil}), url("${url}")`,
    backgroundSize: `auto, ${bg.fit === "cover" || bg.fit === "contain" ? bg.fit : "auto"}`,
    backgroundRepeat: bg.fit === "tile" ? "repeat" : "no-repeat",
    backgroundPosition: "center",
    filter: bg.blur ? `blur(${bg.blur}px)` : undefined,
    inset: bg.blur ? -bg.blur * 2 : 0,
  };
}

/** The theme editor, full window over the page it was opened from: the preview is the whole client drawn with the theme. */
export function ThemeEditor({ seed, breadcrumb, mainLabel, onMain, onClose, initialScheme }: Props) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [baseline, setBaseline] = useState(seed.pkg);
  const [draft, setDraft] = useState(seed.pkg);
  const [scheme, setScheme] = useState<Scheme>(initialScheme);
  const [popover, setPopover] = useState<Popover | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [usage, setUsage] = useState<Map<string, number>>(new Map());
  const variants = variantsOf(draft.manifest);
  const changes = countChanges(baseline, draft);

  useLayoutEffect(() => {
    if (stageRef.current) setUsage(roleUsage(stageRef.current));
  }, []);

  const map = schemeMap(draft, scheme);
  const resolve = (token: string) => resolveToken(draft, scheme, token);
  const vars = useMemo(() => previewVars(draft, scheme), [draft, scheme]);
  const bgPath = draft.manifest.background?.image;
  const bgUrl = useBlobUrl(bgPath ? draft.files[bgPath] : undefined, bgPath);
  const layer = backgroundLayer(draft, bgUrl ?? null, resolve("--bg"));

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await onMain(draft);
      setBaseline(draft);
      onClose();
    } catch (e) {
      setError(message(e));
      throw e;
    } finally {
      setBusy(false);
    }
  }

  async function requestClose() {
    if (changes > 0) {
      const ok = await confirm({
        title: t("themeeditor.discard.title", { name: draft.manifest.name }),
        body: t("themeeditor.discard.body", { count: changes }),
        confirmLabel: t("themeeditor.discard.confirm"),
        danger: true,
      });
      if (!ok) return;
    }
    onClose();
  }

  useCloseOnEscape(() => {
    if (popover) closePopover();
    else void requestClose();
  });
  useDraftSection("theme-editor", changes, submit, () => {}, undefined, true);

  function closePopover() {
    setPopover(null);
    setSelected(null);
  }

  function open(next: Popover) {
    setPopover(next);
    setSelected(null);
  }

  function onStageClick(e: React.MouseEvent | React.KeyboardEvent) {
    if ("key" in e && e.key !== "Enter" && e.key !== " ") return;
    const part = (e.target as HTMLElement).closest<HTMLElement>("[data-part]")?.dataset.part as PartId | undefined;
    if (!part || !PART_IDS.includes(part)) return;
    e.preventDefault();
    open({ kind: "part", part });
  }

  async function importFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const pkg = loadTheme(new Uint8Array(await file.arrayBuffer()));
      if (changes > 0) {
        const ok = await confirm({
          title: t("themeeditor.import.title", { name: pkg.manifest.name }),
          body: t("themeeditor.import.body", { count: changes }),
          confirmLabel: t("themeeditor.import.confirm"),
          danger: true,
        });
        if (!ok) return;
      }
      setDraft(pkg);
      const have = variantsOf(pkg.manifest);
      if (!have[scheme]) setScheme(have.dark ? "dark" : "light");
      setError(null);
    } catch (err) {
      setError(message(err));
    }
  }

  function roleProps(roles: string[], title: string, place: string) {
    return {
      title, place, roles, scheme, usage, resolve, map, selected,
      onSelect: setSelected,
      onRole: (role: string, value: string) => setDraft((d) => setRole(d, scheme, role, value)),
      onResetRole: (role: string) => setDraft((d) => resetRoles(d, scheme, [role])),
      onResetAll: (rs: string[]) => setDraft((d) => resetRoles(d, scheme, rs)),
      onShadow: (level: Parameters<typeof withShadow>[1]) => setDraft((d) => setMap(d, scheme, withShadow(schemeMap(d, scheme), level, scheme))),
      onRadius: (px: number) => setDraft((d) => setMap(d, scheme, withRadiusPx(schemeMap(d, scheme), px))),
      onClose: closePopover,
    };
  }

  const rules = selected ? dottedRule(selected) : "";
  const chip = (kind: "background" | "media" | "layout") => (
    <button key={kind} type="button" className="te-chip" aria-pressed={popover?.kind === kind} onClick={() => (popover?.kind === kind ? closePopover() : open({ kind }))}>
      {t(CHIP_LABEL[kind])}
    </button>
  );

  useEffect(() => {
    if (!popover) return;
    const away = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (!el.closest(".te-popover") && !el.closest(".te-chip") && !el.closest("[data-part]")) closePopover();
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [popover]);

  const partRoles = popover?.kind === "part" && stageRef.current ? rolesOfPart(stageRef.current, popover.part) : [];

  return (
    <TranslationOverlay label={t("themeeditor.title")}>
      <>
        <header className="tr-head te-bar">
          <span className="tr-crumb">{breadcrumb.join(" › ")} ›</span>
          <input className="te-name" aria-label={t("themeeditor.name")} value={draft.manifest.name} maxLength={48} onChange={(e) => setDraft((d) => setName(d, e.target.value))} />
          <span className="te-bar-hint">{t("themeeditor.hint")}</span>
          <span className="te-seg" role="radiogroup" aria-label={t("themeeditor.variant")}>
            {(["dark", "light"] as const).map((s) => (
              <button key={s} type="button" role="radio" aria-checked={scheme === s} disabled={!variants[s]} title={variants[s] ? undefined : t("themeeditor.variant_missing")} className={scheme === s ? "on" : undefined} onClick={() => { setScheme(s); setSelected(null); }}>
                {t(MODE_LABEL[s])}
              </button>
            ))}
          </span>
          <button type="button" className="btn-small" onClick={() => open({ kind: "all" })}>{t("themeeditor.all_colors")}</button>
          <button type="button" className="btn-small" onClick={() => fileRef.current?.click()}>{t("themeeditor.import")}</button>
          <button type="button" className="btn-small" onClick={() => downloadTheme(draft)}>{t("themeeditor.export")}</button>
          <button type="button" className="btn-small primary" disabled={busy || draft.manifest.name.trim() === ""} onClick={() => void submit().catch(() => {})}>{mainLabel}</button>
          <button type="button" className="tr-close" aria-label={t("modal.close")} onClick={() => void requestClose()}><CloseIcon size={18} /></button>
        </header>
        {error && <p role="alert" className="tr-status bad">{hubErrorText(error)}</p>}
        <div className="te-work">
          <style>{rules}</style>
          <div className="te-stage-wrap" ref={stageRef} onClick={onStageClick} onKeyDown={onStageClick} role="presentation">
            <ThemePreview vars={vars} scheme={scheme} background={layer} chips={<>{chip("background")}{chip("media")}{chip("layout")}</>} />
          </div>
          {popover?.kind === "part" && <RolePopover {...roleProps(partRoles, t(PART_LABEL[popover.part]), popover.part)} />}
          {popover?.kind === "all" && <RolePopover {...roleProps(COLOR_ROLES, t("themeeditor.all_colors"), "all")} />}
          {popover?.kind === "background" && <BackgroundPopover pkg={draft} onChange={setDraft} onClose={closePopover} />}
          {popover?.kind === "media" && <MediaPopover pkg={draft} onChange={setDraft} onClose={closePopover} />}
          {popover?.kind === "layout" && <LayoutPopover pkg={draft} onChange={setDraft} onClose={closePopover} />}
        </div>
        <input ref={fileRef} type="file" accept=".wavvontheme,application/zip" hidden onChange={importFile} aria-label={t("themeeditor.import")} />
        {dialog}
      </>
    </TranslationOverlay>
  );
}
