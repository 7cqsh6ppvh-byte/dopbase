import { about, expect, step, test, useServer } from "../harness/index.ts";

const app = useServer();

test(
  "health answers ok",
  {
    tag: "@smoke",
    annotation: about(
      "The health endpoint answers 200 with success true on a fresh server.",
    ),
  },
  async () => {
    const api = await app.anonymousApi();
    await step("GET /api/v1/health", async () => {
      const health = await api.get("/health");
      expect(health.status).toBe(200);
      expect(health.body).toMatchObject({ success: true });
    });
  },
);
