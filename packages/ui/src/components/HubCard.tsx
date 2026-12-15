import type React from "react";
import { useTranslation } from "react-i18next";
import type { WornCrest } from "../types";
import type { HubCardData } from "../utils/hubCard";
import { createdMonth, languageName, tagLabel } from "../utils/hubCard";
import { Avatar } from "./Avatar";
import { MessageDisclosureLine } from "./MessageDisclosureLine";
import { landingBackdrop } from "./layout/OnboardingFrame";
import { CrestMark } from "./users/CrestMark";

interface Props {
  data: HubCardData;
  /** The crest this card was opened from: its level is marked on the ladder. */
  crest?: WornCrest | null;
  /** The hub did not answer: what is shown is what was last seen. */
  unverified?: boolean;
  /** Off where the banner is drawn around the card, as on the invite landing. */
  banner?: boolean;
  /** The button that follows the way in, chosen by the caller. */
  action?: React.ReactNode;
}

/** A hub as it presents itself to a stranger (hub-crest.md, "The hub card"). */
export function HubCard({ data, crest, unverified, banner = true, action }: Props) {
  const { t, i18n } = useTranslation();
  return (
    <div className={`hubcard${banner ? " has-banner" : ""}`}>
      {banner && <div className="hubcard-banner" style={landingBackdrop(data.imageUrl, data.colors)} />}
      <div className="hubcard-body">
        <div className="hubcard-head">
          <Avatar src={data.iconUrl ?? undefined} name={data.name} pubkey={data.hubUrl} size={72} />
          <div className="hubcard-title">
            <h3>
              {data.name}
              {!unverified && <span className="hubcard-verified" title={t("hub_card.verified", { url: data.hubUrl })} aria-label={t("hub_card.verified", { url: data.hubUrl })}>✓</span>}
            </h3>
            <span className="hubcard-url">{data.hubUrl.replace(/^https?:\/\//, "")}</span>
            {(data.onlineCount != null || data.memberCount != null) && (
              <p className="hubcard-counts">
                {data.onlineCount != null && (
                  <span className="hubcard-count"><i className="hubcard-dot online" aria-hidden="true" />{t("onboarding.frame.online", { count: data.onlineCount })}</span>
                )}
                {data.memberCount != null && (
                  <span className="hubcard-count"><i className="hubcard-dot" aria-hidden="true" />{t("onboarding.frame.members", { count: data.memberCount })}</span>
                )}
              </p>
            )}
            {data.createdAt != null && <p className="hubcard-created">{t("hub_card.created", { date: createdMonth(data.createdAt, i18n.language) })}</p>}
          </div>
        </div>
        {unverified && <p className="hubcard-unverified">{t("hub_card.unverified")}</p>}
        {data.description && <p className="hubcard-text">{data.description}</p>}
        {(data.languages.length > 0 || data.tags.length > 0) && (
          <div className="hubcard-chips">
            {data.languages.map((l) => <span key={`l-${l}`} className="hubcard-chip lang">{languageName(l, i18n.language)}</span>)}
            {data.tags.map((tag) => <span key={`t-${tag}`} className="hubcard-chip">{tagLabel(tag, data.tagEmoji?.[tag])}</span>)}
          </div>
        )}
        {data.ladder.length > 0 && (
          <div className={`hubcard-ladder${crest ? " has-held" : ""}`} aria-label={t("hub_card.ladder")}>
            {data.ladder.map((c) => (
              <span key={c.level} className={`hubcard-rung${crest?.level === c.level ? " held" : ""}`} title={c.level_name || undefined}>
                <CrestMark crest={c} card={false} />
              </span>
            ))}
          </div>
        )}
        {data.disclosures.map((d, i) => <MessageDisclosureLine key={`${i}-${d.host}`} disclosure={d} />)}
        {action && <div className="hubcard-action">{action}</div>}
      </div>
    </div>
  );
}
