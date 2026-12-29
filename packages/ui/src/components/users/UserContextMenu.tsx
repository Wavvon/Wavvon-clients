import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { RoleInfo, User, PublicHubProfile, MemberHistoryEntry } from "../../types";
import { formatPubkey, formatDateTime } from "@wavvon/core";
import { safeRoleColor } from "../../utils/roleAppearance";
import { askConfirm } from "../ConfirmDialog";
import { TimedModeration } from "./TimedModeration";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

/** Platform-calling operations the roster context menu needs. Both clients
 * wire all of them; the optional ones hide their entry when unset. */
export interface UserContextMenuActions {
  listRoles: () => Promise<RoleInfo[]>;
  listUserRoles: (pubkey: string) => Promise<RoleInfo[]>;
  assignRole: (pubkey: string, roleId: string) => Promise<void>;
  removeRole: (pubkey: string, roleId: string) => Promise<void>;
  muteUser: (pubkey: string) => Promise<void>;
  kickUser: (pubkey: string) => Promise<void>;
  /** For good, or for `seconds`. */
  banUser: (pubkey: string, seconds?: number) => Promise<void>;
  timeoutUser: (pubkey: string, seconds: number) => Promise<void>;
  dm?: (user: User) => void;
  /** Why DMs and friends are off for this identity (no home hub): the entries stay, disabled, with the reason. */
  homeHubReason?: string;
  addFriend?: (user: User) => void;
  toggleBlock?: (pubkey: string) => void;
  fetchPublicProfile?: (pubkey: string) => Promise<PublicHubProfile | null>;
  /** What other hubs have said about this member (soft-flag ban entries and
   *  hard ones alike). Optional: a client that omits it simply shows nothing,
   *  which is what desktop does today. */
  fetchMemberHistory?: (pubkey: string) => Promise<MemberHistoryEntry[]>;
  joinHub?: (hubUrl: string, inviteCode: string) => void;
}

interface Props {
  user: User;
  publicKey: string | null;
  /** Whether the viewer holds a permission on this hub. */
  can: (permission: string) => boolean;
  /** Whether the viewer can manage roles (admin or manage_roles). Gates the roles section. */
  canManageRoles?: boolean;
  /** Highest priority among the viewer's own roles; only lower-priority roles are assignable (matches the hub guard). */
  myMaxPriority?: number;
  blockedUsers?: Set<string>;
  /** The open hub: someone of another hub is a visitor here, with no
   *  membership a kick could end. */
  activeHubId: string | null;
  position: { x: number; y: number };
  actions: UserContextMenuActions;
  onClose: () => void;
  /** Neutral confirmation; `undo` adds an Undo button. */
  onToast: (msg: string, undo?: () => void) => void;
  /** Failures; falls back to `onToast` when omitted. */
  onError?: (msg: string) => void;
  /** Called after a role is assigned/removed so the caller can refresh the member list. */
  onRolesChanged?: () => void;
}

