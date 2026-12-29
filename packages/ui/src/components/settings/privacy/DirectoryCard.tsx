import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  normalizeListingLanguages, normalizeListingTags, type IdentityListingDoc, type IdentityListingFields,
} from "@wavvon/core";
import { useConfirm } from "../../ConfirmDialog";
import { useDraftSection } from "../SettingsDraft";
import { Switch } from "../Switch";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";

export interface DirectoryActions {
  /** The current listing for this identity, or null when it has none. */
  load: () => Promise<IdentityListingDoc | null>;
  /** Sign and submit (a re-publish replaces the listing). */
  publish: (fields: IdentityListingFields) => Promise<void>;
  /** Send the signed delete. */
  unpublish: () => Promise<void>;
}

interface Fields {
  name: string;
  tagline: string;
  tags: string;
  languages: string;
}

const EMPTY: Fields = { name: "", tagline: "", tags: "", languages: "" };

const fieldsOf = (doc: IdentityListingDoc | null): Fields =>
  doc ? { name: doc.name, tagline: doc.tagline, tags: doc.tags.join(", "), languages: doc.languages.join(", ") } : EMPTY;

/** "Directory degli utenti": list this identity in the invite directory so hubs it has not joined
 *  can find and invite it (invite-directory.md). Edited as a draft: Save publishes or removes the
 *  listing. `disabledReason` says why it cannot be, e.g. no home hub to route invites to. */
export function DirectoryCard({ actions, homeHub, disabledReason }: {
  actions: DirectoryActions;
  homeHub: string | null;
  disabledReason: string | null;
}) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [listed, setListed] = useState<IdentityListingDoc | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [on, setOn] = useState(false);
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [loadError, setLoadError] = useState<string | null>(null);

  function adopt(doc: IdentityListingDoc | null) {
    setListed(doc);
    setOn(!!doc);
    setFields(fieldsOf(doc));
  }

  useEffect(() => {
    let cancelled = false;
    actions.load()
      .then((doc) => { if (!cancelled) adopt(doc); })
      .catch((e) => { if (!cancelled) setLoadError(String(e instanceof Error ? e.message : e)); })
      .finally(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const base = fieldsOf(listed);
  const changed = on !== !!listed || (on && (Object.keys(fields) as (keyof Fields)[]).some((k) => fields[k] !== base[k]));

  async function save() {
    if (on) {
      if (!fields.name.trim()) throw new Error(t("settings.privacy.page.directory_name_required"));
      await actions.publish({
        name: fields.name,
        tagline: fields.tagline,
        tags: normalizeListingTags(fields.tags),
        languages: normalizeListingLanguages(fields.languages),
      });
    } else {
      await actions.unpublish();
    }
    adopt(await actions.load());
  }

  useDraftSection("directory", loaded && changed, save, () => adopt(listed));

  async function toggle(next: boolean) {
    if (next) {
      const ok = await confirm({
        title: t("findable.consent_title"),
        body: t("findable.consent_body", { hub: homeHub ?? "" }),
        confirmLabel: t("findable.consent_confirm"),
      });
      if (!ok) return;
    }
    setOn(next);
  }

  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement>) => setFields((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("settings.privacy.page.directory")}</h2>
      <SettingsCard>
        <SettingsListRow
          title={t("settings.privacy.page.directory_toggle")}
          description={disabledReason ?? loadError ?? t("settings.privacy.page.directory_hint")}
        >
          <Switch label={t("settings.privacy.page.directory_toggle")} checked={on} disabled={!loaded || !!disabledReason} onChange={(v) => void toggle(v)} />
        </SettingsListRow>
        {/* Read-only where it cannot be published from: shown, not hidden. */}
        {on && (
          <fieldset className="vs-fieldset st-field-grid" disabled={!!disabledReason}>
            <input type="text" maxLength={48} value={fields.name} placeholder={t("findable.name")} aria-label={t("findable.name")} onChange={set("name")} />
            <input type="text" maxLength={160} value={fields.tagline} placeholder={t("settings.privacy.page.directory_tagline")} aria-label={t("findable.tagline")} onChange={set("tagline")} />
            <input type="text" value={fields.tags} placeholder={t("findable.tags_placeholder")} aria-label={t("findable.tags")} onChange={set("tags")} />
            <input type="text" value={fields.languages} placeholder={t("findable.languages_placeholder")} aria-label={t("findable.languages")} onChange={set("languages")} />
          </fieldset>
        )}
      </SettingsCard>
      {dialog}
    </div>
  );
}
