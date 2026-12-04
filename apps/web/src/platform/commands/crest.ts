import { applyCrestChoice, CREST_CHOICE_KEY, loadCrestOptions, type CrestChoiceActions, type GetJson } from "@wavvon/ui";
import { getScoped, setScoped } from "../../utils/accountScope";
import { hubFetchWithToken, rawFetch } from "../http";
import { allSessions } from "../session";

/** A public JSON read; null for a 404 or a failure. */
export const publicJson: GetJson = (url) => rawFetch(url).then((r) => r.json()).catch(() => null);

async function patchMe(hubUrl: string, body: { crest_hub_url: string }): Promise<void> {
  const session = allSessions().find((s) => s.hub_url === hubUrl);
  if (!session) return;
  await hubFetchWithToken(hubUrl, session.token, "/me", { method: "PATCH", body: JSON.stringify(body) });
}

const hubUrls = () => allSessions().map((s) => s.hub_url);

export function crestChoiceActions(memberKey: string): CrestChoiceActions {
  return {
    loadOptions: () => loadCrestOptions(hubUrls(), memberKey, publicJson),
    getChoice: async () => getScoped(CREST_CHOICE_KEY),
    setChoice: async (url) => {
      setScoped(CREST_CHOICE_KEY, url);
      await applyCrestChoice(hubUrls(), url, publicJson, patchMe);
    },
  };
}

// ponytail: a PATCH per connect, since /me does not say what is worn. One
// small request per hub; read it back first if hubs ever start counting.
/** On connect: tell this hub the crest chosen in Settings, if one was. */
export function applySavedCrest(hubUrl: string): void {
  const choice = getScoped(CREST_CHOICE_KEY);
  if (choice === null) return;
  void applyCrestChoice([hubUrl], choice, publicJson, patchMe);
}
