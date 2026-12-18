import { afterEach, describe, expect, test } from "bun:test";
import { CHECK_UNAVAILABLE, classifyImage } from "../../src/lib/moderation-core.server";

const realFetch = globalThis.fetch;
const realKey = process.env.LOVABLE_API_KEY;

afterEach(() => {
  globalThis.fetch = realFetch;
  if (realKey === undefined) delete process.env.LOVABLE_API_KEY;
  else process.env.LOVABLE_API_KEY = realKey;
});

describe("public media safety check", () => {
  test("a file is not treated as safe when the check is not configured", async () => {
    delete process.env.LOVABLE_API_KEY;
    const verdict = await classifyImage("https://example.com/a.jpg", "image", []);
    expect(verdict.safe).toBe(false);
    expect(verdict.reason).toBe(CHECK_UNAVAILABLE);
  });

  test("a file is not treated as safe when the check cannot be reached", async () => {
    process.env.LOVABLE_API_KEY = "test";
    globalThis.fetch = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    const verdict = await classifyImage("https://example.com/a.jpg", "image", []);
    expect(verdict.safe).toBe(false);
    expect(verdict.reason).toBe(CHECK_UNAVAILABLE);
  });

  test("a file the check approves is safe", async () => {
    process.env.LOVABLE_API_KEY = "test";
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '{"safe":true}' } }] }), {
        status: 200,
      })) as unknown as typeof fetch;
    const verdict = await classifyImage("https://example.com/a.jpg", "image", []);
    expect(verdict.safe).toBe(true);
  });
});
