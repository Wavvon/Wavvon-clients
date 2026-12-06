import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { InviteInfo } from "../../types";
import { useDraftSection } from "../settings/SettingsDraft";
import { Switch } from "../settings/Switch";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { LockedGroup } from "../settings/LockedGroup";
import { InvitePicker } from "./InvitePicker";

/** The hub's public online widget (`/admin/settings/widget`). */
export interface WidgetSettings {
  mode: "off" | "counts" | "names" | "voice";
  invite_code?: string | null;
}

export interface WidgetActions {
  getWidget: () => Promise<WidgetSettings>;
  putWidget: (settings: WidgetSettings) => Promise<WidgetSettings>;
}

/** What the directory holds for this hub (`GET <directory>/api/hubs/<pubkey>`). */
export interface HubDirectoryListing {
  tags: string[];
  language: string;
  bio: string;
  invite_code: string | null;
}

export interface HubDirectoryActions {
  /** The hub's key, and its listing in the directory or null when it has none. */
  load: () => Promise<{ hubPubkey: string; listing: HubDirectoryListing | null }>;
  /** Whether the hub says it is listed (`/federation/listing`). */
  listed: boolean;
  /** Throws when the hub refuses. */
  setListed: (listed: boolean) => Promise<void>;
  /** Signs the listing with the hub's key and sends it to the directory. */
  submit: (tags: string[], language: string, bio: string, inviteCode: string | null) => Promise<void>;
}

const WIDGET_MODES: WidgetSettings["mode"][] = ["off", "counts", "names", "voice"];
const WIDGET_MODE_KEYS = {
  off: "hub.admin.widget.mode_off",
  counts: "hub.admin.widget.mode_counts",
  names: "hub.admin.widget.mode_names",
  voice: "hub.admin.widget.mode_voice",
} as const;

/** The snippet an admin pastes into the community's own site. */
export function widgetEmbedCode(hubUrl: string): string {
  return `<iframe src="${hubUrl.replace(/\/+$/, "")}/widget" width="320" height="400" style="border:0"></iframe>`;
}

/** The directory's page for a hub. */
export function directoryHubPage(directoryUrl: string, hubPubkey: string): string {
  return `${directoryUrl.replace(/\/+$/, "")}/hubs/${hubPubkey}`;
}

function useCopy(): [string | null, (key: string, text: string) => void] {
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(id);
  }, [copied]);
  return [copied, (key, text) => { navigator.clipboard.writeText(text).catch(() => {}); setCopied(key); }];
}

interface Dir {
  listed: boolean;
  invite: string | null;
  tags: string;
  language: string;
}

const tagList = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

interface InviteProps {
  invites: InviteInfo[];
  onCreateInvite?: () => Promise<InviteInfo | void>;
}

