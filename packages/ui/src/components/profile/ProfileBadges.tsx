import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Hub, MyCertification } from "../../types";
import { EyeIcon } from "./EyeIcon";

interface Props {
  label: string;
  publicKey: string | null;
  listCertifications: (pubkey: string) => Promise<MyCertification[]>;
  hubs: Hub[];
  hidden: Set<string>;
  onToggle: (signature: string) => void;
  /** Labels earned on the hub whose card this is; nothing to hide there. */
  hubBadges: string[];
  clean: boolean;
}

function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Earned badges as others see them, each with an eye to hide it. */
export function ProfileBadges({ label, publicKey, listCertifications, hubs, hidden, onToggle, hubBadges, clean }: Props) {
  const { t } = useTranslation();
  const [certs, setCerts] = useState<MyCertification[]>([]);

  useEffect(() => {
    setCerts([]);
    if (!publicKey) return;
    let live = true;
    listCertifications(publicKey)
      .then((c) => { if (live) setCerts(c.filter((x) => x.payload.label && x.payload.standing !== "revoked")); })
      .catch(() => { /* offline / no hubs: the empty line is the answer */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicKey]);

  const shown = clean ? certs.filter((c) => !hidden.has(c.signature)) : certs;
  if (clean && shown.length === 0 && hubBadges.length === 0) return null;

  return (
    <div className="pc-block">
      <span className="pc-label">{label}</span>
      {shown.length === 0 && hubBadges.length === 0 && <span className="muted">{t("settings.profile.card.no_badges")}</span>}
      <div className="pc-chips">
        {shown.map((c) => {
          const isHidden = hidden.has(c.signature);
          const link = c.payload.issuer_url || c.hub_url || "";
          const hub = hubs.find((h) => h.hub_id === c.payload.issuer_pubkey || h.hub_url === link);
          const text = `${c.payload.icon ? `${c.payload.icon} ` : ""}${c.payload.label} · ${hub?.hub_name || host(link)}`;
          return (
            <span key={c.signature} className={`pc-badge${isHidden ? " hidden" : ""}`}>
              {text}
              {!clean && (
                <button
                  type="button"
                  className="pc-eye"
                  aria-pressed={!isHidden}
                  aria-label={isHidden ? t("settings.account.certifications.show") : t("settings.account.certifications.hide")}
                  title={isHidden ? t("settings.account.certifications.show") : t("settings.account.certifications.hide")}
                  onClick={() => onToggle(c.signature)}
                >
                  <EyeIcon off={isHidden} />
                </button>
              )}
            </span>
          );
        })}
        {hubBadges.map((name) => (
          <span key={`hub:${name}`} className="pc-badge">{name}</span>
        ))}
      </div>
    </div>
  );
}
