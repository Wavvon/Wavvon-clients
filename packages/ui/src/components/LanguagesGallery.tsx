import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import i18n, { currentLanguageId, setLanguage, unregisterLanguagePack } from "@wavvon/i18n";
import {
  downloadLanguageListing,
  findInstalledLanguage,
  isLanguageUpdate,
  matchesCoverage,
  type CoverageFilter,
  type LanguageListing,
} from "../languages/gallery";
import { deviceLanguageStore, installDirectoryLangPack, type LanguageStore, type StoredLangPack } from "../languages/langPack";
import { EmptyPackError, endLangTrial, startLangTrial, type LangTrial } from "../languages/trial";
import { LanguageListingCard } from "./LanguageListingCard";
import { chooseLanguage } from "./settings/appearance/languageChoice";

interface Props {
  /** Fetch with a request timeout; each app supplies its own. */
  fetchWithTimeout: (url: string) => Promise<Response>;
  /** Base URL of the directory. The app does not render this when it has none. */
  discoveryUrl: string;
  /** Called after Keep switched the app language, so a pending choice in the settings draft can go. */
  onLanguageChanged?: () => void;
  store?: LanguageStore;
}

const PAGE_SIZE = 20;

function bareKey(pubkey: string): string {
  return pubkey.replace(/^ed25519:/, "").toLowerCase();
}