function DirectoryCard({ directoryUrl, actions, invites, onCreateInvite }: { directoryUrl: string; actions: HubDirectoryActions } & InviteProps) {
  const { t } = useTranslation();
  const [copied, copy] = useCopy();
  const [hubPubkey, setHubPubkey] = useState<string | null>(null);
  const [bio, setBio] = useState("");
  const [saved, setSaved] = useState<Dir | null>(null);
  const [dir, setDir] = useState<Dir | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    actions.load().then(
      ({ hubPubkey, listing }) => {
        if (!live) return;
        const d: Dir = {
          listed: actions.listed,
          invite: listing?.invite_code ?? null,
          tags: (listing?.tags ?? []).join(", "),
          language: listing?.language ?? "",
        };
        setHubPubkey(hubPubkey);
        setBio(listing?.bio ?? "");
        setSaved(d);
        setDir(d);
      },
      (e) => { if (live) setError(e instanceof Error ? e.message : String(e)); },
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions.load, actions.listed]);

  const changes = dir && saved ? (Object.keys(dir) as (keyof Dir)[]).filter((k) => dir[k] !== saved[k]).length : 0;
  useDraftSection(
    "hub-directory",
    changes,
    async () => {
      if (!dir || !saved) return;
      if (dir.listed !== saved.listed) await actions.setListed(dir.listed);
      // The bio is not edited here any more: what the listing holds goes back unchanged.
      if (dir.listed) await actions.submit(tagList(dir.tags), dir.language.trim() || "en", bio, dir.invite);
      setSaved(dir);
    },
    () => setDir(saved),
  );

  const set = (patch: Partial<Dir>) => setDir((d) => (d ? { ...d, ...patch } : d));
  const page = hubPubkey ? directoryHubPage(directoryUrl, hubPubkey) : null;

  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("hub.admin.visibility.directory")}</h2>
      <SettingsCard>
        <SettingsListRow title={t("hub.admin.visibility.list")} description={t("hub.admin.visibility.list_hint")}>
          <Switch label={t("hub.admin.visibility.list")} checked={!!dir?.listed} disabled={!dir} onChange={(v) => set({ listed: v })} />
        </SettingsListRow>
        <SettingsListRow title={t("hub.admin.visibility.directory_invite")} description={t("hub.admin.visibility.directory_invite_hint")}>
          <InvitePicker
            label={t("hub.admin.visibility.directory_invite")}
            invites={invites}
            value={dir?.invite ?? null}
            onChange={(code) => set({ invite: code })}
            createLabel={t("hub.admin.visibility.create_directory_invite")}
            onCreate={onCreateInvite}
          />
        </SettingsListRow>
        <SettingsListRow title={t("hub.admin.visibility.search")}>
          <input
            type="text"
            className="hv-tags"
            value={dir?.tags ?? ""}
            disabled={!dir}
            onChange={(e) => set({ tags: e.target.value })}
            aria-label={t("hub.admin.discovery.directory.tags")}
            placeholder={t("hub.admin.discovery.directory.tags_placeholder")}
          />
          <input
            type="text"
            className="hv-language"
            value={dir?.language ?? ""}
            disabled={!dir}
            onChange={(e) => set({ language: e.target.value })}
            aria-label={t("hub.admin.discovery.directory.language")}
            placeholder={t("hub.admin.discovery.directory.language_placeholder")}
          />
        </SettingsListRow>
        <SettingsListRow
          title={t("hub.admin.visibility.share")}
          description={page ? <span className="hv-mono">{page.replace(/^https?:\/\//, "")}</span> : undefined}
        >
          <button type="button" className="btn-small" disabled={!page} onClick={() => page && copy("share", page)}>
            {copied === "share" ? t("modal.copied") : t("modal.copy")}
          </button>
        </SettingsListRow>
      </SettingsCard>
      {error && <p role="alert" className="error-text">{error}</p>}
    </div>
  );
}

function WidgetCard({ hubUrl, actions, invites, onCreateInvite }: { hubUrl: string; actions: WidgetActions } & InviteProps) {
  const { t } = useTranslation();
  const [copied, copy] = useCopy();
  const [saved, setSaved] = useState<WidgetSettings | null>(null);
  const [draft, setDraft] = useState<WidgetSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    actions.getWidget().then((w) => { setSaved(w); setDraft(w); }, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, [actions]);

  const changes = draft && saved ? Number(draft.mode !== saved.mode) + Number((draft.invite_code ?? null) !== (saved.invite_code ?? null)) : 0;
  useDraftSection(
    "hub-widget",
    changes,
    async () => {
      if (!draft) return;
      const next = await actions.putWidget(draft);
      setSaved(next);
      setDraft(next);
    },
    () => setDraft(saved),
  );

  const code = widgetEmbedCode(hubUrl);
  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("hub.admin.visibility.widget")}</h2>
      <SettingsCard>
        <SettingsListRow title={t("hub.admin.visibility.widget_mode")} description={t("hub.admin.visibility.widget_mode_hint")}>
          <select
            aria-label={t("hub.admin.visibility.widget_mode")}
            value={draft?.mode ?? "off"}
            disabled={!draft}
            onChange={(e) => setDraft((d) => (d ? { ...d, mode: e.target.value as WidgetSettings["mode"] } : d))}
          >
            {WIDGET_MODES.map((m) => <option key={m} value={m}>{t(WIDGET_MODE_KEYS[m])}</option>)}
          </select>
        </SettingsListRow>
        <SettingsListRow title={t("hub.admin.visibility.widget_invite")}>
          <InvitePicker
            label={t("hub.admin.visibility.widget_invite")}
            invites={invites}
            value={draft?.invite_code ?? null}
            onChange={(c) => setDraft((d) => (d ? { ...d, invite_code: c } : d))}
            createLabel={t("hub.admin.visibility.create_widget_invite")}
            onCreate={onCreateInvite}
          />
        </SettingsListRow>
        <SettingsListRow title={t("hub.admin.visibility.widget_code")} description={<span className="hv-mono hv-code">{code}</span>}>
          <button type="button" className="btn-small" onClick={() => copy("code", code)}>
            {copied === "code" ? t("modal.copied") : t("modal.copy")}
          </button>
        </SettingsListRow>
      </SettingsCard>
      {error && <p role="alert" className="error-text">{error}</p>}
    </div>
  );
}

interface Props extends InviteProps {
  hubUrl: string;
  /** Present when a directory is configured and the viewer may publish to it. */
  directory?: { url: string; actions: HubDirectoryActions };
  /** Why there is no `directory`; the card is then shown greyed with it. */
  directoryReason?: string;
  widget?: WidgetActions;
  /** Why there is no `widget`; the card is then shown greyed with it. */
  widgetReason?: string;
}

/** H-Visibilita: where the hub shows itself outside Wavvon. */
export function HubVisibilityPage({ hubUrl, directory, directoryReason, widget, widgetReason, invites, onCreateInvite }: Props) {
  const { t } = useTranslation();
  return (
    <section>
      <h1>{t("settings.menu.hub.visibility")}</h1>
      <p className="st-lead">{t("hub.admin.visibility.lead")}</p>
      {directory
        ? <DirectoryCard directoryUrl={directory.url} actions={directory.actions} invites={invites} onCreateInvite={onCreateInvite} />
        : <LockedGroup title={t("hub.admin.visibility.directory")} reason={directoryReason ?? ""} />}
      {widget
        ? <WidgetCard hubUrl={hubUrl} actions={widget} invites={invites} onCreateInvite={onCreateInvite} />
        : <LockedGroup title={t("hub.admin.visibility.widget")} reason={widgetReason ?? ""} />}
    </section>
  );
}
