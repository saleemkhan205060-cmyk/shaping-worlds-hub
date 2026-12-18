import { afterEach, describe, expect, mock, test } from "bun:test";

const base = "https://x.supabase.co/storage/v1/object/public/media/";
const me = "user-1";
const video = `${me}/1797600000100.mp4`;
const frame = `${me}/thumbs/1797600000200-frame.jpg`;
const thumb = `${me}/thumbs/1797600000300.png`;
const all = [video, frame, thumb].sort();

let removed: string[] = [];
/** Public addresses that something already uses, per "table.column". */
let inUse: Record<string, string[]> = {};
let lookupFails = false;
let saveFails = false;
let checked: string[] = [];

mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    storage: {
      from: () => ({
        getPublicUrl: (p: string) => ({ data: { publicUrl: base + p } }),
        list: async () => ({ data: [], error: null }),
        remove: async (paths: string[]) => {
          removed.push(...paths);
          return { data: [], error: null };
        },
      }),
    },
    from: (table: string) => ({
      select: (column: string) => ({
        in: async (_c: string, urls: string[]) =>
          lookupFails
            ? { data: null, error: { message: "down" } }
            : {
                data: (inUse[`${table}.${column}`] ?? []).filter((u) => urls.includes(u)).map((u) => ({ [column]: u })),
                error: null,
              },
      }),
      insert: () => ({ select: () => ({ single: async () => ({ data: { id: "log" } }) }) }),
    }),
  },
}));

const { runPublishPost, CHECK_UNAVAILABLE_MESSAGE } = await import("../../src/lib/moderation-core.server");

const client = {
  storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: base + p } }) }) },
  from: () => ({
    select: () => ({ eq: () => ({ limit: async () => ({ data: [] }) }) }),
    insert: () => ({
      select: () => ({
        single: async () =>
          saveFails ? { data: null, error: { message: "could not save" } } : { data: { id: "post" }, error: null },
      }),
    }),
  }),
} as any;

const input = {
  mediaPath: video,
  mediaType: "video" as const,
  moderationImageUrl: base + frame,
  title: null,
  caption: null,
  category: null,
  isPrivate: false,
  thumbnailUrl: base + thumb,
  thumbnailTitle: null,
};

const realFetch = globalThis.fetch;
/** The check answers per picture: `verdicts` maps part of its address to the answer. */
const answer = (verdicts: Record<string, string>, fallback = '{"safe":true}') => {
  process.env.LOVABLE_API_KEY = "test";
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    const body = String(init?.body ?? "");
    const hit = Object.keys(verdicts).find((part) => body.includes(part));
    if (body.includes(frame)) checked.push("frame");
    if (body.includes(thumb)) checked.push("thumb");
    const content = hit ? (verdicts[hit] as string) : fallback;
    if (content === "DOWN") throw new Error("network down");
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
  }) as unknown as typeof fetch;
};
const drugs = '{"safe":false,"reason":"drugs"}';

afterEach(() => {
  globalThis.fetch = realFetch;
  removed = [];
  inUse = {};
  lookupFails = false;
  saveFails = false;
  checked = [];
});

describe("files of a video that is not published", () => {
  test("a rejected video takes its still frame and custom thumbnail with it", async () => {
    answer({ [frame]: drugs });
    const result = await runPublishPost(client, me, input);
    expect(result.published).toBe(false);
    expect((result as any).rejected).toBe("media");
    expect(removed.sort()).toEqual(all);
  });

  test("a failed safety check removes them too", async () => {
    answer({}, "DOWN");
    await expect(runPublishPost(client, me, input)).rejects.toThrow(CHECK_UNAVAILABLE_MESSAGE);
    expect(removed.sort()).toEqual(all);
  });

  test("a video that passes but cannot be saved leaves no files behind", async () => {
    answer({});
    saveFails = true;
    await expect(runPublishPost(client, me, input)).rejects.toThrow("could not save");
    expect(removed.sort()).toEqual(all);
  });

  test("a file an existing post uses is kept", async () => {
    answer({ [frame]: drugs });
    inUse = { "posts.thumbnail_url": [base + thumb], "posts.media_url": [base + video] };
    await runPublishPost(client, me, input);
    expect(removed).toEqual([frame]);
  });

  test("a file a profile uses is kept", async () => {
    answer({ [frame]: drugs });
    inUse = { "profiles.cover_url": [base + thumb] };
    await runPublishPost(client, me, input);
    expect(removed.sort()).toEqual([video, frame].sort());
  });

  test("nothing is removed when file use cannot be looked up", async () => {
    answer({ [frame]: drugs });
    lookupFails = true;
    const result = await runPublishPost(client, me, input);
    expect(result.published).toBe(false);
    expect(removed).toEqual([]);
    saveFails = true;
    answer({});
    await expect(runPublishPost(client, me, input)).rejects.toThrow("could not save");
    expect(removed).toEqual([]);
  });

  test("another person's thumbnail is never removed", async () => {
    answer({ [frame]: drugs });
    await runPublishPost(client, me, { ...input, thumbnailUrl: `${base}other/thumbs/1797600000900.png` });
    expect(removed.sort()).toEqual([video, frame].sort());
  });

  test("an approved video keeps its video and custom thumbnail; only the spare still frame goes", async () => {
    answer({});
    const result = await runPublishPost(client, me, input);
    expect(result.published).toBe(true);
    expect(removed).toEqual([frame]);
  });

  test("an approved video whose thumbnail is its still frame keeps every file", async () => {
    answer({});
    const result = await runPublishPost(client, me, { ...input, thumbnailUrl: base + frame });
    expect(result.published).toBe(true);
    expect(removed).toEqual([]);
  });
});

describe("custom thumbnail check at upload", () => {
  test("the custom thumbnail is checked as well as the video", async () => {
    answer({});
    await runPublishPost(client, me, input);
    expect(checked.sort()).toEqual(["frame", "thumb"]);
  });

  test("a rejected thumbnail stops the video from being published", async () => {
    answer({ [thumb]: drugs });
    const result = await runPublishPost(client, me, input);
    expect(result.published).toBe(false);
    expect((result as any).rejected).toBe("thumbnail");
    expect((result as any).reason).toBe("drugs");
    expect(removed.sort()).toEqual(all);
  });

  test("a thumbnail that cannot be checked stops the video from being published", async () => {
    answer({ [thumb]: "DOWN" });
    await expect(runPublishPost(client, me, input)).rejects.toThrow(CHECK_UNAVAILABLE_MESSAGE);
    expect(removed.sort()).toEqual(all);
  });

  test("without a custom thumbnail only the still frame is checked", async () => {
    answer({});
    const result = await runPublishPost(client, me, { ...input, thumbnailUrl: base + frame });
    expect(result.published).toBe(true);
    expect(checked).toEqual(["frame"]);
  });
});
