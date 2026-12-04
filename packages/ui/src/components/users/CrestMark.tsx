import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import type { WornCrest } from "../../types";
import { crestBackground } from "../../utils/crest";
import { HubCardContext, HubCardPopover } from "../HubCardPopover";

interface Props {
  crest: WornCrest;
  /** 18 in lists, 24 on the profile. */
  size?: 18 | 24;
  onClick?: (crest: WornCrest) => void;
  /** Off where the crest is itself the subject (settings, the card's ladder). */
  card?: boolean;
}

/** A member's crest from another hub, right after the name. It never shrinks:
 *  the name beside it truncates first. */
export function CrestMark({ crest, size = 18, onClick, card = true }: Props) {
  const { t } = useTranslation();
  const cardActions = useContext(HubCardContext);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const title = t("crest.title", { hub: crest.hub_name, level: crest.level_name });
  const label = crest.verified ? title : `${title} · ${t("crest.unverified")}`;
  const body =
    crest.kind === "image" && crest.image_url ? (
      <img src={crest.image_url} alt={crest.alt || title} style={{ height: size, maxWidth: size * 4 }} />
    ) : (
      <span className="crest-mark-pill" style={{ background: crestBackground(crest.colors), height: size }}>
        {crest.icon && <span aria-hidden="true">{crest.icon}</span>}
        {crest.text && <span>{crest.text}</span>}
      </span>
    );
  if (!onClick && card && cardActions) {
    return (
      <>
        <button type="button" className="crest-mark" title={label} aria-label={label} aria-haspopup="dialog" aria-expanded={!!anchor}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); setAnchor(anchor ? null : e.currentTarget.getBoundingClientRect()); }}>
          {body}
        </button>
        {anchor && <HubCardPopover crest={crest} anchor={anchor} actions={cardActions} onClose={() => setAnchor(null)} />}
      </>
    );
  }
  return onClick ? (
    <button type="button" className="crest-mark" title={label} aria-label={label} onClick={(e) => { e.stopPropagation(); onClick(crest); }}>
      {body}
    </button>
  ) : (
    <span className="crest-mark" title={label} aria-label={label} role="img">{body}</span>
  );
}
