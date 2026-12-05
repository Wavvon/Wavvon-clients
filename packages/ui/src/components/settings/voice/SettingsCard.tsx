import type { ReactNode } from "react";

export function SettingsCard({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`vs-card${className ? ` ${className}` : ""}`}>{children}</div>;
}

interface RowProps {
  title: string;
  description?: string;
  /** Id of the control the title labels. */
  htmlFor?: string;
  children?: ReactNode;
  /** Sits under the title and description, still inside the row. */
  below?: ReactNode;
}

/** One row of a card: the title and its words on the left, the control on the right. */
export function SettingsCardRow({ title, description, htmlFor, children, below }: RowProps) {
  return (
    <div className="vs-row">
      <div className="vs-row-text">
        <label className="vs-row-title" htmlFor={htmlFor}>{title}</label>
        {description && <span className="vs-row-desc">{description}</span>}
        {below}
      </div>
      {children !== undefined && <div className="vs-row-control">{children}</div>}
    </div>
  );
}
