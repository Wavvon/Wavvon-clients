import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { parseHubInput, joinRefusalKey } from "@wavvon/core";
import type { Hub, LobbyStatus, Survey } from "../types";
import i18n from "@wavvon/i18n";
import { startIdentityLayer } from "../identity/status";

/** The shell's `not_a_hub`: something answers at the address, but no hub. */
function joinErrorText(e: unknown, url: string): string {
  if (String(e) !== "not_a_hub") return String(e);
  return i18n.t("errors.not_a_hub", { host: url.replace(/^\w+:\/\//, "").replace(/\/+$/, "") });
}

export type HubPreviewState =
  | { state: "idle" }
  | { state: "loading" }
  | {
      state: "ok";
      url: string;
      name: string;
      description?: string | null;
      icon?: string | null;
      invite_only?: boolean;
      min_security_level?: number;
      challenge_mode?: string | null;
    }
  | { state: "error"; message: string };

interface UseAddHubFlowParams {
  showWelcome: boolean;
  publicKey: string | null;
  activeHubId: string | null;
  setHubs: (hubs: Hub[]) => void;
  setActiveHubId: (id: string) => void;
  setPublicKey: (key: string) => void;
  setHubScope: (updater: (prev: Record<string, "lobby" | "member">) => Record<string, "lobby" | "member">) => void;
  setPendingSurveyHubId: (id: string) => void;
  setError: (msg: string | null) => void;
}

export function useAddHubFlow({
  showWelcome,
  publicKey,
  activeHubId,
  setHubs,
  setActiveHubId,
  setPublicKey,
  setHubScope,
  setPendingSurveyHubId,
  setError,
}: UseAddHubFlowParams) {
  const [showAddHub, setShowAddHub] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hubUrl, setHubUrl] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [admissionChallenge, setAdmissionChallenge] = useState<{
    hubUrl: string;
    pubkey: string;
    resolvedUrl: string;
  } | null>(null);
  const [hubPreview, setHubPreview] = useState<HubPreviewState>({ state: "idle" });
  const [applicationPreview, setApplicationPreview] = useState<{ hubName: string; form: Survey } | null>(null);

  const hubUrlRef = useRef(hubUrl);
  hubUrlRef.current = hubUrl;

  function handleHubUrlChange(v: string) {
    setHubUrl(v);
    setError(null);
    const parsed = parseHubInput(v);
    if (parsed?.inviteCode) setInviteCode(parsed.inviteCode);
  }

  // Debounced fetch of /info while the user types a hub URL.
  useEffect(() => {
    if (!showAddHub && !showWelcome) {
      setHubPreview({ state: "idle" });
      return;
    }
    const parsed = parseHubInput(hubUrl);
    if (!parsed) {
      setHubPreview({ state: "idle" });
      return;
    }
    const resolvedUrl = parsed.hubUrl;
    let cancelled = false;
    setHubPreview({ state: "loading" });
    const handle = setTimeout(async () => {
      try {
        const info = await invoke<{
          name: string;
          description?: string | null;
          icon?: string | null;
          invite_only?: boolean;
          min_security_level?: number;
          challenge_mode?: string | null;
        }>("preview_hub_info", { url: resolvedUrl });
        if (!cancelled) {
          setHubPreview({
            state: "ok",
            url: resolvedUrl,
            name: info.name,
            description: info.description,
            icon: info.icon,
            invite_only: info.invite_only,
            min_security_level: info.min_security_level,
            challenge_mode: info.challenge_mode,
          });
        }
      } catch (e) {
        if (!cancelled) setHubPreview({ state: "error", message: joinErrorText(e, resolvedUrl) });
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [hubUrl, showAddHub, showWelcome]);

  // The shell's one error line may still hold something from before the dialog.
  useEffect(() => { if (showAddHub) setError(null); }, [showAddHub, setError]);

  async function handleAddHub(challengeToken?: string, applicationSeen = false) {
    setLoading(true);
    setError(null);
    try {
      const resolvedUrl = parseHubInput(hubUrl)?.hubUrl ?? hubUrl;

      // A hub that asks joiners to apply shows its questions first, so this
      // is the moment to turn back, before any seat exists (join-forms.md).
      // A challenge token means the joiner already went past it.
      if (!challengeToken && !applicationSeen) {
        const form = await invoke<Survey | null>("application_preview", { hubUrl: resolvedUrl }).catch(() => null);
        if (form && form.questions.length > 0) {
          const name = hubPreview.state === "ok" ? hubPreview.name : resolvedUrl;
          setApplicationPreview({ hubName: name, form });
          return;
        }
      }

      const hub = await invoke<Hub>("add_hub", {
        hubUrl: resolvedUrl,
        inviteCode: inviteCode.trim() || null,
        challengeToken: challengeToken ?? null,
      });
      const allHubs = await invoke<Hub[]>("list_hubs");
      setHubs(allHubs);
      if (!publicKey) {
        try {
          const key = await invoke<string>("get_my_public_key");
          setPublicKey(key);
        } catch {}
      }
      if (!activeHubId) setActiveHubId(hub.hub_id);
      setShowAddHub(false);
      setHubUrl("");
      setInviteCode("");
      setAdmissionChallenge(null);
      // A joined hub may be a home hub: start the device layer there too,
      // not only at startup (same bug class as web's welcome-join, 2026-07-26).
      void startIdentityLayer();

      try {
        const status = await invoke<LobbyStatus>("lobby_status", { hubUrl: resolvedUrl });
        if (status.status === "lobby") {
          setHubScope((prev) => ({ ...prev, [hub.hub_id]: "lobby" }));
        } else {
          const survey = await invoke<{ id: string } | null>("survey_current", { hubUrl: resolvedUrl });
          if (survey) {
            setPendingSurveyHubId(hub.hub_id);
          }
        }
      } catch {
        // lobby/survey check is best-effort
      }
    } catch (e) {
      // Whether this join needs the admission challenge is the hub's call — it
      // waives it for a member and for a named invite — so the challenge opens
      // only on its refusal, which comes before the hub writes anything.
      if (!challengeToken && /challenge token required/i.test(String(e))) {
        const resolvedUrl = parseHubInput(hubUrl)?.hubUrl ?? hubUrl;
        if (publicKey) setAdmissionChallenge({ hubUrl: resolvedUrl, pubkey: publicKey, resolvedUrl });
        else setError(i18n.t("errors.identity_not_loaded"));
        return;
      }
      // An address typed meanwhile is not the one that failed.
      if (hubUrlRef.current === hubUrl) {
        const key = joinRefusalKey(e);
        setError(key ? i18n.t(key) : joinErrorText(e, parseHubInput(hubUrl)?.hubUrl ?? hubUrl));
      }
    } finally {
      setLoading(false);
    }
  }

  return {
    showAddHub,
    setShowAddHub,
    loading,
    setLoading,
    hubUrl,
    setHubUrl,
    inviteCode,
    setInviteCode,
    admissionChallenge,
    setAdmissionChallenge,
    hubPreview,
    applicationPreview,
    setApplicationPreview,
    handleHubUrlChange,
    handleAddHub,
  };
}
