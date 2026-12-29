import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SOUND_NAMES } from "@wavvon/core";
import { ICON_NAMES } from "../../themes/iconRegistry";
import { extensionOf, isImagePath, isSoundPath, MAX_SOUND_BYTES } from "../../themes/packageFormat";
import { MAX_ICON_BYTES, soundProblem, type ThemePackage } from "../../themes/theme";
import { clearAsset, clearAssets, setAsset } from "../../themes/themeDraft";
import { MediaSlotPreview } from "./MediaSlotPreview";
import { PopoverShell } from "./PopoverShell";
import { ICON_SLOT_LABEL, SOUND_SLOT_LABEL } from "./slotLabels";
import { CHIP_LABEL, MEDIA_LABEL } from "./themeLabels";
import { hubErrorText } from "../../utils/hubErrorText";

interface Props {
  pkg: ThemePackage;
  onChange: (pkg: ThemePackage) => void;
  onClose: () => void;
}

type Kind = "icons" | "sounds";

const ACCEPT: Record<Kind, string> = { icons: [".png", ".webp", ".jpg", ".jpeg", ".svg", "image/*"].join(","), sounds: [".ogg", ".mp3", ".wav", "audio/*"].join(",") };

/** "Icone e suoni": set or clear each icon and sound of the theme. Not in the drawings; built in the colours popover style. */
export function MediaPopover({ pkg, onChange, onClose }: Props) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const target = useRef<{ kind: Kind; name: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function choose(kind: Kind, name: string) {
    target.current = { kind, name };
    fileRef.current!.accept = ACCEPT[kind];
    fileRef.current!.click();
  }

  async function picked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    const dest = target.current;
    if (!file || !dest) return;
    const ext = extensionOf(file.name);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (dest.kind === "icons") {
      if (!isImagePath(`x.${ext}`)) return setError(t("themeeditor.media.not_image"));
      if (bytes.byteLength > MAX_ICON_BYTES) return setError(t("themeeditor.media.icon_too_large"));
    } else {
      const path = `sounds/${dest.name}.${ext}`;
      if (!isSoundPath(path)) return setError(t("themeeditor.media.not_sound"));
      if (bytes.byteLength > MAX_SOUND_BYTES) return setError(t("themeeditor.media.sound_too_large"));
      const problem = soundProblem(dest.name, path, bytes);
      if (problem) return setError(problem);
    }
    setError(null);
    onChange(setAsset(pkg, dest.kind, dest.name, ext, bytes));
  }

  const slotName = (kind: Kind, id: string) => {
    const key = (kind === "icons" ? ICON_SLOT_LABEL : SOUND_SLOT_LABEL)[id];
    return key ? t(key) : id;
  };

  const section = (kind: Kind, names: readonly string[]) => {
    const map = pkg.manifest[kind] ?? {};
    return (
      <>
        <div className="te-line">
          <b>{t(MEDIA_LABEL[kind])}</b>
          <button type="button" className="te-link" disabled={Object.keys(map).length === 0} onClick={() => onChange(clearAssets(pkg, kind))}>{t("themeeditor.media.clear_all")}</button>
        </div>
        <div className="te-media-list">
          {names.map((rawName) => {
            const name = slotName(kind, rawName);
            const path = map[rawName];
            return (
            <div key={rawName} className="te-line">
              <span className="te-slot-name">{name}</span>
              {path && <MediaSlotPreview kind={kind} path={path} bytes={pkg.files[path]} label={name} />}
              <span className="te-hint te-slot-state">{path ? path.slice(path.lastIndexOf("/") + 1) : t("themeeditor.media.default")}</span>
              <button type="button" className="btn-small" aria-label={t("themeeditor.media.set_for", { name })} onClick={() => choose(kind, rawName)}>{t("themeeditor.media.set")}</button>
              <button type="button" className="btn-small btn-secondary" aria-label={t("themeeditor.media.clear_for", { name })} disabled={!path} onClick={() => onChange(clearAsset(pkg, kind, rawName))}>{t("themeeditor.media.clear")}</button>
            </div>
            );
          })}
        </div>
      </>
    );
  };

  return (
    <PopoverShell title={t(CHIP_LABEL.media)} place="chips" onClose={onClose}>
      {section("sounds", SOUND_NAMES)}
      {section("icons", ICON_NAMES)}
      {error && <p role="alert" className="te-error">{hubErrorText(error)}</p>}
      <input ref={fileRef} type="file" hidden onChange={picked} aria-label={t("themeeditor.media.pick_aria")} />
    </PopoverShell>
  );
}
