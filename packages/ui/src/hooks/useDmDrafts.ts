import { useState } from "react";
import { useTranslation } from "react-i18next";
import { readFileAsB64 } from "../utils/attachments";

interface DraftAttachment {
  name: string;
  mime: string;
  data_b64: string;
}

export interface DmDraft {
  text: string;
  attachments: DraftAttachment[];
}

const EMPTY: DmDraft = { text: "", attachments: [] };

/** What is typed and attached in each direct conversation's box, so it never
 *  follows the reader into a channel or to somebody else. Memory only: the
 *  text of an encrypted message is not written to the device in the clear. */
export function useDmDrafts(conversationId: string | null, maxB64: number, onError: (message: string) => void) {
  const { t } = useTranslation();
  const [drafts, setDrafts] = useState<Record<string, DmDraft>>({});
  const draft = (conversationId && drafts[conversationId]) || EMPTY;

  function patch(id: string | null, change: Partial<DmDraft>) {
    if (!id) return;
    setDrafts((prev) => ({ ...prev, [id]: { ...(prev[id] ?? EMPTY), ...change } }));
  }

  async function attachFiles(files: ArrayLike<File> | null) {
    if (!files || files.length === 0) return;
    const added: DraftAttachment[] = [];
    let total = draft.attachments.reduce((n, a) => n + a.data_b64.length, 0);
    for (const f of Array.from(files)) {
      try {
        const b64 = await readFileAsB64(f);
        if (total + b64.length > maxB64) {
          onError(t("errors.attachments_cap", { size: (total / 1_000_000).toFixed(1) }));
          break;
        }
        total += b64.length;
        added.push({ name: f.name, mime: f.type || "application/octet-stream", data_b64: b64 });
      } catch (e) {
        onError(String(e));
      }
    }
    if (!conversationId || added.length === 0) return;
    // Reading takes a moment: what was typed or attached meanwhile stays.
    setDrafts((prev) => {
      const held = prev[conversationId] ?? EMPTY;
      return { ...prev, [conversationId]: { ...held, attachments: [...held.attachments, ...added] } };
    });
  }

  return {
    draft,
    setText: (text: string) => patch(conversationId, { text }),
    setAttachments: (attachments: DraftAttachment[]) => patch(conversationId, { attachments }),
    attachFiles,
    clearDraft: (id: string) => patch(id, EMPTY),
  };
}
