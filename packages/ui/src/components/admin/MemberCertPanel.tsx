import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CertType } from "../../types";

interface Props {
  types: CertType[];
  busy: boolean;
  /** `undefined` issues the plain member certificate. */
  onIssue: (certType?: string) => void;
  onClose: () => void;
}

/** Under a member's row after "Rilascia un certificato…": which type, then issue. */
export function MemberCertPanel({ types, busy, onIssue, onClose }: Props) {
  const { t } = useTranslation();
  const [type, setType] = useState("");
  return (
    <div className="st-row-detail">
      <select aria-label={t("hub.admin.certs.types.pick")} value={type} onChange={(e) => setType(e.target.value)}>
        <option value="">{t("hub.admin.people.certs.member")}</option>
        {types.map((ty) => <option key={ty.id} value={ty.id}>{ty.name}</option>)}
      </select>
      <button type="button" className="btn-small btn-primary" disabled={busy} onClick={() => onIssue(type || undefined)}>
        {t("hub.admin.people.members.issue")}
      </button>
      <button type="button" className="btn-small" onClick={onClose}>{t("hub.admin.crest.cancel")}</button>
    </div>
  );
}
