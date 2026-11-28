import { expect, test } from "./fixtures.js";
import { finishSampleSession, startBankSession } from "./helpers.js";

const descriptions = (dialog) => dialog.locator("dd").allTextContents();

test("? opens the practice keyboard shortcuts and Esc closes them", async ({ page }) => {
    await startBankSession(page, "B/B", 5);
    await page.keyboard.press("?");
    const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(dialog).toBeVisible();
    expect(await descriptions(dialog)).toEqual([
        "Select an answer",
        "Set confidence",
        "Submit the answer",
        "Previous or next question",
        "Open navigation",
        "Flag the question",
        "Highlight the selected text",
        "Strike through the selected text",
        "Show or hide keyboard shortcuts",
        "Close a dialog"
    ]);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
});

test("the review page's button opens the review keyboard shortcuts", async ({ page }) => {
    await finishSampleSession(page);
    await page.getByRole("button", { name: "? for keyboard shortcuts" }).click();
    const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(dialog).toBeVisible();
    expect(await descriptions(dialog)).toEqual(["Previous or next question", "Show or hide keyboard shortcuts", "Close a dialog"]);
    await dialog.getByRole("button", { name: "Close keyboard shortcuts" }).click();
    await expect(dialog).toBeHidden();
});
