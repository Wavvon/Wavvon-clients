import { useTranslation } from "react-i18next";
import { listingPackage, listingVariants, type ThemeListing } from "../themes/gallery";
import { MODE_LABEL } from "./theme-editor/themeLabels";
import type { Scheme } from "../themes/theme";
import { ThemeMiniature } from "./ThemeMiniature";

interface Props {
  listing: ThemeListing;
  /** The author's name in the directory; absent when they have no identity listing. */
  author?: string;
  /** The variant the user wears; the miniature falls back to the one the listing has. */
  scheme: Scheme;
  passes: boolean;
  installed: boolean;
  update: boolean;
  trying: boolean;
  busy: boolean;
  /** Another card is being tried, or this one is installed and current. */
  tryDisabled: boolean;
  onTry: () => void;
  onInstall: () => void;
}

export function ThemeListingCard({ listing, author, scheme, passes, installed, update, trying, busy, tryDisabled, onTry, onInstall }: Props) {
  const { t } = useTranslation();
  const pkg = listingPackage(listing);
  const variants = listingVariants(listing);
  const shown: Scheme = variants.includes(scheme) ? scheme : (variants[0] ?? scheme);
  return (
    <div className={`tg-card${trying ? " trying" : ""}`}>
      {pkg ? (
        <ThemeMiniature pkg={pkg} scheme={shown} />
      ) : (
        listing.preview_url && <img className="tg-mini" src={listing.preview_url} alt="" aria-hidden="true" loading="lazy" />
      )}
      <div className="tg-name">{listing.name}</div>
      {author && <div title={listing.author_pubkey} className="tg-author-name">{t("settings.theme.gallery.author", { author })}</div>}
      {listing.description && <p className="muted tg-desc">{listing.description}</p>}
      <div className="tg-meta">
        {variants.map((v) => (
          <span key={v} className="tg-variant">{t(MODE_LABEL[v])}</span>
        ))}
        <span className={`tg-contrast ${passes ? "ok" : "low"}`}>
          {passes ? t("settings.theme.gallery.contrast_ok") : t("settings.theme.gallery.contrast_low")}
        </span>
      </div>
      <div className="tg-actions">
        <button type="button" className="btn-small" disabled={busy || trying || tryDisabled} onClick={onTry}>
          {trying ? t("settings.theme.gallery.trying") : t("settings.theme.gallery.try")}
        </button>
        <button type="button" className="btn-small btn-secondary" disabled={busy || (installed && !update)} onClick={onInstall}>
          {update ? t("settings.theme.gallery.update") : installed ? t("settings.theme.gallery.installed") : t("settings.theme.gallery.install")}
        </button>
      </div>
    </div>
  );
}
