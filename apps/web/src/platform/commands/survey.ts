import type { components } from "@wavvon/sdk";
import { hubCall } from "../http";
import { activeHubCapabilities } from "../session";
import { fetchAllPages, LIST_CURSOR_ADMIN_CAP, LIST_MAX_PAGES, LIST_PAGE_SIZE, pageQuery } from "./paged";
import type { ApplicationStatus, Survey, SurveyAnswer, SurveyResponseAdmin, SurveyChoice, SurveyQuestion, SurveyAdmin, SurveyResponseView } from "@wavvon/ui";

export type { SurveyChoice, SurveyQuestion, SurveyAdmin, SurveyResponseView };

export type SurveyAnswerInput = components["schemas"]["SurveyAnswerInput"];

// --- Admin ---
export async function getSurveyAdmin(): Promise<SurveyAdmin | null> {
  return (await hubCall((rest) => rest.GET("/admin/survey"))) as unknown as SurveyAdmin | null;
}
export async function setSurveyAdmin(survey: SurveyAdmin): Promise<void> {
  await hubCall((rest) => rest.PUT("/admin/survey", { body: survey }));
}
// The join application, for a joiner held pending (join-forms.md).
export async function getApplicationForm(): Promise<Survey | null> {
  return (await hubCall((rest) => rest.GET("/application"))) as unknown as Survey | null;
}
export async function getApplicationStatus(): Promise<ApplicationStatus> {
  return (await hubCall((rest) => rest.GET("/application/status"))) as unknown as ApplicationStatus;
}
export async function submitApplication(surveyId: string, answers: SurveyAnswer[]): Promise<void> {
  await hubCall((rest) => rest.POST("/application", { body: { survey_id: surveyId, answers } }));
}

// A joiner's answers, and the rejection, from the approval queue.
export async function getApplicationResponse(pubkey: string): Promise<SurveyResponseAdmin | null> {
  return (await hubCall((rest) =>
    rest.GET("/admin/application/responses/{pubkey}", { params: { path: { pubkey } } }),
  )) as unknown as SurveyResponseAdmin | null;
}
export async function rejectApplication(pubkey: string, reason: string): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/hub/pending/{pubkey}/reject", {
      params: { path: { pubkey } },
      body: { reason: reason || undefined },
    }),
  );
}

// The join application's editor: same shape as the survey, its own route.
export async function getApplicationAdmin(): Promise<SurveyAdmin | null> {
  return (await hubCall((rest) => rest.GET("/admin/application"))) as unknown as SurveyAdmin | null;
}
export async function setApplicationAdmin(form: SurveyAdmin): Promise<void> {
  await hubCall((rest) => rest.PUT("/admin/application", { body: form }));
}
export async function getSurveyResponses(): Promise<SurveyResponseView[]> {
  return fetchAllPages<SurveyResponseView>({
    capabilities: activeHubCapabilities(),
    capability: LIST_CURSOR_ADMIN_CAP,
    pageSize: LIST_PAGE_SIZE,
    maxPages: LIST_MAX_PAGES,
    cursorOf: (r) => r.response_id,
    fetchPage: async (params) =>
      (await hubCall((rest) =>
        rest.GET("/admin/survey/responses", { params: { query: pageQuery(params) } }),
      )) as unknown as SurveyResponseView[],
    label: "getSurveyResponses",
  });
}

// --- Member ---
export async function getCurrentSurvey(): Promise<(SurveyAdmin & { answered?: boolean }) | null> {
  // GET /survey/current returns the public survey (no role_ids); shape is
  // otherwise compatible with SurveyAdmin for our purposes. `answered` comes
  // from hubs with `survey.answered`; an older hub leaves it out.
  return (await hubCall((rest) => rest.GET("/survey/current"))) as unknown as (SurveyAdmin & { answered?: boolean }) | null;
}
export async function submitSurvey(surveyId: string, answers: SurveyAnswerInput[]): Promise<void> {
  await hubCall((rest) => rest.POST("/survey/submit", { body: { survey_id: surveyId, answers } }));
}
