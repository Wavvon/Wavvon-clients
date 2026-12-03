import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CertType } from "../../types";
import { useConfirm } from "../ConfirmDialog";

interface Props {
  actions: {
    createCertType: (name: string, description?: string) => Promise<void>;
    deleteCertType: (id: string) => Promise<void>;
  };
  types: CertType[];
  onChanged: () => void;
}

/** The kinds of certificate this hub issues, so another hub can trust one of
 *  them without trusting all of them. */
export function CertTypesManager({ actions, types, onChanged }: Props) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<void>) {
    setError(null);
    try {
      await fn();
      onChanged();
    } catch (e) {
      setError(String(e));
    }
  }

  async function add() {
    if (!name.trim()) return;
    await run(async () => {
      await actions.createCertType(name.trim(), desc.trim() || undefined);
      setName("");
      setDesc("");
    });
  }

  async function remove(type: CertType) {
    if (!(await confirm({
      title: t("hub.admin.certs.types.delete_confirm", { name: type.name }),
      confirmLabel: t("hub.admin.certs.types.delete"),
      danger: true,
    }))) return;
    await run(() => actions.deleteCertType(type.id));
  }

  return (
    <div className="certs-types">
      {dialog}
      <h2>{t("hub.admin.certs.types.title")}</h2>
      <p className="muted">{t("hub.admin.certs.types.hint")}</p>
      {error && <p className="error-text" role="alert">{error}</p>}
      {types.length > 0 && (
        <ul className="cert-admission-types">
          {types.map((ty) => (
            <li key={ty.id}>
              <span><strong>{ty.name}</strong>{ty.description ? <span className="muted"> · {ty.description}</span> : null}</span>
              <button type="button" className="btn-secondary btn-small danger" onClick={() => void remove(ty)}>
                {t("hub.admin.certs.types.delete")}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="settings-row" style={{ flexWrap: "wrap", gap: "var(--space-2)" }}>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)}
          placeholder={t("hub.admin.certs.types.name_placeholder")} aria-label={t("hub.admin.certs.types.name_placeholder")}
          style={{ flex: 1, minWidth: 160 }} />
        <input type="text" value={desc} onChange={(e) => setDesc(e.target.value)}
          placeholder={t("hub.admin.certs.types.desc_placeholder")} aria-label={t("hub.admin.certs.types.desc_placeholder")}
          style={{ flex: 2, minWidth: 200 }} />
        <button type="button" className="btn-secondary btn-small" onClick={() => void add()} disabled={!name.trim()}>
          {t("hub.admin.certs.types.add")}
        </button>
      </div>
    </div>
  );
}
