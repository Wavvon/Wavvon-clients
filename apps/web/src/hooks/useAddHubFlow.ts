import { useRef, useState } from "react";
import { startIdentityLayer } from "../platform/identityStatus";
import type { RefObject } from "react";
import { hubOfChannel, joinRefusalKey, parseHubInput } from "@wavvon/core";
import i18n from "@wavvon/i18n";
import type { HubInputResult } from "@wavvon/core";
import {
  addHub, getMyChannelPermissionsOn, listHubs, previewHubInfo, previewApplication, verifyLanFingerprint,
  HubApiError, ChallengeRequiredError,
} from "@platform";
import type { WsHandlers } from "@platform";
import type { Hub } from "@shared/types";
import type { Survey } from "@wavvon/ui";
import { errorText } from "@wavvon/ui";

export type HubPreview =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ok"; url: string; name: string; description?: string | null; icon?: string | null; invite_only?: boolean; min_security_level?: number }
  | { state: "error"; message: string };

export interface UseAddHubFlowParams {
  publicKey: string | null;
  stableHandlers: WsHandlers;
  hubsRef: RefObject<Hub[]>;
  setHubs: (hubs: Hub[]) => void;
  activateJoinedHub: (id: string) => void;
  loadHubData: () => Promise<void>;
  applyDeepLinkTarget: (hubId: string, target: NonNullable<HubInputResult["target"]>) => Promise<void>;
  t: (key: string) => string;
}

