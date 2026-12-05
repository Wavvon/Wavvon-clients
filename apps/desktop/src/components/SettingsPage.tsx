import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Hub } from "../types";
import { DISCOVERY_URL } from "../constants";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import {
  ThemesGallery,
  ThemesSection,
  HelpTab,
  AboutTab,
  ProfileTab,
  SettingsShell,
  DraftProvider,
  useDraftRegistry,
  SettingsAccountPicker,
  ActiveAccountOnlyNotice,
  SettingRow,
  LanguageSetting,
  SoundboardBurstSetting,
  resolveManagingAccount,
  type ThemesController,
  TrustedIssuersTab,
  knownIssuerHubs,
  userSettingsLayout,
  type UserSettingsSection,
  type PerAccountProps,
  type ProfileAccountRef,
} from "@wavvon/ui";
import { listAccounts, switchAccountGuarded, SWITCH_BLOCKED_COOLDOWN, type AccountSummary } from "../accounts/store";
import { buildProfileEditorActions, loadDefaultProfileAsync } from "../utils/profileEditorActions";
import { buildCrestChoiceActions } from "../utils/crestActions";
import { ManageAccountsTab } from "./settings/ManageAccountsTab";
import { RecoveryTab } from "./settings/RecoveryTab";
import { HomeHubsTab } from "./settings/HomeHubsTab";
import { identityNeedsBackup } from "../utils/identityBackup";
import { loadTrustRoots, saveTrustRoots } from "../utils/trustRoots";
import { addTrustRoot, type TrustRoot } from "@wavvon/ui";
import { DevicesTab } from "./settings/DevicesTab";
import { VoiceTab } from "./settings/VoiceTab";
import type { useVoice } from "../hooks/useVoice";
import { PrivacyTab } from "./settings/PrivacyTab";
import { NotificationsTab } from "./settings/NotificationsTab";
import { lookupIssuerHub } from "../hooks/hubAdminActions";
import type { BlockEntry } from "../types";

export type SettingsTab = UserSettingsSection;

export interface SettingsPageProps {
  tab: SettingsTab;
  onTab: (t: SettingsTab) => void;
  /** A hub-context profile was saved; refresh what the hub now reports. */
  onHubProfileSaved?: (hubId: string) => void;
  onClose: () => void;
  hubs: Hub[];

  themes: ThemesController;
  activeHubId: string | null;
  activeHubUrl: string;
  isAdmin: boolean;
  publicKey: string | null;
  voice: ReturnType<typeof useVoice>;
  mentionPingEnabled: boolean;
  onMentionPingChange: (v: boolean) => void;
  recoveryPhrase: string | null;
  onShowRecovery: () => void;
  onClearLocalData: () => void;
  blocks: BlockEntry[];
  onUnblock: (pubkey: string) => void;
  knownNames: Record<string, string | null>;
  hideBirthdays: boolean;
  onToggleHideBirthdays: () => void;
}

function toProfileAccountRef(a: AccountSummary): ProfileAccountRef {
  return { id: a.id, account_label: a.label ?? undefined };
}

