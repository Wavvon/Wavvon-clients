import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { Switch } from "../settings/Switch";
import { useDraftSection } from "../settings/SettingsDraft";
import type { SurveyAdmin, SurveyQuestionAdmin, SurveyChoiceAdmin } from "../../types";
import { errorText } from "../../utils/hubErrorText";

export interface JoinFormActions {
  getSurveyAdmin: () => Promise<SurveyAdmin | null>;
  setSurveyAdmin: (survey: SurveyAdmin) => Promise<void>;
  loadAssignableRoles: () => Promise<{ id: string; name: string }[]>;
  /** The hub's channels, for a choice that shows channels (`channels.browse`).
   *  Absent where the hub has no Browse channels: no mapping is offered. */
  loadChannels?: () => Promise<{ id: string; name: string; is_category: boolean }[]>;
}

type Kind = SurveyQuestionAdmin["kind"];

function uid(): string {
  try { return crypto.randomUUID(); } catch { return `s-${Date.now()}-${Math.floor(Math.random() * 1e9)}`; }
}

const MANY = "__many__";
const emptyForm = (): SurveyAdmin => ({ id: uid(), enabled: false, questions: [] });
const orUndefined = (v: string) => (v.trim() === "" ? undefined : Math.max(1, Number(v) || 1));

interface Props {
  actions: JoinFormActions | undefined;
  /** The application gives no role; the survey's choices may. */
  purpose: "application" | "onboarding";
  /** `admission.application`: the multi and consent kinds and per-question limits. */
  extendedKinds: boolean;
  /** Why the box cannot be used on this hub; it stays on screen, disabled. */
  unavailable?: string;
  toggleTitle: string;
  toggleHint: string;
  kinds: Kind[];
}

/** One of the two boxes of Questionario: a switch, the questions as rows that
 *  open inline, and the buttons that add one. Edits wait for the page's Save. */
