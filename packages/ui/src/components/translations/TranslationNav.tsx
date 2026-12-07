import { useTranslation } from "react-i18next";
import { LockIcon } from "../Icons";
import { AREA_IDS, AREA_LABEL, type AreaStat, type FilterCounts, type FilterId, type View } from "../../languages/translationModel";

interface Props {
  stats: AreaStat[];
  counts: FilterCounts;
  view: View;
  /** "0.10": the release the pack was made against, null when it names none. */
  since: string | null;
  onView: (view: View) => void;
}

/** Left column of the editor: the areas with their coverage, then the filters. */
export function TranslationNav({ stats, counts, view, since, onView }: Props) {
  const { t } = useTranslation();
  const isArea = (id: string) => view.kind === "area" && view.id === id;
  const isFilter = (id: FilterId) => view.kind === "filter" && view.id === id;
  const filter = (id: FilterId, label: string, count: number | null, tone: "amber" | "red" | "plain", disabled?: string) => (
    <button type="button" className={`tr-nav-item${isFilter(id) ? " active" : ""}`} aria-current={isFilter(id) || undefined} disabled={!!disabled} title={disabled} onClick={() => onView({ kind: "filter", id })}>
      <span>{label}</span>
      {count !== null && <span className={`tr-count ${tone}`}>{count}</span>}
    </button>
  );
  return (
    <nav className="tr-nav" aria-label={t("translations.editor.areas")}>
      <span className="tr-nav-head">{t("translations.editor.areas")}</span>
      {AREA_IDS.map((id) => {
        const stat = stats.find((s) => s.id === id)!;
        return (
          <button key={id} type="button" className={`tr-nav-item${isArea(id) ? " active" : ""}${stat.locked ? " locked" : ""}`} aria-current={isArea(id) || undefined} onClick={() => onView({ kind: "area", id })}>
            <span>{t(AREA_LABEL[id])}</span>
            {stat.locked ? (
              <span className="tr-nav-lock"><LockIcon size={12} />{t("translations.editor.locked")}</span>
            ) : (
              <>
                <span className="tr-mono">{stat.percent}%</span>
                <span className="tr-bar" style={{ ["--pct" as string]: `${stat.percent}%` }} aria-hidden="true" />
              </>
            )}
          </button>
        );
      })}
      <div className="tr-nav-rule" />
      <span className="tr-nav-head">{t("translations.editor.show")}</span>
      {filter("todo", t("translations.filter.todo"), counts.todo, "amber")}
      {filter("invalid", t("translations.filter.invalid"), counts.invalid, "red")}
      {filter(
        "new",
        since ? t("translations.filter.new", { version: since }) : t("translations.filter.new_unknown"),
        counts.new,
        "plain",
        since ? undefined : t("translations.filter.new_reason"),
      )}
    </nav>
  );
}
