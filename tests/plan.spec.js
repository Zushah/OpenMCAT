import { expect, test } from "./fixtures.js";
import { seedData } from "./helpers.js";
import { GENERATOR_OPTIONS_KEY } from "../src/storage/generator.js";

test.use({ timezoneId: "America/New_York" });

const NOW = new Date("2026-11-30T12:00:00-05:00");
const DAY_MS = 24 * 60 * 60 * 1000;

const makeAttempts = ({ id, daysAgo, count, correct, topicId, sectionId = "bb", sessionId = `session_${id}` }) => Array.from({ length: count }, (_, index) => ({
    id: `attempt_${id}_${index}`,
    sessionId,
    questionId: `q${index + 1}`,
    sectionId,
    topicIds: [topicId],
    skillIds: ["sirs_1"],
    difficulty: "medium",
    selectedChoiceId: "A",
    isCorrect: index < correct,
    elapsedMs: 60000,
    answeredAt: new Date(NOW.getTime() - (daysAgo * DAY_MS) + (index * 60000)).toISOString()
}));

const openGenerator = async (page, data) => {
    await page.clock.setFixedTime(NOW);
    await page.goto("/#/");
    if (data) await seedData(page, data);
    await page.goto("/#/generate");
    await page.reload();
    const card = page.getByRole("region", { name: "Today's plan" });
    await expect(card).toBeVisible();
    return card;
};

test("a new user gets an all-new plan and Use fills the generator", async ({ page }) => {
    const card = await openGenerator(page);
    await expect(card.getByText("25 questions · about 40 min")).toBeVisible();
    await expect(card.locator(".daily-plan-block")).toHaveCount(3);
    await expect(card.locator(".daily-plan-tag")).toHaveText(["New", "New", "New"]);

    await card.getByRole("button", { name: /^Use New block: C\/P,/ }).click();
    await expect(page.getByText("Generator prefilled from today's plan.")).toBeVisible();
    await expect(page.locator(".section-option[data-section-id='cp']")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("3 of 45 selected")).toBeVisible();
    const summary = page.locator(".generator-summary-list");
    await expect(summary).toContainText("Mixed · 9 questions");
    await expect(summary).toContainText("Medium");
});

test("practice history produces weak, refresh, and new blocks", async ({ page }) => {
    const attempts = [
        ...makeAttempts({ id: "old1", daysAgo: 40, count: 10, correct: 10, topicId: "bb_protein_structure" }),
        ...makeAttempts({ id: "old2", daysAgo: 39, count: 10, correct: 10, topicId: "bb_protein_structure" }),
        ...[3, 2, 1].flatMap((daysAgo) => makeAttempts({ id: `weak${daysAgo}`, daysAgo, count: 25, correct: 7, topicId: "bb_amino_acids" }))
    ];
    const card = await openGenerator(page, { attempts });
    await expect(card.getByText(/^25 questions · about 25 min$/)).toBeVisible();
    const blocks = card.locator(".daily-plan-block");
    await expect(blocks.locator(".daily-plan-tag")).toHaveText(["Weak", "Refresh", "New"]);
    await expect(blocks.nth(0)).toContainText("B/B · 10 questions");
    await expect(blocks.nth(0)).toContainText("Amino Acids");
    await expect(blocks.nth(1)).toContainText("Protein Structure");
    await expect(blocks.nth(2)).toContainText("C/P · 5 questions");
    await expect(blocks.locator(".daily-plan-reason")).toHaveText(["Recent accuracy 0%", "Last practiced 39 days ago", "Not practiced yet"]);
});

test("a due topic with few attempts lands in Refresh", async ({ page }) => {
    const attempts = makeAttempts({ id: "few", daysAgo: 20, count: 2, correct: 0, topicId: "bb_amino_acids" });
    const card = await openGenerator(page, { attempts });
    const refresh = card.locator(".daily-plan-block").filter({ has: page.locator(".daily-plan-tag", { hasText: "Refresh" }) });
    await expect(refresh).toHaveCount(1);
    await expect(refresh).toContainText("Amino Acids");
});

test("a recovered topic leaves Weak", async ({ page }) => {
    const attempts = [
        ...makeAttempts({ id: "old", daysAgo: 60, count: 30, correct: 0, topicId: "bb_amino_acids" }),
        ...makeAttempts({ id: "recent", daysAgo: 2, count: 10, correct: 10, topicId: "bb_amino_acids" }),
        ...makeAttempts({ id: "weak", daysAgo: 2, count: 10, correct: 2, topicId: "bb_protein_structure" })
    ];
    const card = await openGenerator(page, { attempts });
    const weak = card.locator(".daily-plan-block").filter({ has: page.locator(".daily-plan-tag", { hasText: "Weak" }) });
    await expect(weak).toHaveCount(1);
    await expect(weak).toContainText("Protein Structure");
    await expect(weak).not.toContainText("Amino Acids");
});

test("question bank sessions don't set plan habits", async ({ page }) => {
    await page.goto("/#/");
    const habits = await page.evaluate(async (nowMs) => {
        const { buildDailyPlan } = await import("/src/analytics/plan.js");
        const { QUESTION_BANK_PROVIDER_ID } = await import("/src/data/bank/catalog.js");
        const makeSessions = (id, count, config, providerMeta = {}) => Array.from({ length: count }, (_, index) => ({ id: `${id}_${index}`, createdAt: new Date(nowMs - ((index + 1) * 86400000)).toISOString(), config: { sectionId: "bb", topicIds: [], ...config }, providerMeta }));
        const sessions = [
            ...makeSessions("generated", 3, { timingMode: "timed", secondsPerQuestion: 80, reviewMode: "later" }),
            ...makeSessions("bank", 5, { timingMode: "untimed", secondsPerQuestion: null, reviewMode: "immediate" }, { source: QUESTION_BANK_PROVIDER_ID })
        ];
        return buildDailyPlan({ sessions, now: nowMs }).blocks.map(({ config }) => [config.timingMode, config.secondsPerQuestion, config.reviewMode]);
    }, NOW.getTime());
    expect(habits).toEqual(Array(3).fill(["timed", 80, "later"]));
});

