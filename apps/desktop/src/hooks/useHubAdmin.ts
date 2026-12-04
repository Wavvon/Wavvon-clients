import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type {
  Hub,
  RoleInfo,
  MemberAdminInfo,
  MuteInfo,
  BanInfo,
  InviteInfo,
  PendingUser,
} from "../types";
import { askConfirm, type HubAdminTab, type NameColorMode, type SurveyResponseAdmin } from "@wavvon/ui";
import i18n from "@wavvon/i18n";

interface UseHubAdminParams {
  activeHubId: string | null;
  hubs: Hub[];
  setHubs: (updater: (prev: Hub[]) => Hub[]) => void;
  setError: (msg: string) => void;
  setToast: (msg: string) => void;
  /** A member was kicked or banned: the caller's own member list is stale. */
  onMemberRemoved?: (publicKey: string) => void;
}

export function useHubAdmin({
  activeHubId,
  hubs,
  setHubs,
  setError,
  setToast,
  onMemberRemoved,
}: UseHubAdminParams) {
  const [showHubAdmin, setShowHubAdmin] = useState(false);
  const [hubAdminTab, setHubAdminTab] = useState<HubAdminTab>("overview");
  const [myRoles, setMyRoles] = useState<RoleInfo[]>([]);
  const [myApprovalStatus, setMyApprovalStatus] = useState<
    "approved" | "pending" | "unknown"
  >("unknown");
  const [adminHubName, setAdminHubName] = useState("");
  const [adminHubDescription, setAdminHubDescription] = useState("");
  const [adminHubIcon, setAdminHubIcon] = useState("");
  const [adminWelcomeLabel, setAdminWelcomeLabel] = useState("");
  const [adminFarewellLabel, setAdminFarewellLabel] = useState("");
  const [adminWelcomeInviteUrl, setAdminWelcomeInviteUrl] = useState("");
  const [adminMembers, setAdminMembers] = useState<MemberAdminInfo[]>([]);
  const [adminBans, setAdminBans] = useState<BanInfo[]>([]);
  const [adminMutes, setAdminMutes] = useState<MuteInfo[]>([]);
  const [adminInvites, setAdminInvites] = useState<InviteInfo[]>([]);
  const [requireApproval, setRequireApproval] = useState(false);
  const [minSecurityLevel, setMinSecurityLevel] = useState(0);
  const [maxChannelDepth, setMaxChannelDepth] = useState(0);
  const [maxAttachmentBytes, setMaxAttachmentBytes] = useState(3 * 1024 * 1024);
  const [hubTimezone, setHubTimezone] = useState("");
  const [birthdaysEnabled, setBirthdaysEnabled] = useState(true);
  const [nameColorMode, setNameColorMode] = useState<NameColorMode>("role_over_user");
  const [afkChannelId, setAfkChannelId] = useState("");
  const [afkTimeoutSecs, setAfkTimeoutSecs] = useState(300);
  const [pendingMembers, setPendingMembers] = useState<PendingUser[]>([]);
  const [hubListed, setHubListedState] = useState(false);

  const isAdmin = myRoles.some((r) => r.id === "builtin-owner");

  function activeHubUrl(): string {
    return hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? "";
  }

  async function openHubAdmin() {
    setShowHubAdmin(true);
    setHubAdminTab("overview");
    try {
      const branding = await invoke<{
        name: string;
        description: string | null;
        icon: string | null;
        welcome_label: string | null;
        farewell_label: string | null;
        welcome_invite_url: string | null;
      }>("get_hub_branding");
      setAdminHubName(branding.name);
      setAdminHubDescription(branding.description ?? "");
      setAdminHubIcon(branding.icon ?? "");
      setAdminWelcomeLabel(branding.welcome_label ?? "");
      setAdminFarewellLabel(branding.farewell_label ?? "");
      setAdminWelcomeInviteUrl(branding.welcome_invite_url ?? "");

      const settings = await invoke<{
        require_approval: boolean;
        invite_only: boolean;
        min_security_level: number;
        max_channel_depth: number;
        timezone?: string | null;
        birthdays_enabled?: boolean;
        afk_channel_id?: string | null;
        afk_timeout_secs?: number;
        name_color_mode?: NameColorMode;
        max_attachment_bytes?: number;
      }>("get_hub_settings");
      setRequireApproval(settings.require_approval);
      setMinSecurityLevel(settings.min_security_level ?? 0);
      setMaxChannelDepth(settings.max_channel_depth ?? 0);
      setHubTimezone(settings.timezone ?? "");
      setBirthdaysEnabled(settings.birthdays_enabled ?? true);
      setAfkChannelId(settings.afk_channel_id ?? "");
      setAfkTimeoutSecs(settings.afk_timeout_secs ?? 300);
      setNameColorMode(settings.name_color_mode ?? "role_over_user");
      setMaxAttachmentBytes(settings.max_attachment_bytes ?? 3 * 1024 * 1024);
    } catch (e) {
      setError(String(e));
    }
    const hubUrl = activeHubUrl();
    if (hubUrl) {
      try {
        const res = await fetch(hubUrl + "/federation/listing");
        const data: { listed?: boolean } = await res.json();
        if (typeof data.listed === "boolean") setHubListedState(data.listed);
      } catch { /* ignore */ }
    }
  }

  async function openHubAdminInvites() {
    await openHubAdmin();
    setHubAdminTab("invites");
  }

  async function handleSaveHubBranding() {
    try {
      await invoke("update_hub_branding", {
        name: adminHubName.trim() || null,
        description: adminHubDescription,
        icon: adminHubIcon,
        requireApproval,
        minSecurityLevel,
        maxChannelDepth,
        welcomeLabel: adminWelcomeLabel,
        farewellLabel: adminFarewellLabel,
        welcomeInviteUrl: adminWelcomeInviteUrl,
        timezone: hubTimezone,
        birthdaysEnabled,
        afkChannelId,
        afkTimeoutSecs,
        nameColorMode,
        maxAttachmentBytes,
      });
      const refreshed = await invoke<Hub[]>("list_hubs");
      setHubs(() => refreshed);
    } catch (e) {
      throw new Error(String(e));
    }
  }

  async function handleHubListedChange(next: boolean) {
    try {
      await invoke("set_hub_listed", { hubUrl: activeHubUrl(), listed: next });
      setHubListedState(next);
    } catch (e) {
      setError(String(e));
    }
  }

  async function refreshPending() {
    try {
      const p = await invoke<PendingUser[]>("list_pending_members");
      setPendingMembers(p);
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleRejectMember(publicKey: string, reason: string) {
    await invoke("reject_member", { targetPublicKey: publicKey, reason: reason || null });
    await refreshPending();
  }

  const loadApplication = (publicKey: string) =>
    invoke<SurveyResponseAdmin | null>("application_response", { targetPublicKey: publicKey });

  async function handleApproveMember(publicKey: string) {
    try {
      await invoke("approve_member", { targetPublicKey: publicKey });
      setToast(i18n.t("toast.member_approved"));
      await refreshPending();
      await refreshMembers();
    } catch (e) {
      setError(String(e));
    }
  }

  async function refreshMembers() {
    try {
      const m = await invoke<MemberAdminInfo[]>("list_hub_members");
      setAdminMembers(m);
    } catch (e) {
      setError(String(e));
    }
  }

  // Member actions throw on failure and resolve `false` when a prompt is
  // dismissed: HubAdminPage reports either. A dismissed reason prompt
  // (null) backs out; an empty one means "no reason".
  async function handleKickMember(publicKey: string) {
    const reason = prompt("Reason for kick (optional)");
    if (reason === null) return false;
    await invoke("kick_user_cmd", { targetPublicKey: publicKey, reason: reason.trim() || null });
    removeMember(publicKey);
  }

  async function handleBanMember(publicKey: string) {
    const reason = prompt("Reason for ban (optional)");
    if (reason === null || !(await askConfirm({ title: i18n.t("confirm.ban_user"), confirmLabel: i18n.t("hub.admin.members.ban"), danger: true }))) return false;
    await invoke("ban_user_cmd", { targetPublicKey: publicKey, reason: reason.trim() || null });
    removeMember(publicKey);
  }

  function removeMember(publicKey: string) {
    setAdminMembers((prev) => prev.filter((m) => m.public_key !== publicKey));
    onMemberRemoved?.(publicKey);
    void refreshMembers();
  }

  async function refreshMutes() {
    try {
      setAdminMutes(await invoke<MuteInfo[]>("list_mutes"));
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleMuteMember(publicKey: string) {
    const reason = prompt("Reason for mute (optional)");
    if (reason === null) return false;
    await invoke("mute_user_cmd", { targetPublicKey: publicKey, reason: reason.trim() || null });
    await refreshMutes();
  }

  async function handleUnmuteMember(publicKey: string) {
    await invoke("unmute_user_cmd", { targetPublicKey: publicKey });
    await refreshMutes();
  }

  async function handleTimeoutMember(publicKey: string) {
    const durationStr = prompt("Timeout duration in minutes (1-1440)", "10");
    if (!durationStr) return false;
    const minutes = Number(durationStr);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) throw new Error(i18n.t("errors.invalid_duration"));
    const reason = prompt("Reason (optional)");
    if (reason === null) return false;
    await invoke("timeout_user_cmd", {
      targetPublicKey: publicKey,
      durationSeconds: Math.floor(minutes * 60),
      reason: reason.trim() || null,
    });
    await refreshMutes();
  }

  async function refreshBans() {
    try {
      const b = await invoke<BanInfo[]>("list_bans");
      setAdminBans(b);
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleUnban(publicKey: string) {
    if (!(await askConfirm({ title: i18n.t("confirm.unban_user"), confirmLabel: i18n.t("hub.admin.bans.unban"), danger: true }))) return;
    try {
      await invoke("unban_user", { targetPublicKey: publicKey });
      setToast(i18n.t("toast.unbanned"));
      await refreshBans();
    } catch (e) {
      setError(String(e));
    }
  }

  async function refreshInvites() {
    try {
      const i = await invoke<InviteInfo[]>("list_invites");
      setAdminInvites(i);
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleCreateInvite(
    maxUses: number | null,
    expiresInSeconds: number | null,
    grantRoleId: string | null,
    boundPubkey?: string | null,
    code?: string | null,
  ) {
    // A refusal (a taken code) goes back to the form, which shows it beside
    // the field instead of in the error banner.
    await invoke<InviteInfo>("create_invite", {
      maxUses,
      expiresInSeconds,
      grantRoleId,
      boundPubkey: boundPubkey ?? null,
      code: code ?? null,
    });
    await refreshInvites();
    setToast(i18n.t("toast.invite_created"));
  }

  async function handleRevokeInvite(code: string) {
    if (!(await askConfirm({ title: i18n.t("confirm.revoke_invite", { code }), confirmLabel: i18n.t("confirm.yes_revoke"), danger: true }))) return;
    try {
      await invoke("revoke_invite", { code });
      await refreshInvites();
      setToast(i18n.t("toast.invite_revoked"));
    } catch (e) {
      setError(String(e));
    }
  }

  function loadAdminTabData(tab: HubAdminTab, refreshVoiceMutes: () => void) {
    if (tab === "members") {
      refreshMembers();
      refreshPending();
      refreshVoiceMutes();
      refreshMutes();
    } else if (tab === "bans") {
      refreshBans();
    } else if (tab === "invites") {
      refreshInvites();
    }
  }

  return {
    showHubAdmin,
    setShowHubAdmin,
    hubAdminTab,
    setHubAdminTab,
    myRoles,
    setMyRoles,
    myApprovalStatus,
    setMyApprovalStatus,
    adminHubName,
    setAdminHubName,
    adminHubDescription,
    setAdminHubDescription,
    adminHubIcon,
    setAdminHubIcon,
    adminWelcomeLabel,
    adminFarewellLabel,
    setAdminFarewellLabel,
    setAdminWelcomeLabel,
    adminWelcomeInviteUrl,
    setAdminWelcomeInviteUrl,
    adminMembers,
    adminBans,
    adminInvites,
    requireApproval,
    setRequireApproval,
    minSecurityLevel,
    setMinSecurityLevel,
    maxChannelDepth,
    setMaxChannelDepth,
    maxAttachmentBytes,
    setMaxAttachmentBytes,
    hubTimezone,
    setHubTimezone,
    birthdaysEnabled,
    setBirthdaysEnabled,
    nameColorMode,
    setNameColorMode,
    afkChannelId,
    setAfkChannelId,
    afkTimeoutSecs,
    setAfkTimeoutSecs,
    pendingMembers,
    hubListed,
    onHubListedChange: handleHubListedChange,
    isAdmin,
    openHubAdmin,
    openHubAdminInvites,
    handleSaveHubBranding,
    refreshPending,
    handleApproveMember,
    handleRejectMember,
    loadApplication,
    refreshMembers,
    handleKickMember,
    handleBanMember,
    handleMuteMember,
    handleUnmuteMember,
    adminMutes,
    handleTimeoutMember,
    refreshBans,
    handleUnban,
    refreshInvites,
    handleCreateInvite,
    handleRevokeInvite,
    loadAdminTabData,
  };
}
