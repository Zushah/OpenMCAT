import { expect, test } from "./fixtures.js";
import { seedData } from "./helpers.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const START_MS = Date.UTC(2026, 0, 5, 15);

const makeDays = (pattern, { startMs = START_MS, gapDays = 1 } = {}) => pattern.flatMap((outcome, day) => Array.from({ length: 10 }, (_, index) => ({
    id: `attempt_${startMs}_${day}_${index}`,
    sessionId: `session_${day}`,
    questionId: `q${index + 1}`,
    sectionId: "bb",
    topicIds: ["bb_amino_acids"],
    skillIds: ["sirs_1"],
    difficulty: "medium",
    selectedChoiceId: "A",
    isCorrect: outcome === "good",
    answeredAt: new Date(startMs + (day * gapDays * DAY_MS) + (index * 60000)).toISOString()
})));

const getTopic = (page, attempts) => page.evaluate(async (attempts) => {
    const { buildTopicRetention } = await import("/src/analytics/retention.js");
    return buildTopicRetention(attempts, { includeEvents: true }).bb_amino_acids;
}, attempts);

const ratios = (events) => events.slice(1).map((event, index) => event.stability / events[index].stability);

test("topic mastery decays without practice and recovers with practice", async ({ page }) => {
    const practice = makeDays(Array(6).fill("good"));
    const lastPracticeMs = START_MS + (5 * DAY_MS);
    await page.clock.setFixedTime(new Date(lastPracticeMs + DAY_MS));
    await page.goto("/#/");
    const fresh = await getTopic(page, practice);

    await page.clock.setFixedTime(new Date(lastPracticeMs + (60 * DAY_MS)));
    await page.reload();
    const faded = await getTopic(page, practice);
    expect(faded.retrievability).toBeLessThan(fresh.retrievability);
    expect(faded.mastery).toBeLessThan(fresh.mastery - 10);
    expect(faded.isDue).toBe(true);

    const refreshed = await getTopic(page, [...practice, ...makeDays(["good"], { startMs: lastPracticeMs + (60 * DAY_MS) - 3600000 })]);
    expect(refreshed.mastery).toBeGreaterThan(faded.mastery + 10);
    expect(refreshed.isDue).toBe(false);
});

test("consistency drives stability up or down, faster along a streak", async ({ page }) => {
    await page.goto("/#/");
    const good = await getTopic(page, makeDays(Array(6).fill("good")));
    const goodRatios = ratios(good.events);
    expect(goodRatios.every((ratio) => ratio > 1)).toBe(true);
    goodRatios.slice(1).forEach((ratio, index) => expect(ratio).toBeGreaterThan(goodRatios[index]));

    const bad = await getTopic(page, makeDays([...Array(8).fill("good"), ...Array(4).fill("bad")]));
    const badRatios = ratios(bad.events.slice(7));
    expect(badRatios.every((ratio) => ratio < 1)).toBe(true);
    badRatios.slice(1).forEach((ratio, index) => expect(ratio).toBeLessThan(badRatios[index]));

    const alternating = await getTopic(page, makeDays(Array.from({ length: 20 }, (_, day) => day % 2 ? "bad" : "good")));
    const first = alternating.events[0].stability;
    const last = alternating.events.at(-1).stability;
    expect(last).toBeLessThan(first);
    expect(last).toBeGreaterThan(first * 0.7);
});

test("the dashboard graphs topic retention with pagination", async ({ page }) => {
    const topics = ["bb_amino_acids", "bb_protein_structure", "bb_translation", "bb_transcription", "bb_genetic_code", "bb_dna_replication", "bb_repair_of_dna"];
    const attempts = topics.flatMap((topicId, topicIndex) => makeDays(["good", "good"], { startMs: START_MS + (topicIndex * DAY_MS) }).map((attempt) => ({ ...attempt, id: `${attempt.id}_${topicId}`, topicIds: [topicId] })));
    await page.clock.setFixedTime(new Date(START_MS + (20 * DAY_MS)));
    await page.goto("/#/");
    await page.evaluate(async (attempts) => { const db = await import("/src/storage/db.js"); await db.replaceData({ sessions: [], attempts }); const backup = await import("/src/storage/backup.js"); backup.scheduleBackupReminder("monthly"); }, attempts);
    await page.goto("/#/dashboard");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Mistake types trend" })).toHaveCount(0);
    const panel = page.locator(".chart-card").filter({ has: page.getByRole("heading", { name: "Topic retention" }) });
    await expect(panel).toBeVisible();
    await expect(panel.getByText("1-5 of 7")).toBeVisible();
    await expect(panel.locator("tbody tr")).toHaveCount(5);
    await expect(panel.locator("tbody tr").first()).toContainText("Amino Acids");
    await expect(panel.locator("thead th")).toHaveText(["Topic", "Practice days", "Last practiced", "Next review", "Retention now"]);
    await expect(panel.locator("tbody tr").first().locator("td").nth(3)).toHaveText("Due now");
    await panel.getByRole("button", { name: "Next page" }).click();
    await expect(panel.getByText("6-7 of 7")).toBeVisible();
    await expect(panel.locator("tbody tr")).toHaveCount(2);
    await expect(panel.locator("tbody tr").last()).toContainText("Repair of DNA");
});

test("the dashboard counts topics due for review", async ({ page }) => {
    const nowMs = START_MS + (20 * DAY_MS);
    const practice = [["bb_amino_acids", 20], ["bb_protein_structure", 15], ["bb_translation", 1]];
    const attempts = practice.flatMap(([topicId, daysAgo]) => makeDays(["good"], { startMs: nowMs - (daysAgo * DAY_MS) }).map((attempt) => ({ ...attempt, topicIds: [topicId] })));
    await page.clock.setFixedTime(new Date(nowMs));
    await page.goto("/#/");
    await seedData(page, { attempts });
    await page.goto("/#/dashboard");
    await page.reload();
    const summary = page.getByRole("region", { name: "Summary metrics" });
    const card = summary.locator(".stat-card").filter({ hasText: "Due for review" });
    await expect(card.locator(".stat-value")).toHaveText("2");
    await expect(card.locator(".stat-hint")).toHaveText("of 3 practiced topics");
    await expect(summary.getByText("Calibration", { exact: true })).toHaveCount(0);
});
