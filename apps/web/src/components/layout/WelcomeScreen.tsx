import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  addHub, previewHubInfo, verifyLanFingerprint,
  ChallengeRequiredError, fetchAdmissionChallenge, submitAdmissionChallenge,
} from "@platform";
import type { WsHandlers } from "@platform";
import type { Hub } from "@shared/types";
import { joinRefusalKey, parseHubInput } from "@wavvon/core";
import i18n from "@wavvon/i18n";
import type { HubInputResult } from "@wavvon/core";
import { AdmissionChallenge, WelcomeScreen } from "@wavvon/ui";
import { MULTI_HUB } from "../../constants";
import { errorText } from "@wavvon/ui";

type HubPreview =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ok"; url: string; name: string; description?: string | null; icon?: string | null; invite_only?: boolean; min_security_level?: number; challenge_mode?: string | null }
  | { state: "error"; message: string };

// Standalone stateful wrapper used when rendered from App.tsx.
interface WelcomeScreenContainerProps {
  wsHandlers: WsHandlers;
  /** target is set when hubUrl was pasted from a channel/message permalink. */
  onHubAdded: (hub: Hub, target?: HubInputResult["target"]) => void;
  initialHubUrl?: string;
  /** The identity was just made on this hub's own invite link: go in. */
  joinNow?: boolean;
  onBrowse?: () => void;
  directoryUnavailable?: boolean;
  suggestions?: ReactNode;
}

export function WelcomeScreenContainer({ wsHandlers, onHubAdded, initialHubUrl, joinNow, onBrowse, directoryUnavailable, suggestions }: WelcomeScreenContainerProps) {
  const { t } = useTranslation();
  const [hubUrl, setHubUrl] = useState(initialHubUrl ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hubPreview, setHubPreview] = useState<HubPreview>({ state: "idle" });
  const [challenge, setChallenge] = useState<{ hubUrl: string; pubkey: string } | null>(null);

  // The invite deep-link handler in App.tsx can set this after we have
  // already mounted, so it is a prop to follow, not just a seed.
  useEffect(() => {
    if (initialHubUrl) setHubUrl(initialHubUrl);
  }, [initialHubUrl]);

  useEffect(() => {
    const trimmed = hubUrl.trim();
    if (!trimmed) { setHubPreview({ state: "idle" }); return; }
    setHubPreview({ state: "loading" });
    const timer = setTimeout(async () => {
      try {
        const parsed = parseHubInput(trimmed);
        const cleanUrl = parsed?.hubUrl ?? trimmed;
        const info = await previewHubInfo(cleanUrl);
        setHubPreview({ state: "ok", url: cleanUrl, name: info.name, icon: info.icon });
      } catch (e) {
        setHubPreview({ state: "error", message: errorText(e) });
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [hubUrl]);

  function handleHubUrlChange(v: string) {
    setHubUrl(v);
    setError(null);
  }

  const joined = useRef(false);
  useEffect(() => {
    if (MULTI_HUB || !joinNow || !initialHubUrl || hubUrl !== initialHubUrl || joined.current) return;
    joined.current = true;
    void handleJoin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hubUrl, initialHubUrl]);

  async function handleJoin(challengeToken?: string) {
    if (!hubUrl.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const parsed = parseHubInput(hubUrl.trim());
      const cleanUrl = parsed?.hubUrl ?? hubUrl.trim();
      const inviteCode = parsed?.inviteCode || undefined;
      if (!(await verifyLanFingerprint(cleanUrl, parsed?.fingerprint))) {
        throw new Error(t("hub.add_modal.fingerprint_mismatch"));
      }
      const hub = await addHub(cleanUrl, wsHandlers, { invite_code: inviteCode, challenge_token: challengeToken });
      onHubAdded(hub, parsed?.target);
    } catch (e) {
      if (e instanceof ChallengeRequiredError) setChallenge({ hubUrl: e.hubUrl, pubkey: e.pubkey });
      else {
        const key = joinRefusalKey(e);
        setError(key ? i18n.t(key) : errorText(e));
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
    <WelcomeScreen
      hubUrl={hubUrl}
      onHubUrlChange={handleHubUrlChange}
      hubPreview={hubPreview}
      loading={loading}
      error={error}
      onJoin={() => handleJoin()}
      onBrowse={onBrowse}
      directoryUnavailable={directoryUnavailable}
      suggestions={suggestions}
      // The hub build already names its hub twice (the locked field and the
      // preview card). Elsewhere, name the hub, not the invite link it came in.
      homeHubHint={MULTI_HUB && initialHubUrl ? (parseHubInput(initialHubUrl)?.hubUrl ?? initialHubUrl) : undefined}
      hubUrlLocked={!MULTI_HUB}
    />
    {/* After the screen, which would otherwise paint over it. */}
    {challenge && (
      <AdmissionChallenge
        fetchPrompt={() => fetchAdmissionChallenge(challenge.hubUrl, challenge.pubkey)}
        submit={(id, answer) => submitAdmissionChallenge(challenge.hubUrl, id, challenge.pubkey, answer)}
        onPassed={(token) => {
          setChallenge(null);
          void handleJoin(token);
        }}
        onCancel={() => setChallenge(null)}
      />
    )}
    </>
  );
}
