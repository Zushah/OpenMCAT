import { expect, test } from "./fixtures.js";
import { SAMPLE_SESSION } from "../src/data/samples.js";
import { endSession, readAttempts, readSessions, startBankSession, startSampleSession, submitChoice } from "./helpers.js";

const selectTarget = (page, targetKey) => page.locator(`[data-highlight-target-key="${targetKey}"]`).evaluate((target) => {
    const range = document.createRange();
    range.selectNodeContents(target);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
});

const createStimulusSession = () => {
    const session = structuredClone(SAMPLE_SESSION);
    session.schemaVersion = "1.2";
    session.questions[0].tables = [{ id: "qt1", caption: "Question measurements", columns: ["Condition", "Value"], rows: [["Control", "8"], ["Treatment", "4"]] }];
    session.questions[0].charts = [{ id: "qc1", caption: "Question response", config: { type: "bar", data: { labels: ["Control", "Treatment"], datasets: [{ label: "Response", data: [8, 4] }] } } }];
    session.questions[0].figureDescriptions = [{ id: "qf1", caption: "Question pathway", description: "A receptor activates a kinase." }];
    return session;
};

test("answering, flagging, and navigating a session", async ({ page }) => {
    await startSampleSession(page);
    await expect(page.getByText("Question 1 of 5 | 0 submitted | 5 incomplete | 0 flagged")).toBeVisible();
    await page.getByRole("button", { name: "Flag" }).click();
    await expect(page.getByRole("button", { name: "Unflag" })).toBeVisible();
    await page.getByRole("group", { name: "Confidence (optional)" }).getByRole("button", { name: "4" }).click();
    await submitChoice(page, SAMPLE_SESSION.questions[0].correctChoiceId);
    await expect(page.getByText("Correct.", { exact: true })).toBeVisible();
    await expect(page.getByText("Question 1 of 5 | 1 submitted | 4 incomplete | 1 flagged")).toBeVisible();

    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByRole("heading", { level: 3, name: "Question 2" })).toBeVisible();
    await page.getByRole("button", { name: "Navigation", exact: true }).click();
    await page.getByRole("dialog", { name: "Navigation" }).getByRole("button", { name: /Question 4/ }).click();
    await expect(page.getByRole("heading", { level: 3, name: "Question 4" })).toBeVisible();
    await page.getByRole("button", { name: "Previous", exact: true }).click();
    await expect(page.getByRole("heading", { level: 3, name: "Question 3" })).toBeVisible();

    const [attempt] = await readAttempts(page);
    expect(attempt).toMatchObject({ isCorrect: true, confidence: 4 });
});

test("highlight and strikethrough mark text and show in review", async ({ page }) => {
    await startSampleSession(page);
    await selectTarget(page, "question:q1:stem");
    await page.keyboard.press("h");
    await expect(page.locator('[data-highlight-target-key="question:q1:stem"] mark.highlight-mark')).toHaveText(SAMPLE_SESSION.questions[0].stem);
    await selectTarget(page, "question:q1:choice:A");
    await page.locator(".session-top-actions").getByRole("button", { name: "Strikethrough", exact: true }).click();
    await expect(page.locator('[data-highlight-target-key="question:q1:choice:A"] s.strikethrough-mark')).toHaveText("Glutamate");
    await expect(page.locator('.choice-card[data-choice-id="A"]')).toHaveAttribute("aria-pressed", "false");

    await endSession(page);
    const firstReview = page.locator(".review-question").first();
    await expect(firstReview.locator('[data-highlight-target-key="question:q1:stem"] mark.highlight-mark')).toHaveText(SAMPLE_SESSION.questions[0].stem);
    await expect(firstReview.locator('[data-highlight-target-key="question:q1:choice:A"] s.strikethrough-mark')).toHaveText("Glutamate");
});

test("tables, charts, and figure descriptions render in practice and review", async ({ page }) => {
    await startSampleSession(page, createStimulusSession());
    const card = page.locator(".question-card");
    await expect(card.locator(".table-wrap table")).toContainText("Treatment");
    await expect(card.locator(".stimulus-chart figcaption")).toHaveText("Question response");
    await expect(card.locator(".stimulus-chart canvas")).toHaveAttribute("aria-label", "Question response");
    await expect(card.locator(".stimulus-figure-description")).toContainText("A receptor activates a kinase.");

    await page.getByRole("button", { name: "Navigation", exact: true }).click();
    await page.getByRole("dialog", { name: "Navigation" }).getByRole("button", { name: /Question 3/ }).click();
    await expect(page.locator(".passage-card .table-wrap table")).toBeVisible();

    await endSession(page);
    const firstReview = page.locator(".review-question").first();
    await expect(firstReview.locator(".table-wrap table")).toContainText("Treatment");
    await expect(firstReview.locator(".stimulus-chart figcaption")).toHaveText("Question response");
    await expect(firstReview.locator(".stimulus-figure-description")).toContainText("A receptor activates a kinase.");
});

test("an interrupted session resumes without duplicating attempts", async ({ page }) => {
    await startBankSession(page, "B/B", 5);
    await page.locator(".choice-card").first().click();
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page.getByText("Question 1 of 5 | 1 submitted | 4 incomplete | 0 flagged")).toBeVisible();
    await page.getByRole("button", { name: "Next" }).click();
    await expect.poll(async () => (await readSessions(page))[0]?.progress?.currentQuestionIndex).toBe(1);

    await page.reload();
    const card = page.locator(".resume-card");
    await expect(card).toContainText("1 of 5 submitted");
    await card.getByRole("button", { name: "Resume" }).click();
    await expect(page.getByText("Question 2 of 5 | 1 submitted | 4 incomplete | 0 flagged")).toBeVisible();
    await page.locator(".choice-card").first().click();
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page.getByText("Question 2 of 5 | 2 submitted | 3 incomplete | 0 flagged")).toBeVisible();
    expect(await readAttempts(page)).toHaveLength(2);
});
