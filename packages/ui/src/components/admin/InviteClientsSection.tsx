import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { components } from "@wavvon/sdk";
import { useConfirm } from "../ConfirmDialog";
import { SettingsListRow } from "../settings/SettingsListRow";
import { SettingsCard } from "../settings/voice/SettingsCard";

export type InviteClient = components["schemas"]["InviteClient"];
export type InviteClientKind = InviteClient["kind"];

export interface InviteClientInput {
  name: string;
  kind: InviteClientKind;
  /** The http(s) address of a `web` entry; empty for an `app` entry. */
  address: string;
  recommended: boolean;
}

/** `/admin/invite-clients*` (hub.settings). Each rejects with the hub's own
 *  words, which the section shows as they are. */
export interface InviteClientsActions {
  list: () => Promise<InviteClient[]>;
  create: (input: InviteClientInput) => Promise<InviteClient>;
  update: (id: string, input: InviteClientInput) => Promise<InviteClient>;
  remove: (id: string) => Promise<void>;
  /** Every entry's id, in the new order; answers the list as it now stands. */
  reorder: (ids: string[]) => Promise<InviteClient[]>;
}

/** The hub's own cap (`MAX_ENTRIES` in its invite_clients route). */
export const MAX_INVITE_CLIENTS = 20;

