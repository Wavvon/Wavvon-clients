import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatPubkey } from "@wavvon/core";
import { Avatar } from "../../Avatar";
import { SmallMenu } from "../SmallMenu";

export interface AccountRowData {
  id: string;
  label: string | null;
  /** What to show when it has no label. */
  name: string;
  /** The key to show and copy: the identity hubs know this account by. */
  publicKey: string;
  active: boolean;
  /** Holds its master seed, so an exported file restores this identity (a
   *  paired device holds a subkey, which would restore a different one). */
  exportable: boolean;
}

export interface AccountRowActions {
  /** Why switching is refused right now (in voice, cooling down), or null. */
  switchBlockedReason?: string | null;
  onSwitch: (id: string) => void;
  onExport: (id: string) => void;
  onRename: (id: string, label: string) => void;
  onRemove: (id: string) => void;
  /** The new order, every id. */
  onReorder: (ids: string[]) => void;
}

/**
 * One row per account on this device, drawn as U-Account shows them: the one in
 * use offers Rename, the others "Use this" and "More". What the old list had
 * beyond that (copy the key, export, remove, reorder) is under "More", and for
 * the account in use under its name. Rows still drag to reorder.
 */
export function AccountRows({ accounts, switchBlockedReason, onSwitch, onExport, onRename, onRemove, onReorder }: { accounts: AccountRowData[] } & AccountRowActions) {
  const { t } = useTranslation();
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const ids = accounts.map((a) => a.id);

  function move(from: string, to: string) {
    if (from === to) return;
    const next = ids.filter((id) => id !== from);
    next.splice(next.indexOf(to) + (ids.indexOf(from) < ids.indexOf(to) ? 1 : 0), 0, from);
    onReorder(next);
  }

  function step(id: string, by: -1 | 1) {
    const j = ids.indexOf(id) + by;
    if (j >= 0 && j < ids.length) move(id, ids[j]);
  }

  function copy(a: AccountRowData) {
    navigator.clipboard.writeText(a.publicKey).catch(() => {});
    setCopiedId(a.id);
    setTimeout(() => setCopiedId((v) => (v === a.id ? null : v)), 2000);
  }

  function startRename(a: AccountRowData) {
    setRenamingId(a.id);
    setDraft(a.label ?? "");
  }

  function commitRename(a: AccountRowData) {
    const label = draft.trim().slice(0, 48);
    setRenamingId(null);
    if (label && label !== (a.label ?? "")) onRename(a.id, label);
  }

  const last = accounts.length <= 1;

  return (
    <ul className="st-rows" aria-label={t("settings.account.accounts.label")}>
      {accounts.map((a) => {
        const detail = (
          <div className="st-row-detail">
            <button type="button" className="account-list-key" title={t("settings.account.accounts.key_click_to_copy")} onClick={() => copy(a)}>
              {copiedId === a.id ? t("settings.account.pubkey.copied") : formatPubkey(a.publicKey)}
            </button>
            {a.exportable && (
              <button type="button" className="btn-small" onClick={() => onExport(a.id)}>{t("settings.account.page.more_export")}</button>
            )}
            <button type="button" className="btn-small danger" disabled={last} title={last ? t("settings.account.accounts.last_account_title") : undefined} onClick={() => onRemove(a.id)}>
              {t("settings.account.accounts.remove")}
            </button>
          </div>
        );
        return (
          <li
            key={a.id}
            className={`vs-row-group st-account${dragId === a.id ? " dragging" : ""}${overId === a.id && dragId && dragId !== a.id ? " drop-target" : ""}`}
            draggable={renamingId !== a.id}
            tabIndex={0}
            title={t("settings.account.accounts.reorder_hint")}
            onDragStart={() => setDragId(a.id)}
            onDragEnd={() => { setDragId(null); setOverId(null); }}
            onDragOver={(e) => { e.preventDefault(); if (overId !== a.id) setOverId(a.id); }}
            onDrop={(e) => { e.preventDefault(); if (dragId) move(dragId, a.id); setDragId(null); setOverId(null); }}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget || !e.altKey) return;
              if (e.key === "ArrowUp") { e.preventDefault(); step(a.id, -1); }
              if (e.key === "ArrowDown") { e.preventDefault(); step(a.id, 1); }
            }}
          >
            <div className="vs-row">
              <div className="vs-row-main">
                <Avatar name={a.name} pubkey={a.publicKey} size={36} self={a.active} />
                <div className="vs-row-text">
                  {renamingId === a.id ? (
                    <input
                      type="text"
                      autoFocus
                      value={draft}
                      maxLength={48}
                      placeholder={t("settings.account.accounts.rename_placeholder")}
                      aria-label={t("settings.account.accounts.rename_title")}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => commitRename(a)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitRename(a);
                        if (e.key === "Escape") setRenamingId(null);
                      }}
                    />
                  ) : a.active ? (
                    <button type="button" className="st-name-toggle" aria-expanded={openId === a.id} onClick={() => setOpenId(openId === a.id ? null : a.id)}>
                      {a.name}
                    </button>
                  ) : (
                    <span className="vs-row-title">{a.name}</span>
                  )}
                  {a.active && <span className="vs-row-desc">{t("settings.account.page.in_use")}</span>}
                </div>
              </div>
              <div className="vs-row-control st-actions">
                {a.active ? (
                  <button type="button" className="btn-small" onMouseDown={(e) => e.preventDefault()} onClick={() => startRename(a)}>
                    {t("settings.account.page.rename")}
                  </button>
                ) : (
                  <>
                    <button type="button" className="btn-small" disabled={!!switchBlockedReason} title={switchBlockedReason ?? undefined} onClick={() => onSwitch(a.id)}>
                      {t("settings.account.page.use")}
                    </button>
                    <SmallMenu
                      label={t("settings.account.page.more")}
                      items={[
                        { label: t("settings.account.page.rename"), onSelect: () => startRename(a) },
                        ...(a.exportable ? [{ label: t("settings.account.page.more_export"), onSelect: () => onExport(a.id) }] : []),
                        { label: copiedId === a.id ? t("settings.account.pubkey.copied") : t("settings.account.page.more_copy_key"), onSelect: () => copy(a) },
                        { label: t("settings.account.page.more_up"), onSelect: () => step(a.id, -1), disabled: ids.indexOf(a.id) === 0 },
                        { label: t("settings.account.page.more_down"), onSelect: () => step(a.id, 1), disabled: ids.indexOf(a.id) === ids.length - 1 },
                        { label: t("settings.account.accounts.remove"), onSelect: () => onRemove(a.id), danger: true, disabled: last },
                      ]}
                    />
                  </>
                )}
              </div>
            </div>
            {a.active && openId === a.id && <div className="vs-row-extra">{detail}</div>}
          </li>
        );
      })}
    </ul>
  );
}
