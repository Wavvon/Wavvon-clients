import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatPubkey } from "@wavvon/core";
import type { RecoveryContactsSectionActions, RecoveryPerson } from "../RecoveryContactsSection";
import { Avatar } from "../../Avatar";
import { useDraftSection } from "../SettingsDraft";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";

const MAX_CONTACTS = 5;

interface Saved {
  threshold: number;
  contacts: { pubkey: string; display_name?: string | null }[];
}

/** A majority of `n`: where the threshold starts, never 0. */
function majority(n: number): number {
  return Math.floor(n / 2) + 1;
}

/** "Chi può garantire per te": the contacts and how many must confirm, edited as a draft. */
export function ContactsCard({ hubName, actions, people }: { hubName: string; actions: RecoveryContactsSectionActions; people: RecoveryPerson[] }) {
  const { t } = useTranslation();
  const [saved, setSaved] = useState<Saved | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [threshold, setThreshold] = useState(1);
  const [query, setQuery] = useState("");
  const [notFound, setNotFound] = useState(false);

  async function load() {
    const s = await actions.getContacts();
    const next = { threshold: Math.max(1, s.threshold), contacts: s.contacts };
    setSaved(next);
    setPicked(next.contacts.map((c) => c.pubkey));
    setThreshold(next.threshold);
  }

  useEffect(() => {
    load().catch(() => setSaved({ threshold: 1, contacts: [] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const savedKeys = saved?.contacts.map((c) => c.pubkey) ?? [];
  const sameList = picked.length === savedKeys.length && picked.every((k) => savedKeys.includes(k));
  const dirty = !!saved && (!sameList || (picked.length > 0 && threshold !== saved.threshold));

  async function save() {
    if (picked.length === 0) {
      for (const k of savedKeys) await actions.removeContact(k);
    } else {
      await actions.setContacts(threshold, picked);
    }
    await load();
  }

  useDraftSection("recovery-contacts", dirty, save, () => {
    setPicked(savedKeys);
    setThreshold(saved?.threshold ?? 1);
  });

  const person = (pubkey: string): RecoveryPerson => {
    const known = people.find((p) => p.pubkey === pubkey);
    if (known) return known;
    const c = saved?.contacts.find((x) => x.pubkey === pubkey);
    return { pubkey, display_name: c?.display_name ?? null };
  };
  const nameOf = (p: RecoveryPerson) => p.display_name || formatPubkey(p.pubkey);

  function setList(next: string[]) {
    setPicked(next);
    setThreshold((th) => (next.length === 0 ? 1 : th < 1 || th > next.length ? majority(next.length) : th));
  }

  function add() {
    const q = query.trim().toLowerCase();
    if (!q) return;
    const pool = people.filter((p) => !picked.includes(p.pubkey));
    const exact = pool.filter((p) => (p.display_name ?? "").toLowerCase() === q);
    const partial = pool.filter((p) => (p.display_name ?? "").toLowerCase().includes(q));
    const hit = exact[0] ?? (partial.length === 1 ? partial[0] : null);
    if (!hit) { setNotFound(true); return; }
    setNotFound(false);
    setQuery("");
    setList([...picked, hit.pubkey]);
  }

  const full = picked.length >= MAX_CONTACTS;
  const options = Array.from({ length: picked.length }, (_, i) => i + 1);

  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("settings.recovery.page.contacts")}</h2>
      <SettingsCard>
        {picked.map((k) => {
          const p = person(k);
          return (
            <SettingsListRow key={k} lead={<Avatar src={p.avatar} name={nameOf(p)} pubkey={k} size={36} />} title={nameOf(p)}>
              <button type="button" className="btn-small" onClick={() => setList(picked.filter((x) => x !== k))}>
                {t("settings.recovery.page.remove")}
              </button>
            </SettingsListRow>
          );
        })}
        <div className="st-field-row">
          <input
            type="search"
            list="recovery-members"
            value={query}
            disabled={full}
            placeholder={t("settings.recovery.page.search", { hub: hubName })}
            aria-label={t("settings.recovery.page.search", { hub: hubName })}
            onChange={(e) => { setQuery(e.target.value); setNotFound(false); }}
            onKeyDown={(e) => { if (e.key === "Enter") add(); }}
          />
          <datalist id="recovery-members">
            {people.filter((p) => p.display_name && !picked.includes(p.pubkey)).map((p) => <option key={p.pubkey} value={p.display_name!} />)}
          </datalist>
          <button type="button" className="btn-small" disabled={full || !query.trim()} onClick={add}>
            {t("settings.recovery.page.add")}
          </button>
        </div>
        {notFound && <p className="vs-error" role="alert">{t("settings.recovery.page.not_found")}</p>}
        <SettingsListRow title={t("settings.recovery.page.threshold")}>
          <select
            aria-label={t("settings.recovery.page.threshold")}
            value={picked.length === 0 ? "" : threshold}
            disabled={picked.length === 0}
            onChange={(e) => setThreshold(Number(e.target.value))}
          >
            {picked.length === 0 && <option value="">0</option>}
            {options.map((n) => <option key={n} value={n}>{t("settings.recovery.page.of", { n, total: picked.length })}</option>)}
          </select>
        </SettingsListRow>
      </SettingsCard>
    </div>
  );
}
