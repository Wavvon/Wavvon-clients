import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { errorText } from "../../utils/hubErrorText";

/** A settings section with edits the hub has not received yet. */
interface DirtySection {
  /** How many separate edits it holds, for the "N unsaved changes" count. */
  changes: number;
  save: () => Promise<void>;
  reset: () => void;
  /** The draft itself, when an edit can leave `changes` as it was. */
  draft?: unknown;
  /** The section draws its own save bar: it only takes part in the leave guard, not the shared notice. */
  ownBar?: boolean;
}

type Register = (id: string, section: DirtySection | null) => void;

const DraftContext = createContext<Register | null>(null);

export const DraftProvider = DraftContext.Provider;

/** Bumped when leaving is refused, for a section that draws its own bar. */
export const DraftFlashContext = createContext(0);

/**
 * Settings are a draft until Save (Wavvon-clients#567): a section keeps its
 * edits locally and reports here while they differ from what the hub holds.
 * `save` sends them and must throw on failure, so the draft is kept; `reset`
 * puts the saved values back. `dirty` is a number when the section can say
 * how many edits it holds, and a boolean (one edit) when it cannot. Outside a
 * `DraftProvider` it does nothing.
 * `own` is for the page that owns the registry, which sits above its provider.
 * `ownBar` is for a section that draws its own Save bar: it still refuses leaving
 * while dirty, but the shared notice does not count or save it.
 * `draft` is the draft object: a refusal shown goes away when it changes.
 */
export function useDraftSection(
  id: string,
  dirty: boolean | number,
  save: () => Promise<void>,
  reset: () => void,
  own?: Register,
  ownBar?: boolean,
  draft?: unknown,
) {
  const provided = useContext(DraftContext);
  const register = own ?? provided;
  const latest = useRef({ save, reset });
  latest.current = { save, reset };
  const changes = typeof dirty === "number" ? dirty : dirty ? 1 : 0;
  useEffect(() => {
    register?.(id, changes > 0 ? { changes, ownBar, draft, save: () => latest.current.save(), reset: () => latest.current.reset() } : null);
  }, [register, id, changes, ownBar, draft]);
  useEffect(() => () => register?.(id, null), [register, id]);
}

export interface DraftState {
  dirty: boolean;
  /** Edits not sent yet, across every section. */
  count: number;
  saving: boolean;
  saved: boolean;
  error: string | null;
  /** Bumped when leaving is refused, so the notice can draw the eye. */
  flash: number;
  onSave: () => void;
  onCancel: () => void;
}

/** The registry a settings page owns: what is dirty, and Save / Cancel for all of it. */
export function useDraftRegistry(afterSave?: (savedIds: string[]) => Promise<void>): { register: Register; state: DraftState; refuseLeave: () => boolean } {
  const [sections, setSections] = useState<Record<string, DirtySection>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState(0);

  const last = useRef<Record<string, DirtySection | null>>({});
  const register = useCallback<Register>((id, section) => {
    // Another edit after a refusal: what it said may no longer be true.
    const before = last.current[id];
    last.current[id] = section;
    if (section && (section.changes > (before?.changes ?? 0) || section.draft !== before?.draft)) setError(null);
    setSections((prev) => {
      if (section) return { ...prev, [id]: section };
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 2000);
    return () => clearTimeout(timer);
  }, [saved]);

  const shared = Object.values(sections).filter((s) => !s.ownBar);
  const count = shared.reduce((n, s) => n + s.changes, 0);
  const dirty = count > 0;
  const holdsDraft = Object.keys(sections).length > 0;

  async function onSave() {
    setSaving(true);
    setError(null);
    try {
      for (const s of shared) await s.save();
      await afterSave?.(Object.keys(sections).filter((id) => !sections[id].ownBar));
      setSaved(true);
      setFlash(0);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  function onCancel() {
    setError(null);
    setFlash(0);
    for (const s of shared) s.reset();
  }

  /** True when there is a draft, in which case leaving is refused and the notice flashes. */
  function refuseLeave() {
    if (!holdsDraft) return false;
    setFlash((n) => n + 1);
    return true;
  }

  return {
    register,
    state: { dirty, count, saving, saved, error, flash, onSave: () => void onSave(), onCancel },
    refuseLeave,
  };
}