export function SettingsPage(props: SettingsPageProps) {
  const { t } = useTranslation();

  // Desktop's own multi-account list, for the shared ProfileTab's account
  // scope line — Devices/Privacy stay active-account-only for now (see
  // DevicesTab/PrivacyTab comments), so they don't need this.
  const [accounts, setAccounts] = useState<AccountSummary[] | null>(null);
  const [managingId, setManagingId] = useState<string | null>(null);
  const activeId = accounts?.find((a) => a.is_active)?.id ?? null;
  // Bumped when a backup is exported, so the tab marker clears at once;
  // revealing the phrase already re-renders through the recoveryPhrase prop.
  const [, setBackupTick] = useState(0);
  const accountsAttention = identityNeedsBackup(accounts?.find((a) => a.is_active))
    ? t("settings.identity_backup.badge")
    : undefined;

  useEffect(() => {
    listAccounts()
      .then((list) => {
        setAccounts(list);
        setManagingId((prev) => prev ?? list.find((a) => a.is_active)?.id ?? list[0]?.id ?? null);
      })
      .catch(() => setAccounts([]));
    // Warms profileEditorActions' default-profile cache so ProfileTab's
    // first render already has it (loadDefaultProfile is synchronous).
    void loadDefaultProfileAsync();
  }, []);

  const profileAccounts = useMemo(() => accounts?.map(toProfileAccountRef) ?? null, [accounts]);
  const managing = resolveManagingAccount(profileAccounts, managingId, activeId);
  const perAccount: PerAccountProps<ProfileAccountRef> = {
    accounts: profileAccounts,
    activeId,
    managing,
    onManagingChange: setManagingId,
  };
  const profileEditorActions = useMemo(() => buildProfileEditorActions(props.hubs), [props.hubs]);
  const crestActions = useMemo(
    () => (props.publicKey ? buildCrestChoiceActions(props.hubs, props.publicKey) : undefined),
    [props.hubs, props.publicKey],
  );

  // Loaded per account, so switching identity switches whom you believe.
  const [trustRoots, setTrustRoots] = useState<TrustRoot[]>([]);
  useEffect(() => setTrustRoots(loadTrustRoots(activeId)), [activeId]);
  function updateTrustRoots(roots: TrustRoot[]) {
    setTrustRoots(roots);
    saveTrustRoots(activeId, roots);
  }

  const { groups, pinned, deviceWide } = userSettingsLayout(t, accountsAttention);
  const drafts = useDraftRegistry();

  function renderSection(section: SettingsTab) {
    return (
      <>
        {/* Desktop's Manage accounts, Devices and Privacy act on the active
            account only (their Tauri commands are scoped to it), so picking
            another account says so, once at the top of each of their pages. */}
        {managing && managing.id !== activeId && (section === "account" || section === "privacy") && (
          <ActiveAccountOnlyNotice
            label={managing.account_label || managing.id.slice(0, 12)}
            onSwitch={() => {
              void switchAccountGuarded(managing.id).then((refused) => {
                if (refused) alert(refused === SWITCH_BLOCKED_COOLDOWN ? t("settings.account.accounts.switch_cooldown") : refused);
              });
            }}
          />
        )}
        {section === "profile" && (
          <ProfileTab
            hubs={props.hubs}
            publicKey={props.publicKey}
            actions={profileEditorActions}
            onHubProfileSaved={props.onHubProfileSaved}
            crest={crestActions}
            {...perAccount}
          />
        )}

        {section === "account" && accounts && (
          <ManageAccountsTab
            activeHubUrl={props.activeHubUrl}
            accounts={accounts}
            recoveryPhrase={props.recoveryPhrase}
            onShowRecovery={props.onShowRecovery}
            onClearLocalData={props.onClearLocalData}
            onBackedUp={() => setBackupTick((n) => n + 1)}
          />
        )}

        {section === "recovery" && <RecoveryTab activeHubUrl={props.activeHubUrl} isAdmin={props.isAdmin} />}

        {section === "devices" && (
          <DevicesTab hubs={props.hubs} />
        )}

        {section === "homehubs" && <HomeHubsTab hubs={props.hubs} />}

        {section === "privacy" && (
          <>
            <PrivacyTab
              blocks={props.blocks}
              onUnblock={props.onUnblock}
              knownNames={props.knownNames}
            />
            <TrustedIssuersTab
              roots={trustRoots}
              onChange={updateTrustRoots}
              joinedHubs={knownIssuerHubs(props.hubs, [])}
              lookupHub={lookupIssuerHub}
            />
          </>
        )}

        {section === "notifications" && (
          <NotificationsTab
            mentionPingEnabled={props.mentionPingEnabled}
            onMentionPingChange={props.onMentionPingChange}
          />
        )}

        {section === "appearance" && (
          <section>
            <h1>{t("settings.tabs.appearance")}</h1>

            <LanguageSetting />

            <SettingRow
              title={t("settings.theme.label")}
              state={props.themes.active?.manifest.name ?? t("settings.theme.builtin")}
            >
              <p className="muted">{t("settings.theme.hint")}</p>
              <ThemesSection controller={props.themes} />
            </SettingRow>

            <SoundboardBurstSetting />

            {/* Not a row: the gallery renders nothing when the directory is
                unreachable, and a row that opens onto nothing is worse than none. */}
            {DISCOVERY_URL && (
              <ThemesGallery controller={props.themes} fetchWithTimeout={fetchWithTimeout} discoveryUrl={DISCOVERY_URL} />
            )}

            {/* About folded in here rather than its own tab (settings-ia.md
                piece 4) — a static footnote doesn't need a nav slot. */}
            <p className="muted" style={{ fontSize: "var(--text-xs)", marginTop: 24 }}>
              {t("settings.about.description")}
            </p>
          </section>
        )}

        {section === "voice" && <VoiceTab voice={props.voice} />}

        {section === "help" && (
          <>
            <HelpTab />
            <AboutTab version={import.meta.env.VITE_APP_VERSION} extraCredits={["Tauri", "Opus", "RNNoise (nnnoiseless)", "cpal", "wtransport"]} />
          </>
        )}
      </>
    );
  }

  return (
    <DraftProvider value={drafts.register}>
      <SettingsShell
        header={<h2 className="settings-menu-title">{t("settings.title")}</h2>}
        groups={groups}
        pinned={pinned}
        deviceWide={deviceWide}
        active={props.tab}
        onSelect={props.onTab}
        renderPage={renderSection}
        onClose={props.onClose}
        draft={drafts}
        accountPicker={profileAccounts && profileAccounts.length > 1 && managing ? (
          <SettingsAccountPicker accounts={profileAccounts} activeId={activeId} selectedId={managing.id} onChange={setManagingId} />
        ) : undefined}
      />
    </DraftProvider>
  );
}
