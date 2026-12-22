import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { InviteInfo } from "../../types";
import { useDraftSection } from "../settings/SettingsDraft";
import { Switch } from "../settings/Switch";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { LockedGroup } from "../settings/LockedGroup";
import { InvitePicker } from "./InvitePicker";
import { useCopy } from "./useCopy";
import { WidgetsSection } from "./widgets/WidgetsSection";
import type { VoiceRoom } from "./widgets/WidgetPartEditors";
import type { WidgetActions } from "./widgets/widgetModel";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

/** What the directory holds for this hub (`GET <directory>/api/hubs/<pubkey>`). */
export interface HubDirectoryListing {
  tags: string[];
  languages: string[];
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
  /** Sends the hub card as the listing, signed with the hub's key; `inviteCode` is the link the directory uses. */
  submit: (inviteCode: string | null) => Promise<void>;
}

/** The directory's page for a hub. */
export function directoryHubPage(directoryUrl: string, hubPubkey: string): string {
  return `${directoryUrl.replace(/\/+$/, "")}/hubs/${hubPubkey}`;
}

interface Dir {
  listed: boolean;
  invite: string | null;
}

interface InviteProps {
  invites: InviteInfo[];
  onCreateInvite?: () => Promise<InviteInfo | void>;
}

function DirectoryCard({ directoryUrl, actions, invites, onCreateInvite }: { directoryUrl: string; actions: HubDirectoryActions } & InviteProps) {
  const { t } = useTranslation();
  const [copied, copy] = useCopy();
  const [hubPubkey, setHubPubkey] = useState<string | null>(null);
  const [saved, setSaved] = useState<Dir | null>(null);
  const [dir, setDir] = useState<Dir | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    let live = true;
    actions.load().then(
      ({ hubPubkey, listing }) => {
        if (!live || saving.current) return;
        const d: Dir = {
          listed: actions.listed,
          invite: listing?.invite_code ?? null,
        };
        setHubPubkey(hubPubkey);
        setSaved(d);
        setDir(d);
      },
      (e) => { if (live) setError(errorText(e)); },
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
      saving.current = true;
      try {
        if (dir.listed !== saved.listed) {
          await actions.setListed(dir.listed);
          setSaved((s) => (s ? { ...s, listed: dir.listed } : s));
        }
        if (dir.listed) await actions.submit(dir.invite);
        setSaved(dir);
      } finally {
        saving.current = false;
      }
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
        <SettingsListRow
          title={t("hub.admin.visibility.share")}
          description={page ? <span className="hv-mono">{page.replace(/^https?:\/\//, "")}</span> : undefined}
        >
          <button type="button" className="btn-small" disabled={!page} onClick={() => page && copy("share", page)}>
            {copied === "share" ? t("modal.copied") : t("modal.copy")}
          </button>
        </SettingsListRow>
      </SettingsCard>
      {error && <p role="alert" className="error-text">{hubErrorText(error)}</p>}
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
  /** The hub's voice channels, for choosing which rooms a widget lists. */
  voiceRooms?: VoiceRoom[];
  /** Why there is no `widget`; the card is then shown greyed with it. */
  widgetReason?: string;
}

/** H-Visibilita: where the hub shows itself outside Wavvon. */
export function HubVisibilityPage({ hubUrl, directory, directoryReason, widget, widgetReason, voiceRooms, invites, onCreateInvite }: Props) {
  const { t } = useTranslation();
  return (
    <section>
      <h1>{t("settings.menu.hub.visibility")}</h1>
      <p className="st-lead">{t("hub.admin.visibility.lead")}</p>
      {directory
        ? <DirectoryCard directoryUrl={directory.url} actions={directory.actions} invites={invites} onCreateInvite={onCreateInvite} />
        : <LockedGroup title={t("hub.admin.visibility.directory")} reason={directoryReason ?? ""} />}
      {widget
        ? <WidgetsSection hubUrl={hubUrl} actions={widget} invites={invites} onCreateInvite={onCreateInvite} voiceRooms={voiceRooms ?? []} />
        : <LockedGroup title={t("hub.admin.visibility.widget")} reason={widgetReason ?? ""} />}
    </section>
  );
}
