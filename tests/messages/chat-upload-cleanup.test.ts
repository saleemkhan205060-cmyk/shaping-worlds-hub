import { describe, expect, test } from "bun:test";
import {
  CHAT_CLEANUP_NOT_BEFORE_MS,
  CHAT_ORPHAN_GRACE_MS,
  checkRequestWasAnswered,
  discardFailedChatUploads,
  isOwnChatPath,
  staleChatUploads,
  sweepStaleChatUploads,
  type ChatCleanupDeps,
  type StoredChatFile,
} from "../../src/lib/chat-upload-cleanup";

const U = "11111111-1111-4111-8111-111111111111";
const HOUR = 60 * 60 * 1000;
const NOW = CHAT_CLEANUP_NOT_BEFORE_MS + 10 * 24 * HOUR;
const at = (hoursAgo: number) => new Date(NOW - hoursAgo * HOUR).toISOString();
const file = (name: string, hoursAgo: number): StoredChatFile => ({ path: `${U}/${name}`, createdAt: at(hoursAgo) });

function setup(options: {
  files?: StoredChatFile[] | null;
  attached?: string[] | null;
  passed?: string[] | null;
  removeOk?: boolean;
  throwOn?: "list" | "attached" | "passed" | "remove";
} = {}) {
  const removed: string[][] = [];
  const boom = (step: string) => {
    if (options.throwOn === step) throw new Error("storage is down");
  };
  const deps: ChatCleanupDeps = {
    list: async () => (boom("list"), options.files === undefined ? [] : options.files),
    attached: async () => (boom("attached"), options.attached === null ? null : new Set(options.attached ?? [])),
    passed: async () => (boom("passed"), options.passed === null ? null : new Set(options.passed ?? [])),
    remove: async (paths) => {
      boom("remove");
      if (options.removeOk === false) return false;
      removed.push(paths);
      return true;
    },
  };
  return { deps, removed };
}

describe("which uploads the sweep may look at", () => {
  test("a file still inside the 24-hour grace period is an active upload and is never a candidate", () => {
    expect(CHAT_ORPHAN_GRACE_MS).toBe(24 * HOUR);
    expect(staleChatUploads([file("now.jpg", 0), file("minute.jpg", 0.02), file("almost.jpg", 23.9)], NOW)).toEqual([]);
    expect(staleChatUploads([file("old.jpg", 24.1)], NOW)).toEqual([`${U}/old.jpg`]);
  });

  test("files uploaded before the review cut-off are kept, however old", () => {
    const before = { path: `${U}/legacy.jpg`, createdAt: new Date(CHAT_CLEANUP_NOT_BEFORE_MS - 1000).toISOString() };
    const june = { path: `${U}/june.jpg`, createdAt: "2026-06-07T21:07:31Z" };
    expect(staleChatUploads([before, june], NOW)).toEqual([]);
  });

  test("a file with no readable upload time is kept, and the file being checked is skipped", () => {
    const unknown: StoredChatFile[] = [{ path: `${U}/a.jpg`, createdAt: null }, { path: `${U}/b.jpg`, createdAt: "not a date" }];
    expect(staleChatUploads(unknown, NOW)).toEqual([]);
    expect(staleChatUploads([file("checking.jpg", 30)], NOW, [`${U}/checking.jpg`])).toEqual([]);
  });

  test("only paths inside the user's own folder count", () => {
    expect(isOwnChatPath(U, `${U}/a.jpg`)).toBe(true);
    expect(isOwnChatPath(U, `${U}/frames/a.jpg`)).toBe(true);
    expect(isOwnChatPath(U, `other-user/a.jpg`)).toBe(false);
    expect(isOwnChatPath(U, `${U}/../other-user/a.jpg`)).toBe(false);
    expect(isOwnChatPath(U, `${U}/`)).toBe(false);
  });
});

