import type { ReactNode } from "react";

interface Props {
  /** An avatar or tile drawn before the words. */
  lead?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Buttons or switches on the right. */
  children?: ReactNode;
  /** Full width under the row, still inside it: a form the row opens. */
  extra?: ReactNode;
  className?: string;
}

/** A card row with a picture on the left, its words, and its controls on the right. */
export function SettingsListRow({ lead, title, description, children, extra, className }: Props) {
  return (
    <div className={`vs-row-group${className ? ` ${className}` : ""}`}>
      <div className="vs-row">
        <div className="vs-row-main">
          {lead}
          <div className="vs-row-text">
            <span className="vs-row-title">{title}</span>
            {description && <span className="vs-row-desc">{description}</span>}
          </div>
        </div>
        {children !== undefined && <div className="vs-row-control st-actions">{children}</div>}
      </div>
      {extra && <div className="vs-row-extra">{extra}</div>}
    </div>
  );
}