export function LanguagesGallery({ fetchWithTimeout, discoveryUrl, onLanguageChanged, store = deviceLanguageStore }: Props) {
  const { t } = useTranslation();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [listings, setListings] = useState<LanguageListing[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [unreachable, setUnreachable] = useState(false);
  const [coverage, setCoverage] = useState<CoverageFilter>("all");
  const [installed, setInstalled] = useState<StoredLangPack[]>([]);
  const [authors, setAuthors] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [trial, setTrial] = useState<(LangTrial & { listing: LanguageListing }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout>>(undefined);
  const trialRef = useRef(trial);
  trialRef.current = trial;
  const asked = useRef(new Set<string>());
  const base = discoveryUrl.replace(/\/+$/, "");

  const reload = useCallback(() => {
    store.list().then(setInstalled).catch(() => setInstalled([]));
  }, [store]);
  useEffect(reload, [reload]);

  function load(query: string, pageNum: number) {
    setLoading(true);
    const params = new URLSearchParams({ page: String(pageNum) });
    if (query.trim()) params.set("q", query.trim());
    fetchWithTimeout(`${base}/api/languages?${params.toString()}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<{ languages: LanguageListing[]; total: number }>;
      })
      .then((data) => {
        setListings(data.languages);
        setTotal(data.total);
        setUnreachable(false);
      })
      .catch(() => setUnreachable(true))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load(q, page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  // Authors are shown by the name on their directory listing; the key stays in the tooltip.
  useEffect(() => {
    for (const key of new Set(listings.map((l) => bareKey(l.author_pubkey)))) {
      if (asked.current.has(key)) continue;
      asked.current.add(key);
      fetchWithTimeout(`${base}/api/identities/${key}`)
        .then((res) => (res.ok ? (res.json() as Promise<{ name?: string }>) : null))
        .then((doc) => {
          if (doc && typeof doc.name === "string" && doc.name) setAuthors((a) => ({ ...a, [key]: doc.name as string }));
        })
        .catch(() => {});
    }
  }, [listings, base, fetchWithTimeout]);

  function onSearch(value: string) {
    setQ(value);
    clearTimeout(debounce.current);
    debounce.current = setTimeout(() => {
      setPage(1);
      load(value, 1);
    }, 300);
  }

  // Leaving the page puts the previous language back.
  useEffect(
    () => () => {
      clearTimeout(debounce.current);
      const open = trialRef.current;
      if (open) void endLangTrial(open);
    },
    [],
  );

  async function run(listing: LanguageListing, work: (bytes: Uint8Array) => Promise<void>) {
    setBusyId(listing.id);
    setError(null);
    try {
      await work(await downloadLanguageListing(listing, fetchWithTimeout));
    } catch (e) {
      setError(e instanceof EmptyPackError ? t("settings.language.gallery.unusable") : e instanceof Error ? e.message : t("settings.language.gallery.failed"));
    } finally {
      setBusyId(null);
    }
  }

  const have = (l: LanguageListing) => findInstalledLanguage(l, installed);

  const onTry = (l: LanguageListing) =>
    run(l, async (bytes) => {
      const started = await startLangTrial(bytes, l.id);
      setTrial({ ...started, listing: l });
    });

  async function install(l: LanguageListing, bytes: Uint8Array) {
    const pack = await installDirectoryLangPack(bytes, l, have(l)?.id, store);
    i18n.emit("wavvonLanguagesChanged");
    reload();
    return pack;
  }

  const onInstall = (l: LanguageListing) =>
    run(l, async (bytes) => {
      const pack = await install(l, bytes);
      // An updated pack that is the language in use is worn again, so the new strings show.
      if (currentLanguageId() === pack.id) await setLanguage(pack.id);
    });

  async function keep() {
    if (!trial) return;
    const { listing } = trial;
    setBusyId(listing.id);
    setError(null);
    try {
      const bytes = await downloadLanguageListing(listing, fetchWithTimeout);
      // The trial's own entry goes first, so the installed pack is the only one of its code.
      unregisterLanguagePack(trial.id);
      const pack = await install(listing, bytes);
      await chooseLanguage(pack.id);
      i18n.emit("wavvonLanguagesChanged");
      setTrial(null);
      onLanguageChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("settings.language.gallery.failed"));
    } finally {
      setBusyId(null);
    }
  }

  async function discard() {
    if (!trial) return;
    const open = trial;
    setTrial(null);
    await endLangTrial(open);
  }

  const visible = listings.filter((l) => matchesCoverage(l, coverage));

  const bar = trial && (
    <div className="settings-section" role="status" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <span style={{ flex: 1, fontSize: "var(--text-sm)" }}>{trial.previousT("settings.language.gallery.previewing", { name: trial.name })}</span>
      <button className="btn-small" disabled={busyId !== null} onClick={() => void keep()}>{trial.previousT("settings.language.gallery.keep")}</button>
      <button className="btn-small btn-secondary" disabled={busyId !== null} onClick={() => void discard()}>{trial.previousT("settings.language.gallery.discard")}</button>
    </div>
  );

  return (
    <div style={{ marginTop: 24 }}>
      {bar}
      <label className="settings-label">{t("settings.language.gallery.title")}</label>
      <input
        type="search"
        placeholder={t("settings.language.gallery.search")}
        aria-label={t("settings.language.gallery.search")}
        value={q}
        onChange={(e) => onSearch(e.target.value)}
        style={{ width: "100%", marginBottom: 12 }}
      />
      <div className="tg-filters">
        <select aria-label={t("settings.language.gallery.filter_coverage")} value={coverage} onChange={(e) => setCoverage(e.target.value as CoverageFilter)}>
          <option value="all">{t("settings.language.gallery.filter_coverage_all")}</option>
          <option value="50">{t("settings.language.gallery.coverage_50")}</option>
          <option value="80">{t("settings.language.gallery.coverage_80")}</option>
          <option value="full">{t("settings.language.gallery.coverage_full")}</option>
        </select>
      </div>
      {error && <p role="alert" style={{ color: "var(--danger)", fontSize: "var(--text-xs)" }}>{error}</p>}
      {unreachable && !loading && <p role="alert" className="muted" style={{ fontSize: "var(--text-sm)" }}>{t("settings.language.gallery.unreachable")}</p>}
      {loading && <p className="muted" style={{ fontSize: "var(--text-sm)" }}>{t("settings.language.gallery.loading")}</p>}
      {!loading && !unreachable && visible.length === 0 && <p className="muted" style={{ fontSize: "var(--text-sm)" }}>{t("settings.language.gallery.empty")}</p>}

      <div className="tg-grid">
        {visible.map((l) => {
          const installedPack = have(l);
          const update = isLanguageUpdate(l, installed);
          return (
            <LanguageListingCard
              key={l.id}
              listing={l}
              author={authors[bareKey(l.author_pubkey)]}
              installed={!!installedPack}
              update={update}
              trying={trial?.listing.id === l.id}
              busy={busyId === l.id}
              tryDisabled={!!trial || busyId !== null || (!!installedPack && !update)}
              onTry={() => void onTry(l)}
              onInstall={() => void onInstall(l)}
            />
          );
        })}
      </div>

      {total > PAGE_SIZE && (
        <div style={{ marginTop: 12, display: "flex", gap: 8, alignItems: "center" }}>
          {page > 1 && <button className="btn-secondary" onClick={() => setPage((p) => p - 1)}>{t("settings.language.gallery.previous")}</button>}
          <span className="muted" style={{ fontSize: "var(--text-sm)" }}>
            {t("settings.language.gallery.page", { page, total: Math.ceil(total / PAGE_SIZE) })}
          </span>
          {page * PAGE_SIZE < total && <button className="btn-secondary" onClick={() => setPage((p) => p + 1)}>{t("settings.language.gallery.next")}</button>}
        </div>
      )}
    </div>
  );
}
