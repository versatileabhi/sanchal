import { expect, test } from "@playwright/test";

const testEmail = process.env.PLAYWRIGHT_TEST_EMAIL?.trim();
const testPassword = process.env.PLAYWRIGHT_TEST_PASSWORD?.trim();
const hasAuthEnv = Boolean(
  testEmail &&
    testPassword &&
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
);

test("unauthenticated visitor to /insights is redirected to /login", async ({
  page,
}) => {
  await page.goto("/insights");
  await expect(page).toHaveURL(/\/login/);
});

test.describe("Authenticated Insights & Galla Saathi journey", () => {
  test.skip(
    !hasAuthEnv,
    "Requires PLAYWRIGHT_TEST_EMAIL, PLAYWRIGHT_TEST_PASSWORD, and Supabase env vars.",
  );

  test("renders two-component Store Health Score and answers a read-only Saathi query", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel(/Email/i).fill(testEmail!);
    await page.getByLabel(/Password/i).fill(testPassword!);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await page.waitForURL(/\/(dashboard|onboarding)/);

    await page.goto("/insights");
    await expect(page.getByText(/Store Health Score/i)).toBeVisible();

    await page.getByLabel(/Galla Saathi/i).fill("Aaj kitni sale hui?");
    await page.getByRole("main").getByRole("button", { name: /Ask Saathi/i }).click();
    await expect(page.getByText(/get_today_recorded_sales/i)).toBeVisible();
  });
});
