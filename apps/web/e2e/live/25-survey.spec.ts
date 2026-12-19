import { test, expect, type Page } from "@playwright/test";
import { openHubAdminSection } from "../helpers/settings";
import { expectInHub, hubApi, newMemberPage, uniqueName } from "./helpers/live";

// P25 — onboarding survey: admin builds + enables a survey, a new member
// fills and submits it, and the admin sees the response. Disables the survey
// at the end so it doesn't block later tests' members.

async function openSurveyAdmin(page: Page) {
  await page.locator(".hub-header-button").click();
  await page.getByRole("button", { name: "Hub settings" }).click();
  await openHubAdminSection(page, "Survey");
  await expect(page.getByRole("heading", { name: "Questionnaire", exact: true })).toBeVisible();
}

test("build a survey, a member submits it, admin sees the response", async ({ page, browser }) => {
  test.setTimeout(120000);
  await page.goto("/");
  await expectInHub(page);
  await openSurveyAdmin(page);

  const prompt1 = uniqueName("Why join");
  const prompt2 = uniqueName("Favorite mode");

  const box = page.locator(".vs-group").filter({ hasText: "After coming in" });
  const saveDraft = async () => {
    const notice = page.locator(".settings-save-notice");
    await notice.getByRole("button", { name: "Save", exact: true }).click();
    await expect(notice).toContainText("Saved", { timeout: 10000 });
  };

  await box.getByRole("button", { name: "Text", exact: true }).click();
  await box.getByRole("textbox", { name: "Question text" }).fill(prompt1);
  await box.getByRole("button", { name: "Done" }).click();
  await box.getByRole("button", { name: "Choice", exact: true }).click();
  await box.getByRole("textbox", { name: "Question text" }).fill(prompt2);
  await box.getByRole("button", { name: "+ Add choice" }).click();
  await box.getByRole("button", { name: "+ Add choice" }).click();
  const choiceInputs = box.getByRole("textbox", { name: "Choice label" });
  await choiceInputs.nth(0).fill("PvP");
  await choiceInputs.nth(1).fill("PvE");
  await box.getByRole("button", { name: "Done" }).click();
  await box.getByRole("switch", { name: "Give whoever comes in the survey" }).click();
  await saveDraft();

  // A fresh member is shown the survey on load and submits it.
  // No home hub: the survey modal is up the moment it joins, and this spec
  // needs neither DMs nor voice.
  const { context, page: member } = await newMemberPage(browser, uniqueName("Recruit"), undefined, undefined, { homeHub: false });
  try {
    const modal = member.getByRole("dialog", { name: "A few questions before you join" });
    await expect(modal).toBeVisible({ timeout: 20000 });
    await modal.getByRole("textbox", { name: prompt1 }).fill("For the guild");
    await modal.getByRole("radio").first().check();
    await modal.getByRole("button", { name: "Submit" }).click();
    await expect(modal).toBeHidden({ timeout: 10000 });

    // Admin sees the response.
    await expect.poll(async () => (await hubApi<unknown[]>(page, "/admin/survey/responses")).length, { timeout: 10000 })
      .toBeGreaterThan(0);

    // Answered once is answered: a reload does not ask again (#745). The
    // prompt is decided from GET /survey/current, so wait for that answer.
    const current = member.waitForResponse((r) => r.url().endsWith("/survey/current"), { timeout: 20000 });
    await member.reload();
    const body = await (await current).json() as { answered?: boolean } | null;
    expect(body?.answered).toBe(true);
    await expectInHub(member);
    await member.waitForTimeout(1500);
    await expect(modal).toBeHidden();
  } finally {
    await context.close();
    // Cleanup: disable the survey so later tests' members aren't gated.
    const off = box.getByRole("switch", { name: "Give whoever comes in the survey" });
    await off.click();
    await saveDraft();
  }
});
