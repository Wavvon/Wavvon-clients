import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BadgeDef, MemberAdminInfo, RoleInfo } from "../../types";
import { askConfirm } from "../ConfirmDialog";
import { useSettingsSubpage } from "../settings/SettingsSubpage";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { BadgeAwardsList } from "./BadgeAwardsList";
import type { BadgeCatalogueActions } from "./BadgeCatalogueActions";
import { BadgeCreateDialog } from "./BadgeCreateDialog";
import { BadgeDetailDialog } from "./BadgeDetailDialog";
import { BadgeListRow } from "./BadgeListRow";
import { LegacyBadgeGrant } from "./LegacyBadgeGrant";
import { CrestEditor, type CrestEditorActions } from "./CrestEditor";
import { hubErrorText } from "../../utils/hubErrorText";

export interface BadgesSectionActions {
  /** Present only on hubs advertising `badges.catalogue`. */
  badgeCatalogue?: BadgeCatalogueActions;
  /** The one-off grant a hub without the catalogue keeps. `icon` is optional:
   *  desktop's Tauri command doesn't accept it yet. */
  grantUserBadge?: (subjectPubkey: string, label: string, description?: string, icon?: string) => Promise<void>;
  /** Present only on hubs advertising `hub.crest`, for badges.manage. */
  crest?: CrestEditorActions;
}

interface Props {
  actions: BadgesSectionActions;
  members: MemberAdminInfo[];
  listRoles?: () => Promise<RoleInfo[]>;
}

const RULES = ["member_age", "online", "messages", "active_days", "voice", "role_held"] as const;
const total = (d: BadgeDef) => Object.values(d.holders).reduce((a, b) => a + b, 0);

type View = { kind: "list" } | { kind: "awarded" } | { kind: "badge"; id: string };

/** H-Badge: the crest, then the badges the hub gives. A badge never opens a
 *  door, so none of this touches admission. */
export function BadgesSection({ actions, members, listRoles }: Props) {
  const { t } = useTranslation();
  const catalogue = actions.badgeCatalogue;
  const [defs, setDefs] = useState<BadgeDef[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [creating, setCreating] = useState(false);
  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const [granting, setGranting] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: "list" });

  async function reload() {
    if (!catalogue) return;
    try {
      setDefs(await catalogue.listBadgeDefs());
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  }
  useEffect(() => {
    void reload();
    listRoles?.().then(setRoles).catch(() => setRoles([]));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const programName = (pk?: string | null) =>
    pk ? members.find((m) => m.public_key === pk)?.display_name || pk.slice(0, 8) : undefined;
  const programs = useMemo(() => [...new Set(defs.map((d) => d.program_pubkey).filter((p): p is string => !!p))], [defs]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return defs
      .filter((d) => {
        if (q && !d.name.toLowerCase().includes(q)) return false;
        if (filter === "all") return true;
        if (filter.startsWith("program:")) return d.program_pubkey === filter.slice(8);
        return !d.program_pubkey && d.rule === filter;
      })
      .sort((a, b) => total(b) - total(a));
  }, [defs, query, filter]);

  async function run(fn: () => Promise<unknown>) {
    try {
      await fn();
      await reload();
    } catch (e) {
      setError(String(e));
    }
  }

  async function remove(d: BadgeDef) {
    if (!catalogue) return false;
    if (!(await askConfirm({
      title: t("hub.admin.badges.delete_confirm", { name: d.name }),
      body: t("hub.admin.badges.delete_body"),
      confirmLabel: t("hub.admin.badges.delete"),
      danger: true,
    }))) return false;
    await run(() => catalogue.deleteBadgeDef(d.id));
    return true;
  }

  const open = view.kind === "badge" ? defs.find((d) => d.id === view.id) : undefined;
  useSettingsSubpage(
    view.kind === "awarded"
      ? { title: t("hub.admin.people.badges.awarded"), onBack: () => setView({ kind: "list" }) }
      : open
        ? { title: open.name, onBack: () => setView({ kind: "list" }) }
        : null,
  );

  // The crest's draft lives in CrestEditor, so it stays mounted (hidden) while
  // a second-level view is open.
  const sub = catalogue && view.kind === "awarded"
    ? <BadgeAwardsList actions={catalogue} members={members} />
    : catalogue && open
      ? (
        <BadgeDetailDialog
          def={open}
          programName={programName(open.program_pubkey)}
          actions={catalogue}
          members={members}
          onChanged={() => void reload()}
          onDelete={async () => { if (await remove(open)) setView({ kind: "list" }); }}
        />
      )
      : null;

  return (
    <section>
      <h1>{t("settings.menu.hub.badges")}</h1>
      {sub}
      <div hidden={!!sub}>
      <p className="st-lead">{t("hub.admin.people.badges.lead")}</p>
      {catalogue && actions.crest && <CrestEditor actions={actions.crest} badges={defs} />}
      {catalogue ? (
        <div className="vs-group">
          <div className="pp-group-head">
            <h2 className="vs-group-title">{t("hub.admin.people.badges.title")}</h2>
            <button type="button" className="st-link" onClick={() => setView({ kind: "awarded" })}>{t("hub.admin.people.badges.awarded_link")}</button>
          </div>
          <div className="pp-toolbar">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("hub.admin.people.badges.search")}
              aria-label={t("hub.admin.people.badges.search")}
            />
            <select aria-label={t("hub.admin.badges.filter")} value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">{t("hub.admin.people.badges.filter_all")}</option>
              <option value="manual">{t("hub.admin.badges.rule.manual")}</option>
              {RULES.map((r) => <option key={r} value={r}>{t(`hub.admin.badges.rule.${r}`)}</option>)}
              {programs.map((p) => (
                <option key={p} value={`program:${p}`}>{t("hub.admin.badges.rule.program", { name: programName(p) })}</option>
              ))}
            </select>
            <button type="button" className="btn-primary btn-small" onClick={() => setCreating(true)}>{t("hub.admin.people.badges.new")}</button>
          </div>
          {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
          {shown.length === 0 ? (
            <p className="muted">{t(defs.length === 0 ? "hub.admin.badges.empty" : "hub.admin.badges.empty_filtered")}</p>
          ) : (
            <SettingsCard>
              {shown.map((d) => (
                <BadgeListRow
                  key={d.id}
                  def={d}
                  members={members}
                  actions={catalogue}
                  granting={granting === d.id}
                  onGrant={() => setGranting(granting === d.id ? null : d.id)}
                  onGranted={() => { setGranting(null); void reload(); }}
                  onOpen={() => setView({ kind: "badge", id: d.id })}
                  onToggleHidden={() => void run(() => catalogue.setBadgeDefHidden(d.id, !d.hidden))}
                  onDelete={() => void remove(d)}
                />
              ))}
            </SettingsCard>
          )}
          {creating && (
            <BadgeCreateDialog
              actions={catalogue}
              roles={roles}
              onClose={() => setCreating(false)}
              onCreated={() => { setCreating(false); void reload(); }}
            />
          )}
        </div>
      ) : actions.grantUserBadge ? (
        <LegacyBadgeGrant grant={actions.grantUserBadge} />
      ) : (
        <p className="muted">{t("hub.admin.badges.unsupported")}</p>
      )}
      </div>
    </section>
  );
}
