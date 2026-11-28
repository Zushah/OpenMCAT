import { expect, test } from "./fixtures.js";
import { startBankSession } from "./helpers.js";
import { ELEMENTS } from "../src/data/elements.js";

test("a C/P session opens a periodic table with every element", async ({ page }) => {
    await startBankSession(page, "C/P", 5);
    await page.getByRole("button", { name: "Periodic table" }).click();
    const dialog = page.getByRole("dialog", { name: "Periodic table" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("listitem")).toHaveCount(118);
    await expect(dialog.getByRole("listitem", { name: "Carbon, atomic number 6, atomic mass 12.0" })).toBeVisible();

    await page.keyboard.press("p");
    await expect(dialog).toBeHidden();
    await page.keyboard.press("p");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
});

test("a B/B session has no periodic table", async ({ page }) => {
    await startBankSession(page, "B/B", 5);
    await expect(page.getByRole("button", { name: "Periodic table" })).toHaveCount(0);
    await page.keyboard.press("p");
    await expect(page.getByRole("dialog", { name: "Periodic table" })).toHaveCount(0);
});

test("the element data is complete and placed in the table", () => {
    expect(ELEMENTS.map((element) => element.number)).toEqual(Array.from({ length: 118 }, (_, index) => index + 1));
    expect(new Set(ELEMENTS.map((element) => element.symbol)).size).toBe(118);
    for (const element of ELEMENTS) {
        const fBlock = (element.number >= 57 && element.number <= 71) || (element.number >= 89 && element.number <= 103);
        if (fBlock) expect(element.group, element.symbol).toBeNull();
        else expect(element.group, element.symbol).toBeGreaterThanOrEqual(1);
        if (!fBlock) expect(element.group, element.symbol).toBeLessThanOrEqual(18);
        expect(element.period, element.symbol).toBeGreaterThanOrEqual(1);
        expect(element.period, element.symbol).toBeLessThanOrEqual(7);
    }
});
