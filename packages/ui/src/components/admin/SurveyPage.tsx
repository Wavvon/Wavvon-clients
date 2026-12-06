import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { JoinFormBox, type JoinFormActions } from "./JoinFormBox";
import { SurveyResponsesList } from "./SurveyResponsesList";
import type { SurveyResponseView } from "../../types";

export interface SurveyAdminSectionActions extends JoinFormActions {
  getSurveyResponses: () => Promise<SurveyResponseView[]>;
}

interface Props {
  /** The survey after joining. */
  survey: SurveyAdminSectionActions;
  /** The application before joining; absent on a hub without `admission.application`. */
  application?: JoinFormActions;
  extendedKinds: boolean;
}

/** H-Questionario: two boxes on one form engine. *Prima di entrare* is the
 *  application, read by a moderator in Richieste and giving no role; *Dopo
 *  l'ingresso* is the survey, whose choices may give roles. */
export function SurveyPage({ survey, application, extendedKinds }: Props) {
  const { t } = useTranslation();
  const [responses, setResponses] = useState<SurveyResponseView[] | null>(null);
  const [showResponses, setShowResponses] = useState(false);

  useEffect(() => {
    survey.getSurveyResponses().then(setResponses).catch(() => setResponses([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const count = responses?.length ?? 0;
  return (
    <section>
      <h1>{t("settings.menu.hub.survey")}</h1>
      <p className="st-lead">{t("hub.admin.join.survey.lead")}</p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.join.survey.before")}</h2>
        <JoinFormBox
          actions={extendedKinds ? application : undefined}
          purpose="application"
          extendedKinds
          unavailable={extendedKinds && application ? undefined : t("hub.admin.join.survey.application_unsupported")}
          toggleTitle={t("hub.admin.join.survey.before_toggle")}
          toggleHint={t("hub.admin.join.survey.before_hint")}
          kinds={["text", "choice", "multi", "consent"]}
        />
      </div>

      <div className="vs-group">
        <div className="jn-group-head">
          <h2 className="vs-group-title">{t("hub.admin.join.survey.after")}</h2>
          <button type="button" className="st-link" disabled={count === 0} aria-expanded={showResponses} onClick={() => setShowResponses((v) => !v)}>
            {t("hub.admin.join.survey.responses", { count })} ›
          </button>
        </div>
        <JoinFormBox
          actions={survey}
          purpose="onboarding"
          extendedKinds={extendedKinds}
          toggleTitle={t("hub.admin.join.survey.after_toggle")}
          toggleHint={t("hub.admin.join.survey.after_hint")}
          kinds={["text", "choice", "multi"]}
        />
        {showResponses && responses && <SurveyResponsesList responses={responses} />}
      </div>
    </section>
  );
}
