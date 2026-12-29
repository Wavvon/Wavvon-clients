import { hubCall } from "../http";
import { normalizeAuditPage, type AuditLogPage, type AuditLogQuery } from "@wavvon/ui";

// GET /admin/audit-log (ADMIN). Newest first on hubs with `audit.newest`;
// normalizeAuditPage reads either shape.
export async function getAuditLog(opts: AuditLogQuery): Promise<AuditLogPage> {
  const query = {
    event_type: opts.eventType || undefined,
    actor: opts.actor || undefined,
    staff_only: opts.staffOnly ? true : undefined,
    cursor: opts.cursor ?? undefined,
    limit: opts.limit,
  };
  return normalizeAuditPage(await hubCall((rest) => rest.GET("/admin/audit-log", { params: { query } })), opts.limit);
}
