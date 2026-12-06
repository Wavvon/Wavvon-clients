import { SettingsCard } from "./voice/SettingsCard";
import { SettingsListRow } from "./SettingsListRow";

interface Props {
  title: string;
  /** Why the section cannot be used, in one line. */
  reason: string;
  /** "h1" for a section that is a page of its own. */
  as?: "h1" | "h2";
}

/** A section the viewer cannot use: kept in its place, greyed, with the reason (Wavvon-clients#632). */
export function LockedGroup({ title, reason, as: Heading = "h2" }: Props) {
  return (
    <div className="vs-group vs-locked" aria-disabled="true">
      <Heading className={Heading === "h2" ? "vs-group-title" : undefined}>{title}</Heading>
      <SettingsCard>
        <SettingsListRow title={reason} />
      </SettingsCard>
    </div>
  );
}