export function UserContextMenu({
  user, publicKey, can, canManageRoles, myMaxPriority, blockedUsers,
  activeHubId, position, actions, onClose, onToast, onError = onToast, onRolesChanged,
}: Props) {
  const { t } = useTranslation();
  const pubkey = user.public_key;
  const displayName = user.display_name;
  const menuRef = useRef<HTMLDivElement>(null);
  const [roles, setRoles] = useState<RoleInfo[] | null>(null);
  const [rolesError, setRolesError] = useState<string | null>(null);
  const [assigned, setAssigned] = useState<Set<string>>(new Set());
  const [busyRole, setBusyRole] = useState<string | null>(null);
  const [profile, setProfile] = useState<PublicHubProfile | null | "loading">(actions.fetchPublicProfile ? "loading" : null);
  const [history, setHistory] = useState<MemberHistoryEntry[]>([]);
  const isSelf = pubkey === publicKey;
  const former = user.former === true;
  const visitor = !!user.hub_public_key && user.hub_public_key !== activeHubId;
  const canMute = !isSelf && !former && can("moderation.mute");
  const canKick = !isSelf && !former && can("moderation.kick");
  const canBan = !isSelf && can("moderation.ban.permanent");
  const canTimed = !isSelf && ((!former && can("moderation.timeout")) || can("moderation.ban.temporary"));

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Load the hub roles + this member's current roles when the viewer can
  // manage roles. Only roles below the viewer's own priority are assignable
  // (the hub rejects priority >= your own), and @everyone can't be granted.
  useEffect(() => {
    if (!canManageRoles) return;
    let cancelled = false;
    Promise.all([actions.listRoles(), actions.listUserRoles(pubkey)])
      .then(([all, mine]) => {
        if (cancelled) return;
        setRoles(all);
        setAssigned(new Set(mine.map((r) => r.id)));
      })
      .catch((e) => { if (!cancelled) setRolesError(errorText(e)); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManageRoles, pubkey]);

  useEffect(() => {
    if (!actions.fetchPublicProfile) return;
    let cancelled = false;
    setProfile("loading");
    actions.fetchPublicProfile(pubkey)
      .then((result) => { if (!cancelled) setProfile(result); })
      .catch(() => { if (!cancelled) setProfile(null); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pubkey]);

  // What other hubs have said about this member. Only fetched for someone who
  // could act on it — the endpoint is gated on ban permission anyway, and a
  // 403 per context-menu open would be noise. A failure leaves the list empty:
  // a moderator seeing nothing is the same as today, whereas an error banner
  // over a context menu would be worse than the information is valuable.
  useEffect(() => {
    if (!actions.fetchMemberHistory || !canBan || isSelf) {
      setHistory([]);
      return;
    }
    let cancelled = false;
    actions
      .fetchMemberHistory(pubkey)
      .then((entries) => { if (!cancelled) setHistory(entries); })
      .catch(() => { if (!cancelled) setHistory([]); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pubkey, canBan, isSelf]);

  // Clamp menu to viewport after render (re-run once roles arrive and grow it).
  useEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.right > window.innerWidth) el.style.left = `${Math.max(0, position.x - rect.width)}px`;
    if (rect.bottom > window.innerHeight) el.style.top = `${Math.max(0, position.y - rect.height)}px`;
  }, [position, roles]);

  async function handleCopyKey() {
    try {
      await navigator.clipboard.writeText(pubkey);
      onToast(t("user.ctx.key_copied"));
    } catch {
      onError(t("user.ctx.copy_failed"));
    }
    onClose();
  }

  async function handleKick() {
    // The menu closes first: left open, it sits over the dialog and takes its clicks.
    onClose();
    if (!(await askConfirm({ title: t("message.ctx.kick_confirm", { name: displayName ?? formatPubkey(pubkey) }), confirmLabel: t("message.ctx.kick"), danger: true }))) return;
    try {
      await actions.kickUser(pubkey);
      onToast(t("message.ctx.kicked"));
    } catch (e) {
      onError(hubErrorText(errorText(e)));
    }
  }

  async function handleBan() {
    // The menu closes first: left open, it sits over the dialog and takes its clicks.
    onClose();
    if (!(await askConfirm({ title: t("message.ctx.ban_confirm", { name: displayName ?? formatPubkey(pubkey) }), confirmLabel: t("message.ctx.ban"), danger: true }))) return;
    try {
      await actions.banUser(pubkey);
      onToast(t("message.ctx.banned"));
    } catch (e) {
      onError(hubErrorText(errorText(e)));
    }
  }

  function moderate(action: () => Promise<void>, done: string) {
    onClose();
    action().then(() => onToast(done), (e) => onError(hubErrorText(errorText(e))));
  }

  // Toggle a role without closing the menu (so several can be changed at once).
  async function toggleRole(role: RoleInfo) {
    if (busyRole) return;
    const has = assigned.has(role.id);
    setBusyRole(role.id);
    try {
      if (has) {
        await actions.removeRole(pubkey, role.id);
        setAssigned((prev) => { const n = new Set(prev); n.delete(role.id); return n; });
      } else {
        await actions.assignRole(pubkey, role.id);
        setAssigned((prev) => new Set(prev).add(role.id));
      }
      onRolesChanged?.();
    } catch (e) {
      onError(hubErrorText(errorText(e)));
    } finally {
      setBusyRole(null);
    }
  }

  const assignableRoles = (roles ?? [])
    .filter((r) => r.id !== "builtin-everyone" && (myMaxPriority === undefined || r.priority < myMaxPriority))
    .sort((a, b) => b.priority - a.priority);

  return (
    <div
      className="context-menu-overlay"
      onClick={onClose}
      onContextMenu={(e) => { e.preventDefault(); onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 9998 }}
    >
      <div
        ref={menuRef}
        className="context-menu"
        style={{ position: "fixed", top: position.y, left: position.x, zIndex: 9999, maxHeight: "80vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="context-menu-header">
          {displayName || formatPubkey(pubkey)}
        </div>

        {!isSelf && !former && actions.dm && (
          <button
            className="context-menu-item"
            disabled={!!actions.homeHubReason}
            title={actions.homeHubReason}
            onClick={() => { actions.dm!(user); onClose(); }}
          >
            {t("user.ctx.dm")}
            {actions.homeHubReason && <span> · {actions.homeHubReason}</span>}
          </button>
        )}
        {!isSelf && !former && actions.addFriend && (
          <button
            className="context-menu-item"
            disabled={!!actions.homeHubReason}
            title={actions.homeHubReason}
            onClick={() => { actions.addFriend!(user); onClose(); }}
          >
            {t("user.ctx.add_friend")}
            {actions.homeHubReason && <span> · {actions.homeHubReason}</span>}
          </button>
        )}

        <button className="context-menu-item" onClick={handleCopyKey}>
          {t("user.ctx.copy_key")}
        </button>

        {!isSelf && actions.toggleBlock && blockedUsers && (
          <button
            className="context-menu-item"
            onClick={() => {
              const wasBlocked = blockedUsers.has(pubkey);
              onClose();
              actions.toggleBlock!(pubkey);
              onToast(
                wasBlocked ? t("user.ctx.unblocked_feedback") : t("user.ctx.blocked_feedback"),
                wasBlocked ? undefined : () => actions.toggleBlock!(pubkey),
              );
            }}
          >
            {blockedUsers.has(pubkey) ? t("user.ctx.unblock") : t("user.ctx.block")}
          </button>
        )}

        {canManageRoles && !former && (
          <>
            <div className="context-menu-separator" />
            <div className="context-menu-header">{t("user.ctx.roles")}</div>
            {rolesError ? (
              <div className="context-menu-item muted" role="alert">{rolesError}</div>
            ) : roles === null ? (
              <div className="context-menu-item muted">{t("user.ctx.roles_loading")}</div>
            ) : assignableRoles.length === 0 ? (
              <div className="context-menu-item muted">{t("user.ctx.roles_empty")}</div>
            ) : (
              assignableRoles.map((role) => {
                const has = assigned.has(role.id);
                const color = safeRoleColor(role.color);
                return (
                  <label key={role.id} className="checkbox-label context-menu-subitem">
                    <input
                      type="checkbox"
                      checked={has}
                      disabled={busyRole === role.id}
                      onChange={() => toggleRole(role)}
                    />
                    {color && <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: color, flexShrink: 0, display: "inline-block" }} />}
                    {role.name}
                  </label>
                );
              })
            )}
          </>
        )}

        {canBan && history.length > 0 && (
          <>
            <div className="context-menu-separator" />
            {/* Shown immediately above the moderation actions on purpose:
                this is the moment the information is worth having, and
                somewhere else in the admin panel is somewhere nobody looks
                while deciding whether to ban someone. */}
            <div className="context-menu-label">
              {t("user.ctx.history_header", { count: history.length })}
            </div>
            {history.map((h) => (
              <div
                key={`${h.source_hub_pubkey}-${h.added_at}`}
                className={
                  h.policy === "hard-reject"
                    ? "context-menu-item muted danger"
                    : "context-menu-item muted"
                }
                title={`${h.source_hub_pubkey}\n${formatDateTime(h.added_at)}`}
              >
                {h.reason?.trim()
                  ? h.reason
                  : t("user.ctx.history_no_reason")}
              </div>
            ))}
          </>
        )}

        {(canMute || canKick || canBan || canTimed) && (
          <>
            <div className="context-menu-separator" />
            {canMute && <button className="context-menu-item" onClick={() => moderate(() => actions.muteUser(pubkey), t("message.ctx.muted"))}>{t("message.ctx.mute")}</button>}
            {canTimed && (
              <TimedModeration
                name={displayName ?? formatPubkey(pubkey)}
                former={former}
                can={can}
                run={moderate}
                onClose={onClose}
                onTimeout={(seconds) => actions.timeoutUser(pubkey, seconds)}
                onBan={(seconds) => actions.banUser(pubkey, seconds)}
              />
            )}
            {canKick && (
              <button className="context-menu-item danger" disabled={visitor} title={visitor ? t("message.ctx.kick_visitor", { hub: user.hub_name ?? "" }) : undefined} onClick={handleKick}>
                {t("message.ctx.kick")}
                {visitor && <span> · {t("message.ctx.kick_visitor", { hub: user.hub_name ?? "" })}</span>}
              </button>
            )}
            {canBan && <button className="context-menu-item danger" onClick={handleBan}>{t("message.ctx.ban")}</button>}
          </>
        )}

        {profile === "loading" && (
          <div className="context-menu-item muted">{t("user.ctx.loading_profile")}</div>
        )}
        {profile !== "loading" && profile !== null && profile.public_hubs.length > 0 && (
          <>
            <div className="their-hubs-header">{t("user.ctx.their_hubs")}</div>
            {profile.public_hubs.map((hub) => (
              <button
                key={hub.hub_url}
                className="their-hub-item"
                onClick={() => {
                  onClose();
                  actions.joinHub?.(hub.hub_url, "");
                }}
              >
                {hub.hub_name}
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
