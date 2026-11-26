import { expect, test } from "./fixtures.js";
import { SAMPLE_SESSION } from "../src/data/samples.js";
import { finishSampleSession } from "./helpers.js";

const [Q1, Q2] = SAMPLE_SESSION.questions;

const openWalkthrough = async (page) => {
    await page.getByRole("button", { name: "Walkthrough with AI" }).click();
    const dialog = page.getByRole("dialog", { name: "Walkthrough with AI" });
    await expect(dialog).toBeVisible();
    return dialog;
};

test("the walkthrough dialog opens with scope controls", async ({ page }) => {
    await finishSampleSession(page);
    const dialog = await openWalkthrough(page);
    const scope = dialog.getByRole("group", { name: "Questions to include" });
    await expect(scope.getByRole("button", { name: "All (5)" })).toHaveAttribute("aria-pressed", "true");
    await scope.getByRole("button", { name: "Incorrect only (1)" }).click();
    await expect(dialog.locator(".walkthrough-note")).toContainText("1 question plus");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
});

test("the walkthrough copies a prompt with only the included questions and no private fields", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Clipboard permissions are only granted in Chromium.");
    await finishSampleSession(page);
    const dialog = await openWalkthrough(page);
    await dialog.getByRole("button", { name: "Incorrect only (1)" }).click();
    await dialog.getByRole("button", { name: "Copy prompt" }).click();
    await expect(dialog.getByRole("button", { name: "Copied" })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain(SAMPLE_SESSION.session.title);
    expect(copied).toContain(Q2.stem);
    expect(copied).not.toContain(Q1.stem);
    for (const key of ["highlight", "strikethrough", "attemptId", "selfCheck", "bankId"]) expect(copied).not.toContain(`"${key}`);
});
