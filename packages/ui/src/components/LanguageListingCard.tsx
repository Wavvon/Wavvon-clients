import { useTranslation } from "react-i18next";
import type { LanguageListing } from "../languages/gallery";

function truncatePubkey(pk: string): string {
  const hex = pk.replace(/^ed25519:/, "");
  return hex.length <= 16 ? hex : `${hex.slice(0, 8)}…${hex.slice(-6)}`;
}

interface Props {
  listing: LanguageListing;
  /** The author's name in the directory; absent when they have no identity listing. */
  author?: string;
  installed: boolean;
  update: boolean;
  trying: boolean;
  busy: boolean;
  /** Another card is being tried, or this one is installed and current. */
  tryDisabled: boolean;
  onTry: () => void;
  onInstall: () => void;
}

export function LanguageListingCard({ listing, author, installed, update, trying, busy, tryDisabled, onTry, onInstall }: Props) {
  const { t } = useTranslation();
  return (
    <div className={`tg-card${trying ? " trying" : ""}`}>
      <div className="tg-name">{listing.name}</div>
      <div className="tg-meta">
        <span className="tg-variant">{listing.code}</span>
        {listing.coverage !== undefined && (
          <span>{t("settings.language.gallery.coverage", { percent: Math.round(listing.coverage * 100) })}</span>
        )}
        {listing.client_version && <span>{t("settings.language.gallery.made_for", { version: listing.client_version })}</span>}
      </div>
      <div title={listing.author_pubkey} className={author ? "tg-author-name" : "tg-author"}>
        {t("settings.language.gallery.author", { author: author ?? truncatePubkey(listing.author_pubkey) })}
      </div>
      {listing.description && <p className="muted tg-desc">{listing.description}</p>}
      <div className="tg-actions">
        <button type="button" className="btn-small" disabled={busy || trying || tryDisabled} onClick={onTry}>
          {trying ? t("settings.language.gallery.trying") : t("settings.language.gallery.try")}
        </button>
        <button type="button" className="btn-small btn-secondary" disabled={busy || (installed && !update)} onClick={onInstall}>
          {update ? t("settings.language.gallery.update") : installed ? t("settings.language.gallery.installed") : t("settings.language.gallery.install")}
        </button>
      </div>
    </div>
  );
}
