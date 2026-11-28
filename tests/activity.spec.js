import { expect, test } from "./fixtures.js";
import { seedData } from "./helpers.js";

test.use({ timezoneId: "America/New_York" });

const makeAttempts = (days) => days.flatMap(([date, count]) => Array.from({ length: count }, (_, index) => ({
    id: `attempt_${date}_${index}`,
    sessionId: "session_activity",
    questionId: `q${index + 1}`,
    sectionId: "bb",
    topicIds: ["bb_amino_acids"],
    skillIds: ["sirs_1"],
    selectedChoiceId: "A",
    isCorrect: index % 2 === 0,
    answeredAt: `${date}T15:00:00.000Z`
})));

const openDashboardWith = async (page, attempts) => {
    await page.clock.setFixedTime(new Date("2026-11-28T12:00:00-05:00"));
    await page.goto("/#/");
    await seedData(page, { attempts });
    await page.evaluate(async () => { const backup = await import("/src/storage/backup.js"); backup.scheduleBackupReminder("monthly"); });
    await page.goto("/#/dashboard");
    await page.reload();
    const panel = page.getByRole("region", { name: "Activity" });
    await expect(panel.getByRole("group", { name: /^Answered questions per day in \d{4}$/ })).toBeVisible();
    return panel;
};

test("the activity calendar shows answered questions per day", async ({ page }) => {
    const panel = await openDashboardWith(page, makeAttempts([["2026-11-25", 12], ["2026-03-02", 1]]));
    await expect(panel.getByRole("group", { name: "Activity year" })).toHaveCount(0);
    await expect(panel.getByRole("img", { name: "12 questions on Wednesday, November 25, 2026" })).toBeVisible();
    await expect(panel.getByRole("img", { name: "1 question on Monday, March 2, 2026" })).toBeAttached();
    await expect(panel.getByRole("img", { name: "No questions on Thursday, November 26, 2026" })).toBeAttached();
    await expect(panel.locator(".activity-day.is-future")).toHaveCount(33);
});

test("year buttons switch the activity calendar between years", async ({ page }) => {
    const panel = await openDashboardWith(page, makeAttempts([["2026-11-25", 3], ["2025-06-10", 4]]));
    const years = panel.getByRole("group", { name: "Activity year" });
    await expect(years.getByRole("button")).toHaveText(["2026", "2025"]);
    await expect(years.getByRole("button", { name: "2026" })).toHaveAttribute("aria-pressed", "true");
    await expect(panel.getByRole("img", { name: "3 questions on Wednesday, November 25, 2026" })).toBeVisible();

    await years.getByRole("button", { name: "2025" }).click();
    await expect(years.getByRole("button", { name: "2025" })).toHaveAttribute("aria-pressed", "true");
    await expect(panel.getByRole("img", { name: "4 questions on Tuesday, June 10, 2025" })).toBeAttached();
    await expect(panel.getByRole("img", { name: /2026$/ })).toHaveCount(0);
    await expect(panel.locator(".activity-day.is-future")).toHaveCount(0);
});
