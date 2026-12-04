import { useTranslation } from "react-i18next";
import type { WornCrest } from "../../types";
import { crestBackground } from "../../utils/crest";

interface Props {
  crest: WornCrest;
  /** 18 in lists, 24 on the profile. */
  size?: 18 | 24;
  onClick?: (crest: WornCrest) => void;
}

/** A member's crest from another hub, right after the name. It never shrinks:
 *  the name beside it truncates first. */
export function CrestMark({ crest, size = 18, onClick }: Props) {
  const { t } = useTranslation();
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
  return onClick ? (
    <button type="button" className="crest-mark" title={label} aria-label={label} onClick={(e) => { e.stopPropagation(); onClick(crest); }}>
      {body}
    </button>
  ) : (
    <span className="crest-mark" title={label} aria-label={label} role="img">{body}</span>
  );
}