export function JoinFormBox({ actions, purpose, extendedKinds, unavailable, toggleTitle, toggleHint, kinds }: Props) {
  const { t } = useTranslation();
  const survey = purpose === "onboarding";
  const [form, setForm] = useState<SurveyAdmin>(emptyForm);
  const [saved, setSaved] = useState<SurveyAdmin | null>(null);
  const [roles, setRoles] = useState<{ id: string; name: string }[]>([]);
  const [channels, setChannels] = useState<{ id: string; name: string }[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const off = !actions || !!unavailable;

  useEffect(() => {
    if (!actions) return;
    let cancelled = false;
    actions.getSurveyAdmin()
      .then((s) => { if (!cancelled) { const f = s ?? emptyForm(); setForm(f); setSaved(f); } })
      .catch((e) => { if (!cancelled) { setError(errorText(e)); setSaved(form); } });
    actions.loadAssignableRoles().then((r) => { if (!cancelled) setRoles(r.filter((x) => x.id !== "builtin-everyone")); }).catch(() => {});
    if (survey && actions.loadChannels) {
      actions.loadChannels()
        .then((cs) => { if (!cancelled) setChannels(cs.filter((c) => !c.is_category)); })
        .catch(() => {});
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions]);

  useDraftSection(
    `join-form-${purpose}`,
    !off && saved !== null && JSON.stringify(form) !== JSON.stringify(saved),
    async () => {
      await actions!.setSurveyAdmin(form);
      setSaved(form);
    },
    () => { if (saved) setForm(saved); },
  );

  const patchQuestion = (qid: string, p: Partial<SurveyQuestionAdmin>) =>
    setForm((f) => ({ ...f, questions: f.questions.map((q) => (q.id === qid ? { ...q, ...p } : q)) }));
  const patchChoices = (q: SurveyQuestionAdmin, fn: (c: SurveyChoiceAdmin[]) => SurveyChoiceAdmin[]) =>
    patchQuestion(q.id, { choices: fn(q.choices ?? []) });

  function add(kind: Kind) {
    const id = uid();
    setForm((f) => ({
      ...f,
      questions: [...f.questions, {
        id, prompt: "", kind, required: kind === "consent", display_order: f.questions.length,
        choices: kind === "choice" || kind === "multi" ? [] : undefined,
      }],
    }));
    setOpenId(id);
  }

  const roleName = (id: string) => roles.find((r) => r.id === id)?.name ?? id;
  const channelName = (id: string) => channels?.find((c) => c.id === id)?.name ?? id;
  function choiceSummary(c: SurveyChoiceAdmin): string {
    let s = c.label;
    if (survey && c.role_ids.length > 0) s += ` → ${t("hub.admin.join.form.role_of", { roles: c.role_ids.map(roleName).join(", ") })}`;
    if (survey && (c.channel_ids?.length ?? 0) > 0) s += ` → ${t("hub.admin.join.form.shows_channels", { channels: c.channel_ids!.map(channelName).join(", ") })}`;
    return s;
  }
  function summary(q: SurveyQuestionAdmin): string {
    const parts = [t(`hub.admin.join.form.kind.${q.kind}`)];
    if (q.kind === "choice" || q.kind === "multi") {
      const choices = q.choices ?? [];
      parts.push(choices.length === 0
        ? t("hub.admin.join.form.no_choices")
        : choices.map(choiceSummary).join(", "));
    }
    if (q.kind === "consent") { if (q.required) parts.push(t("hub.admin.join.form.consent_required")); }
    else if (q.required) parts.push(t("hub.admin.join.form.required"));
    return parts.join(" · ");
  }

  const kindLabel = (k: Kind) => t(`hub.admin.join.form.add.${k}`);
  const needsExtended = (k: Kind) => (k === "multi" || k === "consent") && !extendedKinds;

  function editor(q: SurveyQuestionAdmin) {
    return (
      <div className="jn-edit">
        <input
          type="text"
          value={q.prompt}
          placeholder={t("hub.admin.survey.prompt_placeholder")}
          aria-label={t("hub.admin.join.form.prompt")}
          onChange={(e) => patchQuestion(q.id, { prompt: e.target.value })}
        />
        {extendedKinds && (
          <input
            type="text"
            value={q.help ?? ""}
            placeholder={t("hub.admin.survey.help_placeholder")}
            aria-label={t("hub.admin.survey.help_placeholder")}
            onChange={(e) => patchQuestion(q.id, { help: e.target.value || undefined })}
          />
        )}
        <div className="jn-edit-line">
          <label className="checkbox-label">
            <input type="checkbox" checked={q.required} onChange={(e) => patchQuestion(q.id, { required: e.target.checked })} />
            {t("hub.admin.join.form.required_label")}
          </label>
          {extendedKinds && q.kind === "text" && (
            <>
              <label className="checkbox-label">
                <input type="checkbox" checked={q.multiline ?? false} onChange={(e) => patchQuestion(q.id, { multiline: e.target.checked })} />
                {t("hub.admin.survey.multiline")}
              </label>
              <label className="muted">
                {t("hub.admin.survey.max_len")}{" "}
                <input type="number" className="hb-number" min={1} value={q.max_len ?? ""} onChange={(e) => patchQuestion(q.id, { max_len: orUndefined(e.target.value) })} />
              </label>
            </>
          )}
          {extendedKinds && q.kind === "multi" && (
            <label className="muted">
              {t("hub.admin.survey.max_choices")}{" "}
              <input type="number" className="hb-number" min={1} value={q.max_choices ?? ""} onChange={(e) => patchQuestion(q.id, { max_choices: orUndefined(e.target.value) })} />
            </label>
          )}
        </div>
        {(q.kind === "choice" || q.kind === "multi") && (
          <div className="jn-choices">
            {(q.choices ?? []).map((c) => (
              <div key={c.id} className="jn-choice">
                <input
                  type="text"
                  value={c.label}
                  placeholder={t("hub.admin.survey.choice_placeholder")}
                  aria-label={t("hub.admin.survey.choice_placeholder")}
                  onChange={(e) => patchChoices(q, (cs) => cs.map((x) => (x.id === c.id ? { ...x, label: e.target.value } : x)))}
                />
                {survey && (
                  <label className="jn-roles">
                    <span className="muted">{t("hub.admin.join.form.choice_roles")}</span>
                    <select
                      value={c.role_ids.length > 1 ? MANY : c.role_ids[0] ?? ""}
                      onChange={(e) => patchChoices(q, (cs) => cs.map((x) => (x.id === c.id ? { ...x, role_ids: e.target.value && e.target.value !== MANY ? [e.target.value] : x.role_ids.length > 1 && e.target.value === MANY ? x.role_ids : [] } : x)))}
                    >
                      <option value="">{t("hub.admin.join.form.no_role")}</option>
                      {c.role_ids.length > 1 && <option value={MANY}>{t("hub.admin.join.form.many_roles", { count: c.role_ids.length })}</option>}
                      {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </label>
                )}
                {survey && channels && (
                  <details className="jn-channels">
                    <summary className="muted">
                      {t("hub.admin.join.form.choice_channels", { count: c.channel_ids?.length ?? 0 })}
                    </summary>
                    {channels.length === 0 && <p className="muted">{t("hub.admin.join.form.no_channels")}</p>}
                    {channels.map((ch) => {
                      const on = c.channel_ids?.includes(ch.id) ?? false;
                      return (
                        <label key={ch.id} className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() => patchChoices(q, (cs) => cs.map((x) => {
                              if (x.id !== c.id) return x;
                              const ids = x.channel_ids ?? [];
                              return { ...x, channel_ids: on ? ids.filter((i) => i !== ch.id) : [...ids, ch.id] };
                            }))}
                          />
                          {ch.name}
                        </label>
                      );
                    })}
                  </details>
                )}
                <button type="button" className="btn-small danger" onClick={() => patchChoices(q, (cs) => cs.filter((x) => x.id !== c.id))}>
                  {t("hub.admin.join.form.remove")}
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn-secondary btn-small"
              onClick={() => patchChoices(q, (cs) => [...cs, { id: uid(), label: "", display_order: cs.length, role_ids: [] }])}
            >
              {t("hub.admin.survey.add_choice")}
            </button>
          </div>
        )}
        <div className="jn-edit-line">
          <button type="button" className="btn-secondary btn-small" onClick={() => setOpenId(null)}>{t("hub.admin.join.form.done")}</button>
        </div>
      </div>
    );
  }

  return (
    <SettingsCard>
      {(unavailable || error) && <p className={`vs-row-desc jn-reason${error ? " error-text" : ""}`}>{unavailable ?? error}</p>}
      <SettingsListRow title={toggleTitle} description={toggleHint}>
        <Switch label={toggleTitle} checked={form.enabled} disabled={off} onChange={(v) => setForm((f) => ({ ...f, enabled: v }))} />
      </SettingsListRow>
      {form.questions.map((q, i) => (
        <SettingsListRow
          key={q.id}
          className="jn-question"
          lead={<span className="jn-num">{i + 1}</span>}
          title={q.prompt || t("hub.admin.join.form.untitled")}
          description={summary(q)}
          extra={openId === q.id && editor(q)}
        >
          <button type="button" className="btn-secondary btn-small" onClick={() => setOpenId(openId === q.id ? null : q.id)}>{t("hub.admin.join.form.edit")}</button>
          <button
            type="button"
            className="btn-small danger"
            onClick={() => setForm((f) => ({ ...f, questions: f.questions.filter((x) => x.id !== q.id) }))}
          >
            {t("hub.admin.join.form.remove")}
          </button>
        </SettingsListRow>
      ))}
      <div className="vs-row jn-add">
        <span className="vs-row-desc">{t("hub.admin.join.form.add")}</span>
        <div className="st-actions">
          {kinds.map((k) => (
            <button key={k} type="button" className="btn-secondary btn-small" disabled={off || needsExtended(k)} onClick={() => add(k)}>{kindLabel(k)}</button>
          ))}
        </div>
        {!off && kinds.some(needsExtended) && <span className="vs-row-desc">{t("hub.admin.join.form.extended_unsupported")}</span>}
      </div>
    </SettingsCard>
  );
}