describe("sweep of old uploads", () => {
  test("an old file no message uses is removed; one attached to a message is kept", async () => {
    const { deps, removed } = setup({
      files: [file("orphan.jpg", 48), file("sent.jpg", 48), file("frames/f.jpg", 48)],
      attached: [`${U}/sent.jpg`],
    });
    const result = await sweepStaleChatUploads(deps, U, NOW);
    expect(result).toEqual({ status: "removed", removed: [`${U}/orphan.jpg`, `${U}/frames/f.jpg`] });
    expect(removed.flat()).not.toContain(`${U}/sent.jpg`);
  });

  test("active uploads are left alone even when nothing else is attached", async () => {
    const { deps, removed } = setup({ files: [file("uploading.jpg", 0), file("checking.mp4", 1)], attached: [] });
    expect(await sweepStaleChatUploads(deps, U, NOW)).toEqual({ status: "nothing", removed: [] });
    expect(removed).toEqual([]);
  });

  test("when every old file is attached to a message, nothing is removed", async () => {
    const { deps, removed } = setup({ files: [file("a.jpg", 72), file("voice-1.webm", 72)], attached: [`${U}/a.jpg`, `${U}/voice-1.webm`] });
    expect((await sweepStaleChatUploads(deps, U, NOW)).status).toBe("nothing");
    expect(removed).toEqual([]);
  });

  test("if the message lookup fails, nothing is removed", async () => {
    for (const options of [{ attached: null }, { throwOn: "attached" as const }]) {
      const { deps, removed } = setup({ files: [file("orphan.jpg", 48)], ...options });
      expect(await sweepStaleChatUploads(deps, U, NOW)).toEqual({ status: "lookup_failed", removed: [] });
      expect(removed).toEqual([]);
    }
  });

  test("if the files cannot be listed, nothing is removed", async () => {
    for (const options of [{ files: null }, { throwOn: "list" as const }]) {
      const { deps, removed } = setup(options);
      expect(await sweepStaleChatUploads(deps, U, NOW)).toEqual({ status: "list_failed", removed: [] });
      expect(removed).toEqual([]);
    }
  });

  test("a failed removal is reported and never throws", async () => {
    for (const options of [{ removeOk: false }, { throwOn: "remove" as const }]) {
      const { deps } = setup({ files: [file("orphan.jpg", 48)], attached: [], ...options });
      expect(await sweepStaleChatUploads(deps, U, NOW)).toEqual({ status: "remove_failed", removed: [] });
    }
  });

  test("a file listed from another user's folder is never removed", async () => {
    const { deps, removed } = setup({ files: [{ path: "someone-else/a.jpg", createdAt: at(48) }], attached: [] });
    expect((await sweepStaleChatUploads(deps, U, NOW)).status).toBe("nothing");
    expect(removed).toEqual([]);
  });
});

describe("removing an upload right after its check failed", () => {
  test("the failed file and its video frame are removed", async () => {
    const { deps, removed } = setup({ attached: [], passed: [] });
    const paths = [`${U}/v.mp4`, `${U}/frames/f.jpg`];
    expect(await discardFailedChatUploads(deps, U, paths)).toEqual({ status: "removed", removed: paths });
    expect(removed).toEqual([paths]);
  });

  test("a file attached to a message is kept", async () => {
    const { deps, removed } = setup({ attached: [`${U}/sent.jpg`], passed: [] });
    expect((await discardFailedChatUploads(deps, U, [`${U}/sent.jpg`])).status).toBe("nothing");
    expect(removed).toEqual([]);
  });

  test("a file that passed its check is kept", async () => {
    const { deps, removed } = setup({ attached: [], passed: [`${U}/ok.jpg`] });
    expect((await discardFailedChatUploads(deps, U, [`${U}/ok.jpg`])).status).toBe("nothing");
    expect(removed).toEqual([]);
  });

  test("someone else's file is never removed", async () => {
    const { deps, removed } = setup({ attached: [], passed: [] });
    expect((await discardFailedChatUploads(deps, U, ["other-user/a.jpg", `${U}/../other-user/b.jpg`])).status).toBe("nothing");
    expect(removed).toEqual([]);
  });

  test("if either lookup fails, nothing is removed", async () => {
    for (const options of [{ attached: null }, { passed: null }, { throwOn: "attached" as const }, { throwOn: "passed" as const }]) {
      const { deps, removed } = setup({ attached: [], passed: [], ...options });
      expect(await discardFailedChatUploads(deps, U, [`${U}/a.jpg`])).toEqual({ status: "lookup_failed", removed: [] });
      expect(removed).toEqual([]);
    }
  });

  test("a failed removal is reported and never throws", async () => {
    for (const options of [{ removeOk: false }, { throwOn: "remove" as const }]) {
      const { deps } = setup({ attached: [], passed: [], ...options });
      expect(await discardFailedChatUploads(deps, U, [`${U}/a.jpg`])).toEqual({ status: "remove_failed", removed: [] });
    }
  });
});

describe("is the check known to be over?", () => {
  test("a dropped connection or a timeout is not an answer, so the file is not removed straight away", () => {
    expect(checkRequestWasAnswered(new TypeError("Failed to fetch"))).toBe(false);
    expect(checkRequestWasAnswered(Object.assign(new Error("aborted"), { name: "AbortError" }))).toBe(false);
    expect(checkRequestWasAnswered(Object.assign(new Error("timed out"), { name: "TimeoutError" }))).toBe(false);
    expect(checkRequestWasAnswered(undefined)).toBe(false);
    expect(checkRequestWasAnswered("Failed")).toBe(false);
  });

  test("an error the server sent back means the check has ended", () => {
    expect(checkRequestWasAnswered(new Error("Moderation failed"))).toBe(true);
  });
});
