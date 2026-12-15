import React from "react";
import { useTranslation } from "react-i18next";
import type { HubCardData } from "../../utils/hubCard";
import { HubCard } from "../HubCard";

/** The invite landing's backdrop: the image when there is one, else the two
 *  colours, else nothing. Shared with the admin preview so both paint the
 *  same thing. */
export function landingBackdrop(
  imageUrl: string | null | undefined,
  colors: [string, string] | null | undefined,
): React.CSSProperties | undefined {
  if (imageUrl) return { backgroundImage: `url("${imageUrl}")` };
  if (colors) return { backgroundImage: `linear-gradient(135deg, ${colors[0]}, ${colors[1]})` };
  return undefined;
}

/**
 * First run, in two halves: the hub you were invited to (or, with no invite,
 * what Wavvon is) on the left, the step on the right with "Step n of N".
 */
export function OnboardingFrame({ hub, step, total, children }: {
  hub?: HubCardData | null;
  step?: number;
  total?: number;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const backdrop = landingBackdrop(hub?.imageUrl, hub?.colors);
  return (
    <div className="onboarding onboarding--split">
      <aside className={`onboarding-side${hub ? " hub" : ""}`} style={backdrop}>
        <div className="onboarding-side-scrim">
          {hub ? (
            <>
              <p className="onboarding-mark">{t("onboarding.frame.invited")}</p>
              <HubCard data={hub} banner={false} />
            </>
          ) : (
            <>
              <p className="onboarding-mark">{t("app.title")}</p>
              <dl className="onboarding-explainer">
                <dt>{t("onboarding.frame.identity_title")}</dt>
                <dd>{t("onboarding.frame.identity_text")}</dd>
                <dt>{t("onboarding.frame.hubs_title")}</dt>
                <dd>{t("onboarding.frame.hubs_text")}</dd>
                <dt>{t("onboarding.frame.alliances_title")}</dt>
                <dd>{t("onboarding.frame.alliances_text")}</dd>
              </dl>
            </>
          )}
        </div>
      </aside>
      <main className="onboarding-card">
        {step != null && total != null && (
          <p className="onboarding-step">{t("onboarding.frame.step", { step, total })}</p>
        )}
        {children}
      </main>
    </div>
  );
}
