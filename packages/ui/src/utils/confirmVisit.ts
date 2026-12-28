import i18n from "@wavvon/i18n";
import { askConfirm } from "../components/ConfirmDialog";

/** Asks once per hub before connecting straight to one the reader did not
 *  join: its operator sees their address. The answer is remembered by key. */
export async function confirmVisit(
  store: { get: () => string | null; set: (raw: string) => void },
  hub: { publicKey: string; name: string },
  channel: string,
): Promise<boolean> {
  let agreed: string[] = [];
  try { agreed = JSON.parse(store.get() ?? "[]") as string[]; } catch { /* asked again */ }
  if (agreed.includes(hub.publicKey)) return true;
  const ok = await askConfirm({
    title: i18n.t("alliance.voice.confirm.title", { channel }),
    body: i18n.t("alliance.voice.confirm.body", { hub: hub.name }),
    confirmLabel: i18n.t("alliance.voice.confirm.join"),
  });
  if (ok) store.set(JSON.stringify([...agreed, hub.publicKey]));
  return ok;
}
