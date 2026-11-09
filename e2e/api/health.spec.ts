import { expect, test } from "../fixtures.ts";

test("health answers ok", async ({ request }) => {
  const response = await request.get("/api/v1/health");
  expect(response.ok()).toBe(true);
  expect(await response.json()).toMatchObject({ success: true });
});
