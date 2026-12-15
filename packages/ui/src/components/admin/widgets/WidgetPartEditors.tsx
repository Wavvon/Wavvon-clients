import { useTranslation } from "react-i18next";
import type { InviteInfo } from "../../../types";
import { Switch } from "../../settings/Switch";
import { InvitePicker } from "../InvitePicker";
import { DEFAULT_ACCENT, LABEL_MAX, WIDGET_DEFAULT_WORDS, WIDGET_MODES, movePart } from "./widgetModel";
import { WidgetNumberInput } from "./WidgetNumberInput";
import type { PartId, WidgetInput } from "./widgetModel";

const MODE_LABEL = {
  counts: "hub.admin.widget.mode_counts",
  names: "hub.admin.widget.mode_names",
  voice: "hub.admin.widget.mode_voice",
} as const;

export interface VoiceRoom {
  id: string;
  name: string;
}

interface EditorProps {
  draft: WidgetInput;
  onChange: (patch: Partial<WidgetInput>) => void;
  /** Why the labels and the order cannot be changed on this hub; absent when they can. */
  layoutReason?: string;
}

/** A label the admin writes; empty shows the page's English word, given as the placeholder. */
function LabelField({ label, value, fallback, reason, onChange }: { label: string; value: string | null; fallback: string; reason?: string; onChange: (v: string | null) => void }) {
  return (
    <label className="wg-field">
      <span>{label}</span>
      <input
        type="text"
        maxLength={LABEL_MAX}
        value={value ?? ""}
        placeholder={fallback}
        disabled={!!reason}
        title={reason}
        onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}
      />
    </label>
  );
}

/** Up and down for one part: the keyboard's way to do what dragging in the preview does. */
export function PartMove({ part, draft, onChange, layoutReason }: EditorProps & { part: PartId }) {
  const { t } = useTranslation();
  const i = draft.order.indexOf(part);
  const beside = part === "button" && draft.button_place === "header";
  const reason = layoutReason ?? (beside ? t("hub.admin.widgets.move_beside") : undefined);
  return (
    <div className="wg-move" role="group" aria-label={t("hub.admin.widgets.position")}>
      <span className="wg-move-label">{t("hub.admin.widgets.position")}</span>
      <button type="button" className="btn-small" disabled={!!reason || i <= 0} title={reason} onClick={() => onChange({ order: movePart(draft.order, part, -1) })}>
        {t("hub.admin.widgets.move_up")}
      </button>
      <button type="button" className="btn-small" disabled={!!reason || i < 0 || i >= draft.order.length - 1} title={reason} onClick={() => onChange({ order: movePart(draft.order, part, 1) })}>
        {t("hub.admin.widgets.move_down")}
      </button>
    </div>
  );
}

export function HeaderEditor({ draft, onChange, layoutReason }: EditorProps) {
  const { t } = useTranslation();
  return (
    <div className="wg-editor">
      <label className="wg-field wg-field-inline">
        <span>{t("hub.admin.widgets.show_banner")}</span>
        <Switch label={t("hub.admin.widgets.show_banner")} checked={draft.show_banner} onChange={(v) => onChange({ show_banner: v })} />
      </label>
      <LabelField
        label={t("hub.admin.widgets.online_label")}
        value={draft.online_label}
        fallback={WIDGET_DEFAULT_WORDS.online}
        reason={layoutReason}
        onChange={(v) => onChange({ online_label: v })}
      />
    </div>
  );
}

