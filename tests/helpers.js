import { expect } from "./fixtures.js";
import { SAMPLE_SESSION } from "../src/data/samples.js";

export const REVIEW_URL = /#\/review\?session=(?!session_)[\w-]+$/;

export const readSessions = (page) => page.evaluate(async () => { const db = await import("/src/storage/db.js"); return db.getSessions(); });

export const readAttempts = (page) => page.evaluate(async () => { const db = await import("/src/storage/db.js"); return db.getAttempts(); });

export const seedData = (page, { sessions = [], attempts = [] } = {}) => page.evaluate(async (data) => { const db = await import("/src/storage/db.js"); await db.replaceData(data); }, { sessions, attempts });

export const mockClipboardOutsideChromium = async (page, browserName) => {
    if (browserName === "chromium") return;
    await page.addInitScript(() => {
        let clipboardText = "";
        Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: { readText: async () => clipboardText, writeText: async (text) => { clipboardText = String(text); } }
        });
    });
};

export const readClipboard = (page) => page.evaluate(() => navigator.clipboard.readText());

export const wrongChoiceId = (question) => ["A", "B", "C", "D"].find((choiceId) => choiceId !== question.correctChoiceId);

export const submitChoice = async (page, choiceId) => {
    const card = page.locator(".question-card");
    await card.locator(`.choice-card[data-choice-id="${choiceId}"]`).click();
    await card.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(card.getByText(/^(Correct\.|Incorrect\. Correct answer: [A-D]\.)$/)).toBeVisible();
};

export const startSampleSession = async (page, session = SAMPLE_SESSION) => {
    await page.goto("/#/generate");
    await page.getByRole("button", { name: "Generate practice session" }).click();
    const pipeline = page.getByRole("dialog", { name: "Generation pipeline" });
    await pipeline.getByPlaceholder("Paste output").fill(JSON.stringify(session));
    await pipeline.getByRole("button", { name: "Start session" }).click();
    await expect(page).toHaveURL(/#\/session$/);
    await expect(page.getByRole("heading", { level: 2, name: session.session.title })).toBeVisible();
};

export const endSession = async (page) => {
    await page.getByRole("button", { name: "Navigation", exact: true }).click();
    await page.getByRole("dialog", { name: "Navigation" }).getByRole("button", { name: /Question 5/ }).click();
    await page.locator(".session-top-actions").getByRole("button", { name: "Review", exact: true }).click();
    await page.getByRole("dialog", { name: "Review" }).getByRole("button", { name: "End session" }).click();
    await expect(page).toHaveURL(REVIEW_URL);
    await expect(page.getByRole("heading", { level: 2, name: "Session review" })).toBeVisible();
};

export const finishSampleSession = async (page, session = SAMPLE_SESSION) => {
    await startSampleSession(page, session);
    const [first, second] = session.questions;
    await submitChoice(page, first.correctChoiceId);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await submitChoice(page, wrongChoiceId(second));
    await endSession(page);
};

export const goToDashboard = async (page) => {
    await page.getByRole("link", { name: "Dashboard" }).click();
    const laterButton = page.getByRole("button", { name: "Remind me later" });
    if (await laterButton.isVisible()) await laterButton.click();
    await expect(page.locator("body")).toHaveAttribute("data-route", "dashboard");
};

export const bankCard = (page, sectionShortName) => page.locator(".question-bank-card").filter({ has: page.getByRole("heading", { level: 2, name: `${sectionShortName} Core Bank` }) });

export const startBankSession = async (page, sectionShortName = "B/B", size = 5) => {
    await page.goto("/#/bank");
    const card = bankCard(page, sectionShortName);
    await card.getByLabel("Session size").selectOption(String(size));
    await card.getByRole("button", { name: `Start next ${size}` }).click();
    await expect(page.getByText(`Question 1 of ${size} | 0 submitted | ${size} incomplete | 0 flagged`)).toBeVisible();
};
