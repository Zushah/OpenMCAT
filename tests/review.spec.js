import { expect, test } from "./fixtures.js";
import { SAMPLE_SESSION } from "../src/data/samples.js";
import { REVIEW_URL, finishSampleSession, goToDashboard, readAttempts } from "./helpers.js";

const expectSampleReview = async (page) => {
    await expect(page.getByRole("heading", { level: 2, name: "Session review" })).toBeVisible();
    await expect(page.locator(".review-session-title")).toHaveText(SAMPLE_SESSION.session.title);
    await expect(page.locator(".stat-card").filter({ hasText: "Score" })).toContainText("1/2");
};

const reopenReviewFromDashboard = async (page) => {
    await goToDashboard(page);
    await page.locator(".recent-sessions-table").getByRole("button", { name: "Review" }).click();
    await expect(page).toHaveURL(REVIEW_URL);
    await expectSampleReview(page);
};

test("a finished session reopens from the dashboard and survives a reload", async ({ page }) => {
    await finishSampleSession(page);
    await reopenReviewFromDashboard(page);
    await page.reload();
    await expect(page).toHaveURL(REVIEW_URL);
    await expectSampleReview(page);
});

test("mistake types can be tagged and persist", async ({ page }) => {
    await finishSampleSession(page);
    const chip = page.locator(".review-question-row.is-incorrect .mistake-type-chip").first();
    await expect(chip).toHaveAttribute("aria-pressed", "false");
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await readAttempts(page)).filter((attempt) => attempt.mistakeTypeIds?.length === 1).length).toBe(1);

    await page.reload();
    await expect(page.locator(".review-question-row.is-incorrect .mistake-type-chip").first()).toHaveAttribute("aria-pressed", "true");
});

test("drill missed topics prefills the generator", async ({ page }) => {
    await finishSampleSession(page);
    await page.getByRole("button", { name: "Drill missed topics" }).click();
    await expect(page).toHaveURL(/#\/generate$/);
    await expect(page.getByText("Generator prefilled from this session's missed questions.")).toBeVisible();
    await expect(page.getByRole("group", { name: "Section" }).locator('button[aria-pressed="true"]')).toHaveAttribute("data-section-id", "bb");
    const selectedTopics = page.getByRole("group", { name: "Topics" }).locator('button[aria-pressed="true"]');
    await expect(selectedTopics).toHaveCount(1);
    await expect(selectedTopics).toContainText("Control of Enzyme Activity");
    const selectedSkills = page.getByRole("group", { name: "Skills" }).locator('button[aria-pressed="true"]');
    await expect(selectedSkills).toHaveCount(1);
    await expect(selectedSkills).toContainText("Scientific Reasoning and Problem Solving");
});
