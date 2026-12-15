import { createContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useCloseOnEscape } from "../hooks/useCloseOnEscape";
import type { WornCrest } from "../types";
import type { GetJson } from "../utils/crest";
import { loadHubCard, type HubCardData } from "../utils/hubCard";
import { HubCard } from "./HubCard";

/** What the app gives a crest so a click can open its hub's card. */
export interface HubCardActions {
  /** A public JSON read; null for a 404 or a failure. */
  getJson: GetJson;
  isJoined: (hubUrl: string) => boolean;
  open: (hubUrl: string) => void;
  /** Starts joining; an application is asked for by the join flow itself. */
  join: (hubUrl: string) => void;
}

export const HubCardContext = createContext<HubCardActions | null>(null);

const WIDTH = 320;
// The last answer per hub, kept for the session: a hub that stops answering
// still shows what it said, marked unverified.
const lastSeen = new Map<string, HubCardData>();

function fromCrest(crest: WornCrest): HubCardData {
  return { hubUrl: crest.hub_url, name: crest.hub_name, languages: [], tags: [], ladder: [crest], way: null, disclosures: [] };
}

/** The hub card anchored to the crest it was opened from. The hub is asked
 *  only now, never while a list scrolls past its crest. */
export function HubCardPopover({ crest, anchor, actions, onClose }: {
  crest: WornCrest;
  anchor: DOMRect;
  actions: HubCardActions;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<HubCardData | "failed" | null>(null);
  const hubUrl = crest.hub_url;
  useCloseOnEscape(onClose);

  useEffect(() => {
    let live = true;
    loadHubCard(hubUrl, actions.getJson).then((data) => {
      if (!live) return;
      if (data) lastSeen.set(hubUrl, data);
      setLoaded(data ?? "failed");
    });
    return () => {
      live = false;
    };
  }, [hubUrl, actions]);
  const state = loaded === null ? null
    : loaded === "failed" ? { data: lastSeen.get(hubUrl) ?? fromCrest(crest), unverified: true }
    : { data: loaded, unverified: false };

  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [onClose]);

  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - WIDTH - 8));
  const below = anchor.bottom + 6;
  const place = below + 360 > window.innerHeight
    ? { left, bottom: window.innerHeight - anchor.top + 6 }
    : { left, top: below };

  const joined = actions.isJoined(crest.hub_url);
  const way = state?.data.way;
  const action = joined ? (
    <button type="button" className="btn-primary" onClick={() => { actions.open(crest.hub_url); onClose(); }}>{t("hub_card.open")}</button>
  ) : way && !state?.unverified ? (
    <button type="button" className="btn-primary" onClick={() => { actions.join(crest.hub_url); onClose(); }}>{t(`hub_card.${way}`)}</button>
  ) : null;

  return createPortal(
    <div ref={ref} className="hubcard-popover" style={{ ...place, width: WIDTH }} role="dialog" aria-label={crest.hub_name}
      onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
      {state ? (
        <HubCard data={state.data} crest={crest} unverified={state.unverified} action={action} />
      ) : (
        <p className="muted hubcard-loading">{t("hub_card.loading")}</p>
      )}
    </div>,
    document.body,
  );
}
