import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { type Conversation, type DmMessageFull } from "@wavvon/core";
import { suggestArchiveFilename } from "@wavvon/sdk";
import i18n from "@wavvon/i18n";
import {
  buildDmArchiveConversation,
  planRestore,
  type ArchiveHub,
  type DmArchiveConversation,
  type FullArchiveSectionActions,
  type RestorableArchive,
  deviceLanguageStore,
  deviceThemeStore,
  languagesForArchive,
  restoreLanguages,
  restoreThemes,
  themesForArchive,
} from "@wavvon/ui";
import { switchAccountGuarded, SWITCH_BLOCKED_COOLDOWN } from "../accounts/store";
import { loadAllDrafts, saveAllDrafts } from "./drafts";

// Device-wide on desktop, like drafts (useChannelMessages reads the same key).
const MENTION_PING_KEY = "wavvon.mentionPing";

/** archive.rs's ArchiveStores: the per-account files Rust owns. */
interface ArchiveStores {
  hub_list: ArchiveHub[];
  voice_gains: Record<string, number>;
}

interface OpenedArchive {
  account_id: string;
  archive: RestorableArchive;
  existing: ArchiveStores;
}

function readThemeMode(): string {
  try {
    return (JSON.parse(localStorage.getItem("wavvon:appearance") ?? "{}") as { mode?: string }).mode ?? "dark";
  } catch {
    return "dark";
  }
}

// The seed never reaches this file: Rust adds the identity on export and
// keeps it on restore, handing back the document without it.
export function buildFullArchiveActions(fileFilterName: string, cooldownMessage: string): FullArchiveSectionActions {
  const filters = [{ name: fileFilterName, extensions: ["enc"] }];
  return {
    async exportArchive(passphrase, onProgress) {
      const me = await invoke<string>("get_my_public_key");
      const conversations = await invoke<Conversation[]>("list_conversations");
      const dms: DmArchiveConversation[] = [];
      onProgress(0, conversations.length);
      for (const [i, conv] of conversations.entries()) {
        const messages = await invoke<DmMessageFull[]>("get_dm_messages", { conversationId: conv.id });
        dms.push(buildDmArchiveConversation(conv, messages, me));
        onProgress(i + 1, conversations.length);
      }
      // Rust opens the save dialog itself: the renderer never picks where a
      // seed-bearing file is written.
      await invoke("export_full_archive", {
        passphrase,
        suggestedName: suggestArchiveFilename(),
        filterName: fileFilterName,
        sections: {
          dms,
          drafts: loadAllDrafts(),
          mention_ping_enabled: localStorage.getItem(MENTION_PING_KEY) !== "0",
          theme: readThemeMode(),
          themes: await themesForArchive(deviceThemeStore),
          languages: await languagesForArchive(deviceLanguageStore),
        },
      });
    },
    async pickArchive() {
      const path = await open({ multiple: false, filters });
      if (typeof path !== "string") return null;
      return { name: path.split(/[\\/]/).pop() || path, source: path };
    },
    async restoreArchive(path, passphrase) {
      // The archive carries data, not the identity: it restores into the
      // identity when this device holds it (created, linked or recovered here).
      const opened = await invoke<OpenedArchive>("open_full_archive", { path, passphrase }).catch((e: unknown) => {
        throw new Error(String(e) === "archive_identity_missing" ? i18n.t("archive.restore.identity_missing") : String(e));
      });
      const { account_id, archive, existing } = opened;
      const plan = planRestore(
        archive,
        {
          hubList: existing.hub_list,
          drafts: loadAllDrafts(),
          themeNames: (await deviceThemeStore.list()).map((t) => t.manifest.name),
          languageNames: (await deviceLanguageStore.list()).map((l) => l.manifest.name),
          voiceGains: existing.voice_gains,
          hasMentionPingSetting: localStorage.getItem(MENTION_PING_KEY) !== null,
        },
        () => crypto.randomUUID(),
      );
      await invoke("apply_full_archive_restore", {
        accountId: account_id,
        stores: { hub_list: plan.hubList, voice_gains: plan.voiceGains },
      });
      await restoreThemes(deviceThemeStore, plan.newThemes);
      await restoreLanguages(plan.newLanguages, deviceLanguageStore);
      saveAllDrafts(plan.drafts);
      if (plan.mentionPingEnabled !== null) localStorage.setItem(MENTION_PING_KEY, plan.mentionPingEnabled ? "1" : "0");
      return { accountId: account_id, summary: plan.summary, wasFirstAccount: false };
    },
    async switchAccount(id) {
      const refused = await switchAccountGuarded(id);
      if (!refused) return null;
      return refused === SWITCH_BLOCKED_COOLDOWN ? cooldownMessage : refused;
    },
  };
}
