import type { LangManifest } from "../../languages/langPack";
import { NewTranslationDialog, type StartPack } from "./NewTranslationDialog";
import { TranslationEditor } from "./TranslationEditor";
import type { TranslationSession } from "./translationSession";

interface Props {
  session: TranslationSession | null;
  onSession: (session: TranslationSession | null) => void;
  clientVersion: string;
  packs: StartPack[];
  loadPack: (id: string) => Promise<LangManifest>;
  taken?: Record<string, string>;
  breadcrumb: string[];
  mainLabel: string;
  onMain: (manifest: LangManifest, id: string | null) => Promise<void>;
}

/** The dialog and the editor of one "Nuova traduzione" or "Modifica", for the card that opened them. */
export function TranslationSessionView({ session, onSession, clientVersion, packs, loadPack, taken, breadcrumb, mainLabel, onMain }: Props) {
  if (!session) return null;
  if (session.kind === "new") {
    return (
      <NewTranslationDialog
        packs={packs}
        loadPack={loadPack}
        taken={taken}
        clientVersion={clientVersion}
        onCancel={() => onSession(null)}
        onOpen={(seed) => onSession({ kind: "edit", seed })}
      />
    );
  }
  return (
    <TranslationEditor
      seed={session.seed}
      breadcrumb={breadcrumb}
      mainLabel={mainLabel}
      onMain={(manifest) => onMain(manifest, session.seed.id)}
      onClose={() => onSession(null)}
    />
  );
}
