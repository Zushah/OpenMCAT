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

test("spaced practice builds more stability than cramming", async ({ page }) => {
    await page.goto("/#/");
    const crammed = await getTopic(page, makeDays(Array(4).fill("good")));
    const spaced = await getTopic(page, makeDays(Array(4).fill("good"), { gapDays: 7 }));
    expect(spaced.stability).toBeGreaterThan(crammed.stability * 1.5);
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
