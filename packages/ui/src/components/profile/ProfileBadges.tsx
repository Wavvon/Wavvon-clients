import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Hub, MyCertification } from "../../types";
import { EyeIcon } from "./EyeIcon";
import { coveredByHubBadge, issuingHub } from "./hubBadges";

export interface CardHubBadge {
  id: string;
  text: string;
  /** The hub can hide it from everyone (`badges.hide`); otherwise no eye. */
  hideable: boolean;
  /** The program that gives it out, for a program badge. */
  program?: string | null;
}

interface Props {
  label: string;
  publicKey: string | null;
  listCertifications: (pubkey: string) => Promise<MyCertification[]>;
  hubs: Hub[];
  /** Identity-wide certificates hidden on this device only. */
  hidden: Set<string>;
  onToggle: (signature: string) => void;
  /** Badges earned on hubs: the card's own hub, or every hub on the shared card. */
  hubBadges: CardHubBadge[];
  /** Hub badge ids this card hides from everyone. */
  hubHidden: readonly string[];
  onToggleHubBadge: (id: string) => void;
  /** `earnedBadgeKey`s of the hub badges on this card that the portfolio
   *  also holds as certificates: those certificates are left out. */
  earnedKeys?: ReadonlySet<string>;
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
export function ProfileBadges({ label, publicKey, listCertifications, hubs, hidden, onToggle, hubBadges, hubHidden, onToggleHubBadge, earnedKeys, clean }: Props) {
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

  const isHubHidden = (b: CardHubBadge) => b.hideable && hubHidden.includes(b.id);
  const own = earnedKeys?.size ? certs.filter((c) => !coveredByHubBadge(c, hubs, earnedKeys)) : certs;
  const shown = clean ? own.filter((c) => !hidden.has(c.signature)) : own;
  const shownHub = clean ? hubBadges.filter((b) => !isHubHidden(b)) : hubBadges;
  if (clean && shown.length === 0 && shownHub.length === 0) return null;

  return (
    <div className="pc-block">
      <span className="pc-label">{label}</span>
      {shown.length === 0 && shownHub.length === 0 && <span className="muted">{t("settings.profile.card.no_badges")}</span>}
      <div className="pc-chips">
        {shown.map((c) => {
          const isHidden = hidden.has(c.signature);
          const link = c.payload.issuer_url || c.hub_url || "";
          const hub = issuingHub(c, hubs);
          const text = `${c.payload.icon ? `${c.payload.icon} ` : ""}${c.payload.label} · ${hub?.hub_name || host(link)}`;
          return (
            <span key={c.signature} className={`pc-badge${isHidden ? " hidden" : ""}`}>
              {text}
              {!clean && <BadgeEye hidden={isHidden} onToggle={() => onToggle(c.signature)} />}
            </span>
          );
        })}
        {shownHub.map((b, i) => {
          const isHidden = isHubHidden(b);
          return (
            <span key={b.id ? `hub:${b.id}` : `hub#${i}`} className={`pc-badge${isHidden ? " hidden" : ""}`}>
              {b.text}
              {b.program && <span className="muted"> · {t("user.profile.badge_program", { name: b.program })}</span>}
              {!clean && b.hideable && <BadgeEye hidden={isHidden} onToggle={() => onToggleHubBadge(b.id)} />}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function BadgeEye({ hidden, onToggle }: { hidden: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  const label = hidden ? t("settings.account.certifications.show") : t("settings.account.certifications.hide");
  return (
    <button type="button" className="pc-eye" aria-pressed={!hidden} aria-label={label} title={label} onClick={onToggle}>
      <EyeIcon off={hidden} />
    </button>
  );
}
