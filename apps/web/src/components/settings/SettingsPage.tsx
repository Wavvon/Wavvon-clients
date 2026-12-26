import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Hub, BlockEntry } from "@shared/types";
import type { WebPush } from "../../hooks/useWebPush";
import type { KeybindingsState, ThemesController, UserSettingsSection } from "@wavvon/ui";
import { DraftProvider, HelpPage, KeybindsPage, ProfileTab, resolveManagingAccount, SettingsAccountPicker, SettingsShell, useDraftRegistry, userSettingsLayout } from "@wavvon/ui";
import { listAccountsOrdered, getActiveAccountId, onAccountsChanged, type IdentityRecord } from "@identity/index";
import { profileEditorActions } from "../../utils/profileEditorActions";
import { crestChoiceActions } from "../../platform/commands/crest";
import { NotificationsTab } from "./tabs/NotificationsTab";
import { AppearanceTab } from "./tabs/AppearanceTab";
import { VoiceTab } from "./tabs/VoiceTab";
import { ManageAccountsTab } from "./tabs/ManageAccountsTab";
import { IdentityTab } from "./tabs/IdentityTab";
import { DevicesTab } from "./tabs/DevicesTab";
import { identityNeedsAttention } from "@wavvon/ui";
import { useIdentityStatus } from "../../hooks/useIdentityStatus";
import { PrivacyTab } from "./tabs/PrivacyTab";

export type SettingsTab = UserSettingsSection;

interface SettingsPageProps {
  tab: SettingsTab;
  onTab: (t: SettingsTab) => void;
  onClose: () => void;
  hubs: Hub[];
  hubsReady: boolean;
  publicKey: string | null;
  themes: ThemesController;
  onHubProfileSaved?: (hubId: string) => void;
  mentionPingEnabled?: boolean;
  onMentionPingChange?: (v: boolean) => void;
  webPush?: WebPush;
  blocks: BlockEntry[];
  onUnblock: (pubkey: string) => void;
  knownNames: Record<string, string | null>;
  hideBirthdays: boolean;
  onToggleHideBirthdays: () => void;
  inVoice: boolean;
  keybindings: KeybindingsState;
}

export function SettingsPage(props: SettingsPageProps) {
  const { t } = useTranslation();
  // Trust roots are read in two tabs — Privacy edits the list, Profile marks
  // each badge with it — so the state is owned here rather than in either,
  // and an issuer trusted from a badge shows up in the list immediately.
  // Managing-account state is owned here, not per tab, so picking an account
  // in Profile carries over to Devices/Privacy instead of resetting on every
  // tab change. Ephemeral by design: remounts (and re-defaults to the active
  // account) whenever the account actually switches, since App keys off the
  // account id (AccountRoot.tsx).
  const activeId = getActiveAccountId();
  const [accounts, setAccounts] = useState<IdentityRecord[] | null>(null);
  const [managingId, setManagingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    function refresh() {
      listAccountsOrdered().then((list) => {
        if (cancelled) return;
        setAccounts(list);
        setManagingId((prev) => prev ?? activeId ?? list[0]?.id ?? null);
      });
    }
    refresh();
    // Keeps the list (and every tab's managing-account dropdown) live while
    // Settings stays open — e.g. adding an account from the accounts tab
    // used to only show up after Settings was closed and reopened.
    const unsubscribe = onAccountsChanged(refresh);
    return () => {
      cancelled = true;
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);


  const managing = resolveManagingAccount(accounts, managingId, activeId);
  const perAccount = { accounts, activeId, managing, onManagingChange: setManagingId };

  const identity = useIdentityStatus();
  const identityWarning = identityNeedsAttention(identity) ? t("identity.page.attention") : undefined;
  const { groups, pinned, deviceWide } = userSettingsLayout(t, undefined, identityWarning);
  const drafts = useDraftRegistry();

  const crestActions = useMemo(
    () => (props.publicKey ? crestChoiceActions(props.publicKey) : undefined),
    [props.publicKey],
  );

  function renderSection(section: SettingsTab) {
    return (
      <>
        {section === "profile" && (
          <ProfileTab
            hubs={props.hubs}
            hubsReady={props.hubsReady}
            publicKey={props.publicKey}
            onHubProfileSaved={props.onHubProfileSaved}
            actions={profileEditorActions}
            crest={crestActions}
            {...perAccount}
          />
        )}

        {section === "account" && (
          <ManageAccountsTab
            publicKey={props.publicKey}
            inVoice={props.inVoice}
            {...perAccount}
          />
        )}

        {section === "recovery" && <IdentityTab hubs={props.hubs} onOpenDevices={() => props.onTab("devices")} {...perAccount} />}

        {section === "devices" && (
          <DevicesTab hubs={props.hubs} onOpenIdentity={() => props.onTab("recovery")} {...perAccount} />
        )}

        {section === "privacy" && (
          <PrivacyTab
            hubs={props.hubs}
            blocks={props.blocks}
            onUnblock={props.onUnblock}
            knownNames={props.knownNames}
            {...perAccount}
          />
        )}

        {section === "notifications" && (
          <NotificationsTab
            hideBirthdays={props.hideBirthdays}
            onToggleHideBirthdays={props.onToggleHideBirthdays}
            mentionPingEnabled={props.mentionPingEnabled}
            onMentionPingChange={props.onMentionPingChange}
            webPush={props.webPush}
          />
        )}

        {section === "appearance" && (
          <AppearanceTab themes={props.themes} />
        )}

        {section === "voice" && (
          <VoiceTab />
        )}

        {section === "keybinds" && <KeybindsPage keybindings={props.keybindings} />}

        {section === "help" && <HelpPage version={import.meta.env.VITE_APP_VERSION} place="browser" />}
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
        accountPicker={accounts && accounts.length > 1 && managing ? (
          <SettingsAccountPicker accounts={accounts} activeId={activeId} selectedId={managing.id} onChange={setManagingId} />
        ) : undefined}
      />
    </DraftProvider>
  );
}
