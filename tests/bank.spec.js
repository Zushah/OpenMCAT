import { expect, test } from "./fixtures.js";
import { readAttempts, startBankSession } from "./helpers.js";

test("all question banks validate", async ({ page }) => {
    await page.goto("/");
    const banks = await page.evaluate(async () => {
        const { clearQuestionBankCache, loadQuestionBank } = await import("/src/data/bank/loader.js");
        const { QUESTION_BANKS } = await import("/src/data/bank/catalog.js");
        const { validatePracticeSession } = await import("/src/schema/validators.js");
        clearQuestionBankCache();
        const results = [];
        for (const catalog of QUESTION_BANKS) {
            const entry = await loadQuestionBank(catalog.sectionId, [], { forceReload: true });
            results.push({ sectionId: catalog.sectionId, status: entry.status, schemaVersion: entry.bank?.schemaVersion, questionCount: entry.bank?.questions?.length, valid: validatePracticeSession(entry.bank).valid });
        }
        return results;
    });
    expect(banks.map((bank) => bank.sectionId)).toEqual(["cp", "bb", "ps"]);
    for (const bank of banks) expect(bank, bank.sectionId).toEqual({ sectionId: bank.sectionId, status: "ready", schemaVersion: "1.2", questionCount: 100, valid: true });
});

test("a bank session starts at the selected size and records answers", async ({ page }) => {
    await page.goto("/#/bank");
    await expect(page.locator(".question-bank-card").filter({ hasText: "B/B Core Bank" }).getByText("0 of 100 answered")).toBeVisible();
    await startBankSession(page, "B/B", 10);
    await expect(page.getByRole("heading", { level: 2, name: "B/B Question Bank Practice" })).toBeVisible();
    await page.locator(".choice-card").first().click();
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page.getByText(/^(Correct\.|Incorrect\. Correct answer: [A-D]\.)$/)).toBeVisible();
    await expect(page.getByText("Question 1 of 10 | 1 submitted | 9 incomplete | 0 flagged")).toBeVisible();

    const [attempt] = await readAttempts(page);
    expect(attempt).toMatchObject({ bankId: "bb_core", bankSectionId: "bb", selectedChoiceId: "A" });
    await page.goto("/#/bank");
    await expect(page.locator(".question-bank-card").filter({ hasText: "B/B Core Bank" }).getByText("1 of 100 answered")).toBeVisible();
});
