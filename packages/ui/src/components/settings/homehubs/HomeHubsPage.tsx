import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../Avatar";
import { ChevronIcon } from "../../Icons";
import { useDraftSection } from "../SettingsDraft";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";

export interface HomeHubChoice {
  url: string;
  name: string;
  icon?: string | null;
  /** The hub's key, which seeds its fallback tile the way every other hub icon is seeded. */
  id?: string;
}

interface Props {
  /** The published list, first is the main one; null while it loads. */
  saved: string[] | null;
  /** Hubs this device has joined: their names, and what the address field suggests. */
  known: HomeHubChoice[];
  /** The hub open right now, for "add the hub you are in". */
  currentHubUrl?: string;
  /** A paired device cannot sign a list; it reads what the account published. */
  readOnly?: boolean;
  /** Publishes the list; throws on failure. May return a note to show under the card. */
  onSave: (urls: string[]) => Promise<string | void>;
  /** The app's own addition under the page (moving to the user client, hub build only). */
  extra?: ReactNode;
  className?: string;
}

const clean = (url: string) => url.trim().replace(/\/+$/, "");

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** U-HubCasa: the hubs that keep your profile and preferences, in order. */
export function HomeHubsPage({ saved, known, currentHubUrl, readOnly, onSave, extra, className }: Props) {
  const { t } = useTranslation();
  const [list, setList] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (saved) setList(saved);
  }, [saved]);

  const dirty = !!saved && (list.length !== saved.length || list.some((u, i) => u !== saved[i]));

  async function save() {
    setNote((await onSave(list)) ?? null);
  }

  useDraftSection("homehubs", dirty, save, () => setList(saved ?? []));

  const find = (url: string) => known.find((k) => clean(k.url) === clean(url));
  const nameOf = (url: string) => find(url)?.name ?? hostOf(url);

  function add(url: string) {
    const next = clean(url);
    if (!next || list.includes(next)) return;
    setList([...list, next]);
    setInput("");
  }

  function move(i: number, by: -1 | 1) {
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    setList(next);
  }

  const here = currentHubUrl ? clean(currentHubUrl) : null;

  return (
    <section className={className}>
      <h1>{t("settings.menu.user.homehubs")}</h1>
      <p className="st-lead">{t("settings.homehubs.page.lead")}</p>
      {readOnly && <p className="st-lead">{t("settings.account.home_hubs.paired_read_only", { label: t("settings.account.this_account_label") })}</p>}

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.homehubs.page.yours")}</h2>
        <SettingsCard>
          {saved === null && <p className="muted vs-row">{t("modal.loading")}</p>}
          {saved !== null && list.length === 0 && <p className="md-empty">{t("settings.account.home_hubs.empty")}</p>}
          {list.map((url, i) => (
            <SettingsListRow
              key={url}
              lead={<Avatar src={find(url)?.icon} name={nameOf(url)} pubkey={find(url)?.id ?? url} size={36} />}
              title={nameOf(url)}
              description={i === 0 ? `${hostOf(url)} · ${t("settings.homehubs.page.main")}` : hostOf(url)}
            >
              {!readOnly && (
                <>
                  {i > 0 && (
                    <button type="button" className="btn-small" aria-label={t("settings.account.home_hubs.move_up_aria")} onClick={() => move(i, -1)}>
                      <ChevronIcon size={12} dir="up" />
                    </button>
                  )}
                  {i < list.length - 1 && (
                    <button type="button" className="btn-small" aria-label={t("settings.account.home_hubs.move_down_aria")} onClick={() => move(i, 1)}>
                      <ChevronIcon size={12} dir="down" />
                    </button>
                  )}
                  <button type="button" className="btn-small" onClick={() => setList(list.filter((u) => u !== url))}>
                    {t("settings.homehubs.page.remove")}
                  </button>
                </>
              )}
            </SettingsListRow>
          ))}
          {!readOnly && (
            <div className="st-field-row">
              <input
                type="text"
                list="home-hub-known"
                value={input}
                placeholder={t("settings.homehubs.page.address")}
                aria-label={t("settings.account.home_hubs.url_aria")}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") add(input); }}
              />
              <datalist id="home-hub-known">
                {known.filter((k) => !list.includes(clean(k.url))).map((k) => <option key={k.url} value={clean(k.url)}>{k.name}</option>)}
              </datalist>
              <button type="button" className="btn-small" disabled={!input.trim()} onClick={() => add(input)}>
                {t("settings.homehubs.page.add")}
              </button>
            </div>
          )}
        </SettingsCard>
        {note && <p className="muted" role="status">{note}</p>}
      </div>

      {!readOnly && here && !list.includes(here) && (
        <p className="st-after">
          <button type="button" className="st-link" onClick={() => add(here)}>{t("settings.homehubs.page.add_current")}</button>
        </p>
      )}
      {extra}
    </section>
  );
}
