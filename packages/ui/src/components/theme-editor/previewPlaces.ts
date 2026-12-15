export const PART_IDS = ["topbar", "sidebar", "header", "messages", "event", "composer", "members"] as const;
export type PartId = (typeof PART_IDS)[number];

export interface Place {
  part: PartId;
  /** What the preview draws there, matched against the rendered stage: one match is one "punto". */
  selector: string;
  /** The theme roles that drawing is made of. */
  roles: string[];
}

export const PLACES: Place[] = [
  { part: "topbar", selector: ".top-bar", roles: ["--bg-sunken", "--border"] },
  { part: "topbar", selector: ".top-bar-dms", roles: ["--text-muted"] },
  { part: "topbar", selector: ".top-bar-hubs", roles: ["--surface", "--text"] },
  { part: "topbar", selector: ".hub-tab:not(.active)", roles: ["--text", "--text-muted"] },
  { part: "topbar", selector: ".hub-tab.active", roles: ["--bg", "--text", "--accent"] },
  { part: "topbar", selector: ".hub-tab-voice", roles: ["--success"] },
  { part: "topbar", selector: ".hub-unread-pill.mention", roles: ["--danger", "--accent-text"] },
  { part: "topbar", selector: ".top-bar-search", roles: ["--surface", "--border", "--text-muted"] },
  { part: "sidebar", selector: ".te-sidebar", roles: ["--bg-sunken", "--bg", "--border"] },
  { part: "sidebar", selector: ".category-header", roles: ["--text-muted"] },
  { part: "sidebar", selector: ".channel-item:not(.selected)", roles: ["--text-muted"] },
  { part: "sidebar", selector: ".channel-item.selected", roles: ["--surface-hover", "--text"] },
  { part: "sidebar", selector: ".channel-item.unread", roles: ["--text"] },
  { part: "sidebar", selector: ".channel-unread-dot", roles: ["--accent"] },
  { part: "sidebar", selector: ".channel-participant", roles: ["--text-muted"] },
  { part: "sidebar", selector: ".channel-participant.speaking", roles: ["--text"] },
  { part: "sidebar", selector: ".channel-voice-count", roles: ["--text-muted"] },
  { part: "header", selector: ".channel-header", roles: ["--border"] },
  { part: "header", selector: ".channel-header-title", roles: ["--text"] },
  { part: "header", selector: ".channel-description", roles: ["--text-muted"] },
  { part: "messages", selector: ".te-content", roles: ["--bg"] },
  { part: "messages", selector: ".message-sender", roles: ["--text"] },
  { part: "messages", selector: ".message-time", roles: ["--text-muted"] },
  { part: "messages", selector: ".message-content", roles: ["--text"] },
  { part: "messages", selector: ".message-mentioned", roles: ["--accent"] },
  { part: "messages", selector: ".mention", roles: ["--accent"] },
  { part: "event", selector: ".event-card", roles: ["--surface", "--border", "--accent"] },
  { part: "event", selector: ".event-card .muted", roles: ["--text-muted"] },
  { part: "event", selector: ".event-card .btn-primary", roles: ["--accent", "--accent-text"] },
  { part: "event", selector: ".event-card .btn-secondary", roles: ["--surface", "--text"] },
  { part: "composer", selector: ".composer-shell", roles: ["--surface"] },
  { part: "composer", selector: ".composer-btn", roles: ["--text-muted"] },
  { part: "composer", selector: ".composer-send", roles: ["--accent", "--accent-text"] },
  { part: "members", selector: ".te-members", roles: ["--bg", "--border"] },
  { part: "members", selector: ".user-list-filter", roles: ["--surface", "--border", "--text-muted"] },
  { part: "members", selector: ".user-section-title", roles: ["--text-muted"] },
  { part: "members", selector: ".user-status-line", roles: ["--text-muted"] },
  { part: "members", selector: ".status-dot.online", roles: ["--status-online", "--success"] },
  { part: "members", selector: ".status-dot.away", roles: ["--status-away", "--warning"] },
  { part: "members", selector: ".status-dot.offline", roles: ["--text-faint"] },
];

/** How many places of the stage use each role. */
export function roleUsage(stage: ParentNode): Map<string, number> {
  const usage = new Map<string, number>();
  for (const p of PLACES) {
    const n = stage.querySelectorAll(p.selector).length;
    for (const r of p.roles) usage.set(r, (usage.get(r) ?? 0) + n);
  }
  return usage;
}

/** The roles a part draws with, in the order they first appear. */
export function rolesOfPart(stage: ParentNode, part: PartId): string[] {
  const out: string[] = [];
  for (const p of PLACES) {
    if (p.part !== part || stage.querySelectorAll(p.selector).length === 0) continue;
    for (const r of p.roles) if (!out.includes(r)) out.push(r);
  }
  return out;
}

/** The CSS that dots every place using `role`, scoped to the stage. */
export function dottedRule(role: string): string {
  const selectors = PLACES.filter((p) => p.roles.includes(role)).map((p) => p.selector);
  return selectors.length ? `.te-stage :is(${selectors.join(", ")}) { outline: 1.5px dotted var(--ed-accent); outline-offset: 2px; }` : "";
}
