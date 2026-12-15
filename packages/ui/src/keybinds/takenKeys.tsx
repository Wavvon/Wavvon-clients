import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { KEYBIND_ACTIONS, KEYBIND_LABEL, canonical, sameBinding, type Binding, type Keybindings } from "./keybinds";
import type { WhisperList, WhisperReplyBind } from "../types";

// One key combination, one use (Wavvon-clients#748): every place that records
// keys (Settings → Keybinds, the push-to-talk field, the whisper keys) checks
// this one list, so the same keys never do two things at once.

/** Keys in use, by whom. `id` names the owner, so a field can leave its own
 *  current keys out when checking: `app:<action>`, `ptt`, `whisper:<list id>`,
 *  `whisper_reply`. */
export interface TakenKey {
  id: string;
  keys: Binding;
  label: string;
}

export const PTT_OWNER = "ptt";
export const WHISPER_REPLY_OWNER = "whisper_reply";
export const whisperListOwner = (listId: string) => `whisper:${listId}`;
export const appOwner = (action: string) => `app:${action}`;

/** The owner already holding these keys, other than `self`. */
export function takenBy(taken: TakenKey[], keys: Binding, self: string): TakenKey | null {
  return taken.find((k) => k.id !== self && sameBinding(k.keys, keys)) ?? null;
}

interface Sources {
  bindings: Keybindings;
  /** The push-to-talk key, when push-to-talk is on: off, the key does nothing. */
  pttKey: string | null;
  whisperLists: WhisperList[];
  whisperReply?: WhisperReplyBind;
}

export function useKeysInUse({ bindings, pttKey, whisperLists, whisperReply }: Sources): TakenKey[] {
  const { t } = useTranslation();
  return useMemo(() => {
    const out: TakenKey[] = [];
    for (const action of KEYBIND_ACTIONS) {
      const b = bindings[action];
      if (b) out.push({ id: appOwner(action), keys: b, label: t(KEYBIND_LABEL[action]) });
    }
    if (pttKey) out.push({ id: PTT_OWNER, keys: canonical([pttKey]), label: t("keybinds.owner.ptt") });
    for (const l of whisperLists) {
      if (l.keybind) out.push({ id: whisperListOwner(l.id), keys: canonical([l.keybind]), label: t("keybinds.owner.whisper_list", { name: l.name }) });
    }
    if (whisperReply?.key) out.push({ id: WHISPER_REPLY_OWNER, keys: canonical([whisperReply.key]), label: t("keybinds.owner.whisper_reply") });
    return out;
  }, [bindings, pttKey, whisperLists, whisperReply, t]);
}

const TakenKeysContext = createContext<TakenKey[]>([]);

export function TakenKeysProvider({ value, children }: { value: TakenKey[]; children: ReactNode }) {
  return <TakenKeysContext.Provider value={value}>{children}</TakenKeysContext.Provider>;
}

export function useTakenKeys(): TakenKey[] {
  return useContext(TakenKeysContext);
}
