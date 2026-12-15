import type { ReactNode } from "react";

export interface SettingRowProps {
  /** What this setting is. */
  title: ReactNode;
  /** Replaces the marker, for a row that is about someone (an avatar). */
  lead?: ReactNode;
  /** What it is set to right now, in one line — the reason this row exists.
   *  A row that cannot say its own state is a heading with extra steps. */
  state?: ReactNode;
  /** Draws the marker in the accent: something here is waiting for someone. */
  attention?: boolean;
  /** A number the row is about (pending reports, synced entries), in mono at
   *  the end. Omit rather than showing a zero that means nothing. */
  meta?: ReactNode;
  /** Ordinal, for the few tabs where the rows really are a sequence — the
   *  gates a new member crosses, in the order they cross them. */
  step?: number;
  /** For a setting whose whole form is one control — a checkbox, a select.
   *  It sits where the toggle would, because opening a row to reveal a
   *  single checkbox is a disclosure that discloses nothing. */
  control?: ReactNode;
  children?: ReactNode;
}

/**
 * One setting, stating its current value, with its form open beneath it.
 * Every setting is open on its page (settings redesign, Wavvon-clients#580):
 * there is no row whose only job is an "Open" button.
 */
export function SettingRow({
  title,
  lead,
  state,
  attention,
  meta,
  step,
  control,
  children,
}: SettingRowProps) {
  return (
    <section className={`setting-row${children !== undefined ? " has-body" : ""}`}>
      <div className="setting-row-head">
        {lead !== undefined ? (
          <span style={{ flex: "none", display: "inline-flex" }}>{lead}</span>
        ) : step !== undefined ? (
          <span className="setting-row-step" aria-hidden="true">{step}</span>
        ) : (
          <span className={`setting-row-mark${attention ? " attention" : ""}`} aria-hidden="true" />
        )}
        <span className="setting-row-id">
          <span className="setting-row-title">{title}</span>
          {state !== undefined && <span className="setting-row-state">{state}</span>}
        </span>
        {meta !== undefined && <span className="setting-row-meta">{meta}</span>}
        {control !== undefined && <span className="setting-row-control">{control}</span>}
      </div>
      {children !== undefined && <div className="setting-row-body">{children}</div>}
    </section>
  );
}
