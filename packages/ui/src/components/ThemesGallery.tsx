import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ThemesController } from "../hooks/useThemes";
import {
  downloadListing,
  findInstalled,
  isUpdate,
  listingPassesContrast,
  matchesFilters,
  type ContrastFilter,
  type ThemeListing,
  type VariantFilter,
} from "../themes/gallery";
import { newPackageId } from "../themes/packageStore";
import { loadTheme, resolveScheme } from "../themes/theme";
import { ThemeListingCard } from "./ThemeListingCard";
import { bareKey, useAuthorNames } from "./useAuthorNames";
import { hubErrorText } from "../utils/hubErrorText";

interface Props {
  controller: ThemesController;
  /** Fetch with a request timeout; each app supplies its own. */
  fetchWithTimeout: (url: string) => Promise<Response>;
  /** Base URL of the directory. The app does not render this when it has none. */
  discoveryUrl: string;
}

const PAGE_SIZE = 20;

export function ThemesGallery({ controller, fetchWithTimeout, discoveryUrl }: Props) {
  const { t } = useTranslation();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [listings, setListings] = useState<ThemeListing[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  // A self-hoster who never opted into the directory should not see a loud
  // connection error: the whole section hides itself.
  const [unreachable, setUnreachable] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tryingId, setTryingId] = useState<string | null>(null);
  const [variant, setVariant] = useState<VariantFilter>("all");
  const [contrast, setContrast] = useState<ContrastFilter>("all");
  const [error, setError] = useState<string | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout>>(undefined);

  function load(query: string, pageNum: number) {
    setLoading(true);
    const params = new URLSearchParams({ page: String(pageNum) });
    if (query.trim()) params.set("q", query.trim());
    fetchWithTimeout(`${discoveryUrl}/api/themes?${params.toString()}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<{ themes: ThemeListing[]; total: number }>;
      })
      .then((data) => {
        setListings(data.themes);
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

  function onSearch(value: string) {
    setQ(value);
    clearTimeout(debounce.current);
    debounce.current = setTimeout(() => {
      setPage(1);
      load(value, 1);
    }, 300);
  }

  const { discardPreview } = controller;
  const trialOpen = !!controller.preview;
  useEffect(() => {
    if (!trialOpen) setTryingId(null);
  }, [trialOpen]);
  // Leaving the page puts the previous theme back.
  useEffect(() => discardPreview, [discardPreview]);

  async function run(listing: ThemeListing, trying: boolean, work: (bytes: Uint8Array) => void | Promise<void>) {
    setBusyId(listing.id);
    if (trying) setTryingId(listing.id);
    setError(null);
    try {
      await work(await downloadListing(listing, fetchWithTimeout));
    } catch (e) {
      if (trying) setTryingId(null);
      setError(e instanceof Error ? e.message : t("settings.theme.gallery.failed"));
    } finally {
      setBusyId(null);
    }
  }

  const onTry = (l: ThemeListing) =>
    run(l, true, (bytes) => controller.startPreview(bytes, l.sha256, findInstalled(l, controller.themes)?.id));

  const onInstall = (l: ThemeListing) =>
    run(l, false, async (bytes) => {
      const pkg = loadTheme(bytes);
      await controller.saveTheme({ id: findInstalled(l, controller.themes)?.id ?? newPackageId(), sha256: l.sha256, ...pkg });
    });

  const authors = useAuthorNames(listings.map((l) => l.author_pubkey), discoveryUrl.replace(/\/+$/, ""), fetchWithTimeout);
  const scheme = resolveScheme(null, controller.mode, controller.systemDark);
  const visible = listings.filter((l) => matchesFilters(l, variant, contrast));

  const bar = controller.preview && (
    <div className="settings-section" role="status" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <span style={{ flex: 1, fontSize: "var(--text-sm)" }}>{t("settings.theme.gallery.previewing", { name: controller.preview.manifest.name })}</span>
      <button className="btn-small" onClick={() => void controller.keepPreview()}>{t("settings.theme.gallery.keep")}</button>
      <button className="btn-small btn-secondary" onClick={controller.discardPreview}>{t("settings.theme.gallery.discard")}</button>
    </div>
  );

  if (unreachable && !loading) return bar || null;

  return (
    <div style={{ marginTop: 24 }}>
      {bar}
      <input
        type="search"
        placeholder={t("settings.theme.gallery.search")}
        aria-label={t("settings.theme.gallery.search")}
        value={q}
        onChange={(e) => onSearch(e.target.value)}
        style={{ width: "100%", marginBottom: 12 }}
      />
      <div className="tg-filters">
        <select aria-label={t("settings.theme.gallery.filter_variant")} value={variant} onChange={(e) => setVariant(e.target.value as VariantFilter)}>
          <option value="all">{t("settings.theme.gallery.filter_variant_all")}</option>
          <option value="dark">{t("settings.theme.mode.dark")}</option>
          <option value="light">{t("settings.theme.mode.light")}</option>
        </select>
        <select aria-label={t("settings.theme.gallery.filter_contrast")} value={contrast} onChange={(e) => setContrast(e.target.value as ContrastFilter)}>
          <option value="all">{t("settings.theme.gallery.filter_contrast_all")}</option>
          <option value="ok">{t("settings.theme.gallery.contrast_ok")}</option>
          <option value="low">{t("settings.theme.gallery.contrast_low")}</option>
        </select>
      </div>
      {error && <p role="alert" style={{ color: "var(--danger)", fontSize: "var(--text-xs)" }}>{hubErrorText(error)}</p>}
      {loading && <p className="muted" style={{ fontSize: "var(--text-sm)" }}>{t("settings.theme.gallery.loading")}</p>}
      {!loading && visible.length === 0 && <p className="muted" style={{ fontSize: "var(--text-sm)" }}>{t("settings.theme.gallery.empty")}</p>}

      <div className="tg-grid">
        {visible.map((l) => {
          const installed = findInstalled(l, controller.themes);
          const update = isUpdate(l, controller.themes);
          return (
            <ThemeListingCard
              key={l.id}
              listing={l}
              author={authors[bareKey(l.author_pubkey)]}
              scheme={scheme}
              passes={listingPassesContrast(l)}
              installed={!!installed}
              update={update}
              trying={tryingId === l.id}
              busy={busyId === l.id}
              tryDisabled={trialOpen || busyId !== null || (!!installed && !update)}
              onTry={() => void onTry(l)}
              onInstall={() => void onInstall(l)}
            />
          );
        })}
      </div>

      {total > PAGE_SIZE && (
        <div style={{ marginTop: 12, display: "flex", gap: 8, alignItems: "center" }}>
          {page > 1 && <button className="btn-secondary" onClick={() => setPage((p) => p - 1)}>{t("settings.theme.gallery.previous")}</button>}
          <span className="muted" style={{ fontSize: "var(--text-sm)" }}>
            {t("settings.theme.gallery.page", { page, total: Math.ceil(total / PAGE_SIZE) })}
          </span>
          {page * PAGE_SIZE < total && <button className="btn-secondary" onClick={() => setPage((p) => p + 1)}>{t("settings.theme.gallery.next")}</button>}
        </div>
      )}
    </div>
  );
}
