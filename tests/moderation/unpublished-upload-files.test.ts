import { afterEach, describe, expect, mock, test } from "bun:test";

const base = "https://x.supabase.co/storage/v1/object/public/media/";
const me = "user-1";
const video = `${me}/100.mp4`;
const frame = `${me}/thumbs/200-frame.jpg`;
const thumb = `${me}/thumbs/300.png`;

let removed: string[] = [];
let thumbUsers: { count: number | null; error: unknown } = { count: 0, error: null };

mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          removed.push(...paths);
          return { data: [], error: null };
        },
      }),
    },
    from: (table: string) =>
      table === "posts"
        ? { select: () => ({ eq: async () => thumbUsers }) }
        : { insert: () => ({ select: () => ({ single: async () => ({ data: { id: "log" } }) }) }) },
  },
}));

const { runPublishPost, CHECK_UNAVAILABLE_MESSAGE } = await import("../../src/lib/moderation-core.server");

const client = {
  storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: base + p } }) }) },
  from: () => ({
    select: () => ({ eq: () => ({ limit: async () => ({ data: [] }) }) }),
    insert: () => ({ select: () => ({ single: async () => ({ data: { id: "post" }, error: null }) }) }),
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
const answer = (content: string) => {
  process.env.LOVABLE_API_KEY = "test";
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 })) as unknown as typeof fetch;
};
afterEach(() => {
  globalThis.fetch = realFetch;
  removed = [];
  thumbUsers = { count: 0, error: null };
});

describe("files of a video that is not published", () => {
  test("a rejected video takes its still frame and custom thumbnail with it", async () => {
    answer('{"safe":false,"reason":"drugs"}');
    const result = await runPublishPost(client, me, input);
    expect(result.published).toBe(false);
    expect(removed.sort()).toEqual([video, frame, thumb].sort());
  });

  test("a failed safety check removes them too", async () => {
    process.env.LOVABLE_API_KEY = "test";
    globalThis.fetch = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    await expect(runPublishPost(client, me, input)).rejects.toThrow(CHECK_UNAVAILABLE_MESSAGE);
    expect(removed.sort()).toEqual([video, frame, thumb].sort());
  });

  test("a thumbnail a post already uses is kept", async () => {
    answer('{"safe":false,"reason":"drugs"}');
    thumbUsers = { count: 1, error: null };
    await runPublishPost(client, me, input);
    expect(removed.sort()).toEqual([video, frame].sort());
  });

  test("a thumbnail is kept when its use cannot be looked up", async () => {
    answer('{"safe":false,"reason":"drugs"}');
    thumbUsers = { count: null, error: { message: "down" } };
    await runPublishPost(client, me, input);
    expect(removed.sort()).toEqual([video, frame].sort());
  });

  test("another person's thumbnail is never removed", async () => {
    answer('{"safe":false,"reason":"drugs"}');
    await runPublishPost(client, me, { ...input, thumbnailUrl: `${base}other/thumbs/9.png` });
    expect(removed.sort()).toEqual([video, frame].sort());
  });

  test("an approved video keeps its files", async () => {
    answer('{"safe":true}');
    const result = await runPublishPost(client, me, input);
    expect(result.published).toBe(true);
    expect(removed).toEqual([]);
  });
});