export function WhoEditor({ draft, onChange, rooms, layoutReason }: EditorProps & { rooms: VoiceRoom[] }) {
  const { t } = useTranslation();
  const chosen = draft.voice_rooms;
  const toggle = (id: string, on: boolean) => {
    const set = new Set(chosen ?? []);
    if (on) set.add(id); else set.delete(id);
    onChange({ voice_rooms: [...set] });
  };
  return (
    <div className="wg-editor">
      <label className="wg-field">
        <span>{t("hub.admin.widgets.mode")}</span>
        <select value={draft.mode} onChange={(e) => onChange({ mode: e.target.value as WidgetInput["mode"] })}>
          {WIDGET_MODES.map((m) => <option key={m} value={m}>{t(MODE_LABEL[m])}</option>)}
        </select>
      </label>
      <label className="wg-field wg-field-inline">
        <span>{t("hub.admin.widgets.avatars")}</span>
        <Switch label={t("hub.admin.widgets.avatars")} checked={draft.avatars} onChange={(v) => onChange({ avatars: v })} />
      </label>
      <label className="wg-field">
        <span>{t("hub.admin.widgets.max_names")}</span>
        <WidgetNumberInput label={t("hub.admin.widgets.max_names")} value={draft.max_names} min={1} max={100} onChange={(v) => onChange({ max_names: v })} />
      </label>
      <LabelField
        label={t("hub.admin.widgets.more_label")}
        value={draft.more_label}
        fallback={WIDGET_DEFAULT_WORDS.more}
        reason={layoutReason}
        onChange={(v) => onChange({ more_label: v })}
      />
      <fieldset className="wg-field wg-rooms" disabled={draft.mode !== "voice"}>
        <legend>{t("hub.admin.widgets.voice_rooms")}</legend>
        {draft.mode !== "voice" && <p className="wg-note wg-reason">{t("hub.admin.widgets.voice_rooms_reason", { mode: t(MODE_LABEL.voice) })}</p>}
        <label className="wg-check">
          <input type="radio" name="wg-rooms" checked={chosen === null} onChange={() => onChange({ voice_rooms: null })} />
          {t("hub.admin.widgets.rooms_all")}
        </label>
        <label className="wg-check">
          <input type="radio" name="wg-rooms" checked={chosen !== null} onChange={() => onChange({ voice_rooms: [] })} />
          {t("hub.admin.widgets.rooms_chosen")}
        </label>
        {chosen !== null && (
          <ul className="wg-room-list">
            {rooms.map((r) => (
              <li key={r.id}>
                <label className="wg-check">
                  <input type="checkbox" checked={chosen.includes(r.id)} onChange={(e) => toggle(r.id, e.target.checked)} />
                  {r.name}
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>
    </div>
  );
}

export function ButtonEditor({ draft, onChange, invites, onCreateInvite }: EditorProps & { invites: InviteInfo[]; onCreateInvite?: () => Promise<InviteInfo | void> }) {
  const { t } = useTranslation();
  return (
    <div className="wg-editor">
      <div className="wg-field">
        <span>{t("hub.admin.widgets.invite")}</span>
        <InvitePicker
          label={t("hub.admin.widgets.invite")}
          invites={invites}
          value={draft.invite_code}
          onChange={(code) => onChange({ invite_code: code })}
          createLabel={t("hub.admin.visibility.create_widget_invite")}
          onCreate={onCreateInvite}
        />
      </div>
      <label className="wg-field">
        <span>{t("hub.admin.widgets.button_label")}</span>
        <input
          type="text"
          maxLength={LABEL_MAX}
          value={draft.button_label ?? ""}
          placeholder={WIDGET_DEFAULT_WORDS.join}
          onChange={(e) => onChange({ button_label: e.target.value === "" ? null : e.target.value })}
        />
      </label>
      <div className="wg-field wg-field-inline">
        <span>{t("hub.admin.widgets.accent")}</span>
        <span className="wg-accent">
          <input
            type="color"
            aria-label={t("hub.admin.widgets.accent")}
            value={draft.accent ?? DEFAULT_ACCENT}
            onChange={(e) => onChange({ accent: e.target.value })}
          />
          <button type="button" className="btn-small" disabled={draft.accent === null} onClick={() => onChange({ accent: null })}>
            {t("hub.admin.widgets.accent_default")}
          </button>
        </span>
      </div>
    </div>
  );
}
