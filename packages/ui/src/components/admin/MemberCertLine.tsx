import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDateTime } from "@wavvon/core";
import type { CertIssuance, CertType } from "../../types";

interface Props {
  /** The member's newest certificate, if the hub ever issued one. */
  cert?: CertIssuance;
  types: CertType[];
  busy: boolean;
  onIssue: (certType?: string) => void;
  onRevoke: () => void;
}

/** The "Certificate" line of an expanded member row: what the hub vouches for
 *  and until when, with Renew or Issue and Revoke. */
export function MemberCertLine({ cert, types, busy, onIssue, onRevoke }: Props) {
  const { t } = useTranslation();
  const [type, setType] = useState("");
  const good = cert?.standing === "good";
  const typeName = cert?.payload?.cert_type ? types.find((x) => x.id === cert.payload?.cert_type)?.name : undefined;

  let state = t("hub.admin.members.certs.none");
  if (cert && good) {
    state = t("hub.admin.members.certs.valid_until", { when: formatDateTime(cert.expires_at) });
    if (typeName) state += ` · ${typeName}`;
  } else if (cert) {
    state = t("hub.admin.members.certs.revoked", { when: formatDateTime(cert.revoked_at ?? cert.issued_at) });
  }

  return (
    <div className="member-admin-line">
      <span className="member-admin-label">{t("hub.admin.members.certs.label")}</span>
      <span>{state}</span>
      <span style={{ flexGrow: 1 }} />
      {types.length > 0 && (
        <select aria-label={t("hub.admin.certs.types.pick")} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">{t("hub.admin.certs.types.plain")}</option>
          {types.map((ty) => <option key={ty.id} value={ty.id}>{ty.name}</option>)}
        </select>
      )}
      <button type="button" className="btn-secondary btn-small" disabled={busy} onClick={() => onIssue(type || undefined)}>
        {t(good ? "hub.admin.members.certs.renew" : "hub.admin.members.certs.issue")}
      </button>
      {good && (
        <button type="button" className="btn-secondary btn-small danger" disabled={busy} onClick={onRevoke}>
          {t("hub.admin.certs.revoke")}
        </button>
      )}
    </div>
  );
}
