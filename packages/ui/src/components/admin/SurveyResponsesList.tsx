import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatPubkey, formatRelative } from "@wavvon/core";
import { SettingsCard } from "../settings/voice/SettingsCard";
import type { SurveyResponseView } from "../../types";

/** The answers members gave to the survey, each opening to its questions. */
export function SurveyResponsesList({ responses }: { responses: SurveyResponseView[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <SettingsCard className="jn-responses">
      {responses.length === 0 && <p className="vs-row-desc jn-reason">{t("hub.admin.survey.responses_empty")}</p>}
      {responses.map((r) => (
        <div key={r.response_id} className="survey-response">
          <button
            type="button"
            className="survey-response-head"
            aria-expanded={open === r.response_id}
            onClick={() => setOpen((cur) => (cur === r.response_id ? null : r.response_id))}
          >
            <span>
              <span className="survey-response-name">{r.display_name || t("hub.admin.survey.no_name")}</span>
              <span className="member-pk">{formatPubkey(r.pubkey)}</span>
            </span>
            <span className="muted">{formatRelative(r.submitted_at)}</span>
          </button>
          {open === r.response_id && (
            <dl className="survey-answer-list">
              {r.answers.map((a) => (
                <div key={a.question_id} className="survey-answer-item">
                  <dt className="muted">{a.prompt}</dt>
                  <dd>{a.choice_label ?? a.text_answer ?? <span className="muted">—</span>}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      ))}
    </SettingsCard>
  );
}
