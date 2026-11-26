import { expect, test } from "./fixtures.js";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { SAMPLE_SESSION } from "../src/data/samples.js";
import { DEFAULT_CONFIG } from "../src/data/defaults.js";
import { GENERATOR_OPTIONS_KEY } from "../src/storage/generator.js";
import { REVIEW_URL, finishSampleSession, goToDashboard, mockClipboardOutsideChromium, readClipboard, submitChoice } from "./helpers.js";

const getTopicButton = (page, name) => page.getByRole("group", { name: "Topics" }).getByRole("button", { name: new RegExp(`^${name}\\.`) });
const readStoredOptions = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), GENERATOR_OPTIONS_KEY);

test("generator options are remembered and restored to defaults", async ({ page }) => {
    await page.goto("/#/generate");
    await page.getByRole("group", { name: "Section" }).locator('button[data-section-id="cp"]').click();
    await getTopicButton(page, "Force").click();
    await page.getByRole("group", { name: "Difficulty" }).getByRole("button", { name: "Hard" }).click();
    await page.getByLabel("Question format").selectOption("passage");
    await page.getByLabel("Question count (1-59)").fill("12");
    await page.getByLabel("Question count (1-59)").blur();
    await page.getByRole("group", { name: "Timing mode" }).getByRole("button", { name: "Timed", exact: true }).click();
    await page.getByLabel("Seconds per question").fill("110");
    await page.getByLabel("Seconds per question").blur();
    await page.getByRole("group", { name: "Review mode" }).getByRole("button", { name: "Review later" }).click();

    const remembered = await readStoredOptions(page);
    expect(remembered.config).toEqual({
        sectionId: "cp",
        topicIds: ["cp_translational_motion", "cp_force"],
        skillIds: DEFAULT_CONFIG.skillIds,
        difficulty: "hard",
        questionFormat: "passage",
        questionCount: 12,
        timingMode: "timed",
        secondsPerQuestion: 110,
        reviewMode: "later",
        customInstructions: ""
    });

    await page.reload();
    await expect(page.getByRole("group", { name: "Section" }).locator('button[aria-pressed="true"]')).toHaveAttribute("data-section-id", "cp");
    await expect(getTopicButton(page, "Force")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("group", { name: "Difficulty" }).getByRole("button", { name: "Hard" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel("Question format")).toHaveValue("passage");
    await expect(page.getByLabel("Question count (1-59)")).toHaveValue("12");
    await expect(page.getByLabel("Seconds per question")).toHaveValue("110");
    await expect(page.getByRole("group", { name: "Review mode" }).getByRole("button", { name: "Review later" })).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("button", { name: "Restore default options" }).click();
    await expect(page.getByText("Generator options restored to defaults.")).toBeVisible();
    await expect(page.getByRole("group", { name: "Section" }).locator('button[aria-pressed="true"]')).toHaveAttribute("data-section-id", DEFAULT_CONFIG.sectionId);
    await expect(page.getByLabel("Question count (1-59)")).toHaveValue(String(DEFAULT_CONFIG.questionCount));
    const restored = await readStoredOptions(page);
    expect(restored.config).toEqual(DEFAULT_CONFIG);
});

test("a generated session goes from prompt to practice, review, dashboard, and a backup", async ({ browserName, page }) => {
    await mockClipboardOutsideChromium(page, browserName);

    await page.goto("/#/generate");
    await page.getByRole("button", { name: "Generate practice session" }).click();
    const pipeline = page.getByRole("dialog", { name: "Generation pipeline" });
    await expect(pipeline).toBeVisible();
    await pipeline.getByRole("button", { name: "Copy prompt" }).click();
    await expect(pipeline.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await readClipboard(page)).toContain("Generate a practice session with the following settings:");

    await pipeline.getByPlaceholder("Paste output").fill(JSON.stringify(SAMPLE_SESSION));
    await pipeline.getByRole("button", { name: "Start session" }).click();
    await expect(page).toHaveURL(/#\/session$/);
    await expect(page.getByRole("heading", { level: 2, name: SAMPLE_SESSION.session.title })).toBeVisible();

    for (const [index, question] of SAMPLE_SESSION.questions.entries()) {
        await expect(page.getByRole("heading", { level: 3, name: `Question ${index + 1}` })).toBeVisible();
        await submitChoice(page, question.correctChoiceId);
        await page.locator(".question-card").getByRole("button", { name: index + 1 === SAMPLE_SESSION.questions.length ? "Review" : "Next", exact: true }).click();
    }
    await page.getByRole("dialog", { name: "Review" }).getByRole("button", { name: "End session" }).click();

    await expect(page).toHaveURL(REVIEW_URL);
    await expect(page.locator(".stat-card").filter({ hasText: "Score" })).toContainText("5/5");
    await expect(page.locator(".stat-card").filter({ hasText: "Accuracy" })).toContainText("100%");

    await goToDashboard(page);
    await expect(page.locator(".stat-card").filter({ hasText: "Questions answered" })).toContainText("5");
    await expect(page.locator(".stat-card").filter({ hasText: "Overall accuracy" })).toContainText("100%");

    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("button", { name: "Backup data" }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("dialog", { name: "Backup data" }).getByRole("button", { name: "Confirm", exact: true }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^openmcat-data_.*\.json\.gz$/);
    const backup = JSON.parse(gunzipSync(await readFile(await download.path())).toString("utf8"));
    expect(backup.sessions).toHaveLength(1);
    expect(backup.attempts).toHaveLength(5);
    expect(backup.sessions[0].generatedSession.session.title).toBe(SAMPLE_SESSION.session.title);
});

test("custom instructions are remembered and reach the prompt and review only when present", async ({ browserName, page }) => {
    await mockClipboardOutsideChromium(page, browserName);
    const instructions = "Focus on side-chain pKa values.\nUse clinical vignettes.";
    const copyPrompt = async () => {
        await page.getByRole("button", { name: "Generate practice session" }).click();
        const pipeline = page.getByRole("dialog", { name: "Generation pipeline" });
        await pipeline.getByRole("button", { name: "Copy prompt" }).click();
        await expect(pipeline.getByRole("button", { name: "Copied" })).toBeVisible();
        const prompt = await readClipboard(page);
        await pipeline.getByRole("button", { name: "Close generation pipeline" }).click();
        return prompt;
    };

    await page.goto("/#/generate");
    const field = page.getByLabel("Custom instructions");
    await expect(field).toHaveValue("");
    expect(await copyPrompt()).not.toContain("<custom_instructions>");

    await field.fill(instructions);
    await expect(page.getByText(`${instructions.length}/500`)).toBeVisible();
    await field.blur();
    await page.reload();
    await expect(page.getByLabel("Custom instructions")).toHaveValue(instructions);
    expect((await readStoredOptions(page)).config.customInstructions).toBe(instructions);
    expect(await copyPrompt()).toContain(`<custom_instructions>\n${instructions}\n    </custom_instructions>`);

    await finishSampleSession(page);
    await expect(page.locator(".review-custom-instructions")).toContainText("Custom instructions");
    await expect(page.locator(".review-custom-instructions-text")).toHaveText(instructions);
});
