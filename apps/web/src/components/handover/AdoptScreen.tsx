import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { handoverReady, isHandoverOffer, type HandoverOffer } from "@wavvon/sdk";
import { listAccounts } from "@identity/index";

// Receiving end of the late handover (decisions.md 2026-08-25). Rendered
// instead of the app when the path is /adopt, so it stays out of App.tsx.
//
// An identity no longer moves this way: it is one master device and its
// linked devices (identity-control.md), so the user client joins as a device
// linked from the hub build, and only the hub and invite travel here. An
// offer that still carries a key is ignored.
//
// It deliberately does not join the hub itself: once the identity is in place
// it navigates to the same `?hub=&code=` route the early handoff already
// uses, and the normal add-hub flow takes over. One join path, not two.

type Phase =
  | { state: "waiting" }
  | { state: "offered"; origin: string; offer: HandoverOffer }
  | { state: "error"; message: string };

export function AdoptScreen() {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<Phase>({ state: "waiting" });
  const [haveIdentity, setHaveIdentity] = useState<boolean | null>(null);

  useEffect(() => {
    listAccounts().then((a) => setHaveIdentity(a.length > 0)).catch(() => setHaveIdentity(false));
  }, []);

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      // Only the window that opened us, and only a message we can parse. The
      // origin is the browser's word, not the sender's, which is why it is
      // what gets shown to the user below.
      if (!window.opener || e.source !== window.opener) return;
      if (!isHandoverOffer(e.data)) return;
      setPhase({ state: "offered", origin: e.origin, offer: e.data });
    }
    window.addEventListener("message", onMessage);

    // Says only "I am here". Safe to broadcast: every reply that carries
    // anything is addressed to the origin an offer arrived from.
    if (window.opener) window.opener.postMessage(handoverReady(), "*");
    else setPhase({ state: "error", message: t("handover.adopt.no_opener") });

    return () => window.removeEventListener("message", onMessage);
  }, [t]);

  function leaveFor(offer: HandoverOffer) {
    const target = new URL("/join", window.location.origin);
    target.searchParams.set("hub", offer.hub_url);
    if (offer.invite_code) target.searchParams.set("code", offer.invite_code);
    window.location.href = target.toString();
  }

  function keepMine(offer: HandoverOffer) {
    // No `done`: the sender must not wipe an identity that did not move.
    leaveFor(offer);
  }

  return (
    <div className="handover-adopt" style={{ maxWidth: 460, margin: "80px auto", padding: 32 }}>
      <h1 style={{ marginBottom: 8 }}>{t("handover.adopt.title")}</h1>

      {phase.state === "waiting" && <p className="muted">{t("handover.adopt.waiting")}</p>}

      {phase.state === "error" && (
        <p className="error-text" style={{ color: "var(--danger)" }}>{phase.message}</p>
      )}

      {phase.state === "offered" && (
        <>
          <p>{t("handover.adopt.from", { origin: phase.origin })}</p>
          <div className="settings-section" style={{ marginBottom: 20 }}>
            <div className="settings-row" style={{ justifyContent: "space-between" }}>
              <span className="muted">{t("handover.adopt.hub_label")}</span>
              <span style={{ overflowWrap: "anywhere" }}>{phase.offer.hub_url}</span>
            </div>
          </div>

          <button
            className="btn-secondary"
            style={{ width: "100%", marginBottom: 8 }}
            onClick={() => keepMine(phase.offer)}
          >
            {haveIdentity ? t("handover.adopt.keep_mine") : t("handover.adopt.start_here")}
          </button>
          <p className="muted" style={{ fontSize: "var(--text-sm)" }}>
            {haveIdentity ? t("handover.adopt.keep_mine_hint") : t("handover.adopt.start_here_hint")}
          </p>
        </>
      )}
    </div>
  );
}