/** The ids with the entry at `index` moved by `delta`, or null when it cannot move. */
export function moveInviteClient(ids: string[], index: number, delta: -1 | 1): string[] | null {
  const to = index + delta;
  if (index < 0 || index >= ids.length || to < 0 || to >= ids.length) return null;
  const next = [...ids];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** What to send for a form: an app entry takes no address, whatever was typed. */
export function inviteClientBody(draft: InviteClientInput): InviteClientInput {
  return {
    name: draft.name.trim(),
    kind: draft.kind,
    address: draft.kind === "app" ? "" : draft.address.trim(),
    recommended: draft.recommended,
  };
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const EMPTY: InviteClientInput = { name: "", kind: "web", address: "", recommended: false };

function EntryForm({ value, onChange, disabled, idPrefix }: {
  value: InviteClientInput;
  onChange: (v: InviteClientInput) => void;
  disabled: boolean;
  idPrefix: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="st-field-row">
      <input
        type="text"
        value={value.name}
        onChange={(e) => onChange({ ...value, name: e.target.value })}
        placeholder={t("hub.admin.invite_clients.name")}
        aria-label={t("hub.admin.invite_clients.name")}
        disabled={disabled}
      />
      <select
        value={value.kind}
        onChange={(e) => onChange({ ...value, kind: e.target.value as InviteClientKind })}
        aria-label={t("hub.admin.invite_clients.kind")}
        className="lk-select"
        disabled={disabled}
      >
        <option value="web">{t("hub.admin.invite_clients.kind_web")}</option>
        <option value="app">{t("hub.admin.invite_clients.kind_app")}</option>
      </select>
      <input
        type="url"
        value={value.kind === "app" ? "" : value.address}
        onChange={(e) => onChange({ ...value, address: e.target.value })}
        placeholder={value.kind === "app" ? t("hub.admin.invite_clients.address_app") : t("hub.admin.invite_clients.address")}
        aria-label={t("hub.admin.invite_clients.address")}
        disabled={disabled || value.kind === "app"}
      />
      <label htmlFor={`${idPrefix}-recommended`}>
        <input
          id={`${idPrefix}-recommended`}
          type="checkbox"
          checked={value.recommended}
          onChange={(e) => onChange({ ...value, recommended: e.target.checked })}
          disabled={disabled}
        />
        {" "}{t("hub.admin.invite_clients.recommended")}
      </label>
    </div>
  );
}

interface Props {
  /** Present on a hub advertising `invite.clients`, for a viewer holding `hub.settings`. */
  actions?: InviteClientsActions;
  /** Why the section cannot be used, when `actions` is absent. */
  disabledReason?: string;
}

/** H-Inviti, "Open with...": the clients an invite link offers, in order. */
export function InviteClientsSection({ actions, disabledReason }: Props) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [entries, setEntries] = useState<InviteClient[]>([]);
  const [draft, setDraft] = useState<InviteClientInput>(EMPTY);
  const [editing, setEditing] = useState<{ id: string; value: InviteClientInput } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const off = !actions;

  async function load() {
    if (!actions) return;
    try {
      setEntries(await actions.list());
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => { void load(); }, [actions]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const add = () => run(async () => {
    await actions!.create(inviteClientBody(draft));
    setDraft(EMPTY);
    await load();
  });

  const save = () => run(async () => {
    if (!editing) return;
    await actions!.update(editing.id, inviteClientBody(editing.value));
    setEditing(null);
    await load();
  });

  const move = (index: number, delta: -1 | 1) => run(async () => {
    const ids = moveInviteClient(entries.map((e) => e.id), index, delta);
    if (ids) setEntries(await actions!.reorder(ids));
  });

  const remove = async (entry: InviteClient) => {
    if (!(await confirm({ title: t("hub.admin.invite_clients.remove_confirm", { name: entry.name }), confirmLabel: t("hub.admin.invite_clients.remove"), danger: true }))) return;
    await run(async () => {
      await actions!.remove(entry.id);
      if (editing?.id === entry.id) setEditing(null);
      await load();
    });
  };

  const full = entries.length >= MAX_INVITE_CLIENTS;

  return (
    <div className="vs-group invite-clients-section">
      {dialog}
      <h2 className="vs-group-title">{t("hub.admin.invite_clients.title")}</h2>
      <p className="vs-row-desc">{t("hub.admin.invite_clients.lead")}</p>
      {off && <p className="muted" role="note">{disabledReason ?? t("hub.admin.locked.capability")}</p>}
      <SettingsCard>
        {entries.map((entry, i) => (
          <SettingsListRow
            key={entry.id}
            title={entry.recommended ? t("hub.admin.invite_clients.recommended_title", { name: entry.name }) : entry.name}
            description={entry.kind === "app" ? t("hub.admin.invite_clients.app_description") : entry.address}
            extra={editing?.id === entry.id ? (
              <>
                <EntryForm value={editing.value} onChange={(value) => setEditing({ id: entry.id, value })} disabled={busy} idPrefix={`invite-client-${entry.id}`} />
                <div className="st-actions">
                  <button type="button" className="btn-small" onClick={() => void save()} disabled={busy || !editing.value.name.trim()}>
                    {t("hub.admin.invite_clients.save")}
                  </button>
                  <button type="button" className="btn-small" onClick={() => setEditing(null)} disabled={busy}>
                    {t("hub.admin.invite_clients.cancel")}
                  </button>
                </div>
              </>
            ) : undefined}
          >
            <button type="button" className="btn-small" aria-label={t("hub.admin.invite_clients.move_up", { name: entry.name })} onClick={() => void move(i, -1)} disabled={off || busy || i === 0}>↑</button>
            <button type="button" className="btn-small" aria-label={t("hub.admin.invite_clients.move_down", { name: entry.name })} onClick={() => void move(i, 1)} disabled={off || busy || i === entries.length - 1}>↓</button>
            <button
              type="button"
              className="btn-small"
              onClick={() => setEditing({ id: entry.id, value: { name: entry.name, kind: entry.kind, address: entry.address, recommended: entry.recommended } })}
              disabled={off || busy}
            >
              {t("hub.admin.invite_clients.edit")}
            </button>
            <button type="button" className="btn-small danger" onClick={() => void remove(entry)} disabled={off || busy}>
              {t("hub.admin.invite_clients.remove")}
            </button>
          </SettingsListRow>
        ))}
        {!off && entries.length === 0 && <p className="muted">{t("hub.admin.invite_clients.empty")}</p>}
        <EntryForm value={draft} onChange={setDraft} disabled={off || busy || full} idPrefix="invite-client-new" />
        <div className="st-actions">
          <button
            type="button"
            className="btn-small"
            onClick={() => void add()}
            disabled={off || busy || full || !draft.name.trim() || (draft.kind === "web" && !draft.address.trim())}
          >
            {t("hub.admin.invite_clients.add")}
          </button>
        </div>
        {full && <p className="muted">{t("hub.admin.invite_clients.full", { count: MAX_INVITE_CLIENTS })}</p>}
      </SettingsCard>
      {error && <p className="vs-error" role="alert">{error}</p>}
    </div>
  );
}