test("answering a matching session today marks that block's progress", async ({ page }) => {
    const config = { sectionId: "cp", topicIds: ["cp_translational_motion", "cp_force", "cp_equilibrium_vector_analysis_of_forces"], skillIds: ["sirs_1", "sirs_2", "sirs_3", "sirs_4"], difficulty: "medium", questionFormat: "mixed", questionCount: 9, timingMode: "untimed", secondsPerQuestion: null, reviewMode: "immediate", customInstructions: "" };
    const session = { id: "session_today", createdAt: new Date(NOW.getTime() - 3600000).toISOString(), completedAt: new Date(NOW.getTime() - 600000).toISOString(), config, generatedSession: { session: { title: "Today", sectionId: "cp" }, questions: [] } };
    const attempts = makeAttempts({ id: "today", daysAgo: 0.05, count: 9, correct: 7, topicId: "cp_force", sectionId: "cp", sessionId: session.id });
    const card = await openGenerator(page, { sessions: [session], attempts });
    const block = card.locator(".daily-plan-block").filter({ hasText: "C/P" });
    await expect(block.getByLabel("9 of 9 answered today, done")).toBeVisible();
    await expect(block).toHaveClass(/is-done/);
    await expect(block.getByRole("button", { name: /^Use/ })).toBeDisabled();
    await expect(card.locator(".daily-plan-block").filter({ hasText: "B/B" }).getByLabel("0 of 8 answered today")).toBeVisible();
});

test("question bank practice on a block's topics counts toward it", async ({ page }) => {
    const config = { sectionId: "bb", topicIds: ["bb_amino_acids", "bb_translation", "bb_dna_replication"], questionCount: 5, timingMode: "untimed", secondsPerQuestion: null, reviewMode: "immediate" };
    const session = { id: "session_bank", createdAt: new Date(NOW.getTime() - 3600000).toISOString(), completedAt: null, config, providerMeta: { source: "question_bank" }, generatedSession: { session: { title: "Bank", sectionId: "bb" }, questions: [] } };
    const attempts = makeAttempts({ id: "bank", daysAgo: 0.05, count: 3, correct: 2, topicId: "bb_amino_acids", sessionId: session.id });
    const card = await openGenerator(page, { sessions: [session], attempts });
    const block = card.locator(".daily-plan-block").filter({ hasText: "B/B" });
    await expect(block.getByLabel("3 of 8 answered today")).toBeVisible();
    await expect(block.getByRole("button", { name: /^Use/ })).toBeEnabled();
});

test("a finished plan says it's done", async ({ page }) => {
    const attempts = [["cp", "cp_force", 9], ["bb", "bb_amino_acids", 10], ["ps", "ps_sensory_processing", 8]].flatMap(([sectionId, topicId, count]) => makeAttempts({ id: sectionId, daysAgo: 0.05, count, correct: 5, topicId, sectionId }));
    const card = await openGenerator(page, { attempts });
    await expect(card.locator(".daily-plan-block.is-done")).toHaveCount(3);
    await expect(card.locator(".daily-plan-subtitle")).toHaveText("Done for today · 27 questions answered");
});

test("Use keeps custom instructions and other sections' topics", async ({ page }) => {
    const instructions = "Focus on graphs.\nUse clinical vignettes.";
    await openGenerator(page);
    await page.locator(".section-option[data-section-id='ps']").click();
    await page.getByRole("group", { name: "Topics" }).getByRole("button", { name: /^Vision\./ }).click();
    await page.getByLabel("Custom instructions").fill(instructions);
    await page.getByLabel("Custom instructions").blur();
    const readStored = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), GENERATOR_OPTIONS_KEY);
    const before = await readStored();
    expect(before.topicIdsBySection.ps).toContain("ps_vision");

    await page.getByRole("button", { name: /^Use New block: C\/P,/ }).click();
    await expect(page.getByText("Generator prefilled from today's plan.")).toBeVisible();
    const after = await readStored();
    expect(after.config.customInstructions).toBe(instructions);
    expect(after.config.sectionId).toBe("cp");
    expect(after.topicIdsBySection).toEqual({ ...before.topicIdsBySection, cp: ["cp_translational_motion", "cp_force", "cp_equilibrium_vector_analysis_of_forces"] });
});

test("the plan rolls over at midnight", async ({ page }) => {
    const attempts = makeAttempts({ id: "today", daysAgo: 0.05, count: 9, correct: 7, topicId: "cp_force", sectionId: "cp" });
    await page.clock.install({ time: new Date("2026-11-30T23:59:00-05:00") });
    await page.goto("/#/");
    await seedData(page, { attempts });
    await page.goto("/#/generate");
    await page.reload();
    await expect(page.locator(".daily-plan-block.is-done")).toHaveCount(1);
    await page.clock.fastForward("02:00");
    await expect(page.locator(".daily-plan-block.is-done")).toHaveCount(0);
    await expect(page.locator(".daily-plan-block")).not.toHaveCount(0);
});