// Add-hub flow: URL/invite input parsing (incl. wavvon:// deep links and LAN
// fingerprint pinning per lan-mode.md §5), preview, and the join. Shared by AddHubModal's "join" field and the
// create-hub self-host panel's "paste your owner invite" field.
export function useAddHubFlow({
  publicKey, stableHandlers, hubsRef, setHubs, activateJoinedHub, loadHubData,
  applyDeepLinkTarget, t,
}: UseAddHubFlowParams) {
  const [hubUrl, setAddress] = useState("");
  // What the field shows: the link as pasted, code included, so a wrong code can be seen and corrected.
  const [hubInput, setHubInput] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  /** A plain address, set by a hub picked elsewhere: the field shows it too. */
  function setHubUrl(url: string) {
    setAddress(url);
    setHubInput(url);
  }
  const [hubPreview, setHubPreview] = useState<HubPreview>({ state: "idle" });
  const [addingHub, setAddingHub] = useState(false);
  const [addHubError, setAddHubError] = useState<string | null>(null);
  // LAN fingerprint pinning (lan-mode.md §5): set when the parsed invite
  // carried a `?fp=`/`#fp=` fingerprint, so handleAddHub* can TOFU-verify it
  // against /info before joining.
  const [expectedFingerprint, setExpectedFingerprint] = useState<string | undefined>(undefined);
  const [showAddHub, setShowAddHub] = useState(false);
  // Set while the hub's admission challenge is open; solving it re-runs the join.
  const [admissionChallenge, setAdmissionChallenge] = useState<{ hubUrl: string; pubkey: string } | null>(null);
  // Set while the hub's join application is shown before joining; going on
  // re-runs the join past it.
  const [applicationPreview, setApplicationPreview] = useState<{ hubName: string; form: Survey } | null>(null);
  const pendingDeepLinkTargetRef = useRef<NonNullable<HubInputResult["target"]> | null>(null);

  // Matches a wavvon:// deep-link host against an already-joined hub
  // (nested-channels-ux.md §1.5).
  function findHubByUrl(url: string): Hub | undefined {
    let host: string;
    try { host = new URL(url).host.toLowerCase(); } catch { return undefined; }
    return hubsRef.current.find((h) => {
      try { return new URL(h.hub_url).host.toLowerCase() === host; } catch { return false; }
    });
  }

  // Shared by AddHubModal's "join" field and the create-hub self-host
  // panel's "paste your owner invite" field — both resolve through the
  // same parseHubInput + handleAddHub path, so a redeemed owner invite
  // (grant_role_id carrying ownership) lands the user in-hub already
  // owning it, same as any other invite redemption.
  function handleHubUrlInput(v: string) {
    const p = parseHubInput(v);
    setHubInput(v);
    setAddress(p?.hubUrl ?? v);
    setInviteCode(p?.inviteCode ?? "");
    setExpectedFingerprint(p?.fingerprint);
    setHubPreview({ state: "idle" });
    setAddHubError(null);
    if (p?.target) {
      const existing = findHubByUrl(p.hubUrl);
      if (existing) {
        pendingDeepLinkTargetRef.current = null;
        setShowAddHub(false);
        void applyDeepLinkTarget(existing.hub_id, p.target);
        return;
      }
      const target = p.target;
      pendingDeepLinkTargetRef.current = target;
      void hubOfChannel(hubsRef.current, target.channelId, (h, c) => getMyChannelPermissionsOn(h.hub_id, c)).then((hub) => {
        if (!hub || pendingDeepLinkTargetRef.current !== target) return;
        pendingDeepLinkTargetRef.current = null;
        setShowAddHub(false);
        void applyDeepLinkTarget(hub.hub_id, target);
      });
    } else {
      pendingDeepLinkTargetRef.current = null;
    }
  }

  async function handlePreviewHub() {
    setHubPreview({ state: "loading" });
    setAddHubError(null);
    try {
      const info = await previewHubInfo(hubUrl);
      setHubPreview({ state: "ok", url: hubUrl, name: info.name, icon: info.icon });
    } catch (e) {
      setHubPreview({ state: "error", message: errorText(e) });
    }
  }

  // Also the join path a redeemed owner invite takes from the "Create a
  // hub" self-host handoff (docs/docs/hub-creation-wizard.md §4) — no
  // separate join mechanism for that flow.
  async function handleAddHub(challengeToken?: string, applicationSeen = false) {
    setAddingHub(true);
    setAddHubError(null);
    try {
      if (!(await verifyLanFingerprint(hubUrl, expectedFingerprint))) {
        setAddHubError(t("hub.add_modal.fingerprint_mismatch"));
        return;
      }
      // A hub that asks joiners to apply shows its questions first, so this
      // is the moment to turn back, before any seat exists (join-forms.md).
      // A challenge token means the joiner already went past it.
      if (!challengeToken && !applicationSeen) {
        const form = await previewApplication(hubUrl);
        if (form && form.questions.length > 0) {
          const info = await previewHubInfo(hubUrl).catch(() => null);
          setApplicationPreview({ hubName: info?.name ?? hubUrl, form });
          return;
        }
      }
      const hub = await addHub(hubUrl, stableHandlers, {
        invite_code: inviteCode || undefined,
        challenge_token: challengeToken,
      });
      setHubs(listHubs());
      activateJoinedHub(hub.hub_id);
      setShowAddHub(false);
      setHubUrl("");
      setInviteCode("");
      setHubPreview({ state: "idle" });
      await loadHubData();
      void startIdentityLayer();
      const target = pendingDeepLinkTargetRef.current;
      if (target) {
        pendingDeepLinkTargetRef.current = null;
        await applyDeepLinkTarget(hub.hub_id, target);
      }
    } catch (e) {
      if (e instanceof ChallengeRequiredError) setAdmissionChallenge({ hubUrl: e.hubUrl, pubkey: e.pubkey });
      else {
        const key = joinRefusalKey(e);
        setAddHubError(key ? i18n.t(key) : errorText(e));
      }
    } finally {
      setAddingHub(false);
    }
  }

  return {
    hubUrl, setHubUrl, hubInput,
    inviteCode, setInviteCode,
    hubPreview, setHubPreview,
    addingHub,
    addHubError, setAddHubError,
    expectedFingerprint,
    showAddHub, setShowAddHub,
    admissionChallenge, setAdmissionChallenge,
    applicationPreview, setApplicationPreview,
    pendingDeepLinkTargetRef,
    handleHubUrlInput,
    handlePreviewHub,
    handleAddHub,
    findHubByUrl,
  };
}
