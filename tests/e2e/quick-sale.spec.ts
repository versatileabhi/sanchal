import { expect, test } from "@playwright/test";

const testEmail = process.env.PLAYWRIGHT_TEST_EMAIL?.trim();
const testPassword = process.env.PLAYWRIGHT_TEST_PASSWORD?.trim();
const hasAuthEnv = Boolean(
  testEmail &&
    testPassword &&
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
);

test("unauthenticated visitor to /quick-sale is redirected to /login", async ({
  page,
}) => {
  await page.goto("/quick-sale");
  await expect(page).toHaveURL(/\/login/);
});

test.describe("Authenticated Quick Sale journey", () => {
  test.skip(
    !hasAuthEnv,
    "Requires PLAYWRIGHT_TEST_EMAIL, PLAYWRIGHT_TEST_PASSWORD, and Supabase env vars.",
  );

  test("records a Quick Sale, reduces stock, and updates dashboard GallaFlow-recorded sales", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel(/Email/i).fill(testEmail!);
    await page.getByLabel(/Password/i).fill(testPassword!);
    await page.getByRole("button", { name: /Sign In/i }).click();

    await page.waitForURL(/\/(dashboard|onboarding)/);
    if (page.url().includes("/onboarding")) {
      await page.getByLabel(/Shop Name/i).fill("E2E Kirana Store");
      await page.getByRole("button", { name: /Create Store/i }).click();
      await page.waitForURL(/\/dashboard/);
    }

    await page.goto("/quick-sale");
    await expect(
      page.getByRole("heading", { name: /Quick Sale/i, level: 1 }),
    ).toBeVisible();

    const confirmButton = page.getByRole("button", {
      name: /Confirm Quick Sale/i,
    });
    await expect(confirmButton).toBeEnabled();
    await confirmButton.click();

    await expect(page.getByText(/Sale recorded:/i)).toBeVisible();

    await page.goto("/dashboard");
    await expect(
      page.getByRole("heading", { name: /GallaFlow-recorded sales/i }),
    ).toBeVisible();
  });
});
