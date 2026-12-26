import { describe, expect, test } from "bun:test";
import {
  PROFILE_AGES,
  marriageBasicsFromProfile,
  optionsIncluding,
  parseProfileAge,
  resolveProfileAge,
} from "../src/lib/profile-basics";

describe("profile age rule", () => {
  test("ages offered run from 18 to 100", () => {
    expect(PROFILE_AGES[0]).toBe(18);
    expect(PROFILE_AGES[PROFILE_AGES.length - 1]).toBe(100);
    expect(PROFILE_AGES.length).toBe(83);
  });

  test("18 and 100 are accepted, 17 and 101 are refused", () => {
    expect(parseProfileAge("18")).toEqual({ ok: true, age: 18 });
    expect(parseProfileAge("100")).toEqual({ ok: true, age: 100 });
    expect(parseProfileAge("17")).toEqual({ ok: false });
    expect(parseProfileAge("101")).toEqual({ ok: false });
  });

  test("an empty age is allowed and non-numbers are refused", () => {
    expect(parseProfileAge("  ")).toEqual({ ok: true, age: null });
    expect(parseProfileAge("24.5")).toEqual({ ok: false });
    expect(parseProfileAge("abc")).toEqual({ ok: false });
  });

  test("the profile age is shown before an older Marriage Profile age", () => {
    expect(resolveProfileAge(24, 30)).toBe(24);
    expect(resolveProfileAge(null, 30)).toBe(30);
    expect(resolveProfileAge(null, null)).toBeNull();
  });
});

describe("country dropdown keeps a stored value", () => {
  test("a stored country missing from the list stays selectable", () => {
    expect(optionsIncluding(["Pakistan", "Qatar"], "South Korea")).toEqual([
      "South Korea",
      "Pakistan",
      "Qatar",
    ]);
  });

  test("known or empty values leave the list unchanged", () => {
    const list = ["Pakistan", "Qatar"];
    expect(optionsIncluding(list, "Qatar")).toBe(list);
    expect(optionsIncluding(list, "")).toBe(list);
  });
});

describe("Marriage Profile starting values", () => {
  test("missing values come from the profile", () => {
    expect(
      marriageBasicsFromProfile(null, { age: 24, gender: "Female", country: "Pakistan" }),
    ).toEqual({ age: "24", gender: "Female", country: "Pakistan" });
  });

  test("values already on the Marriage Profile are never replaced", () => {
    expect(
      marriageBasicsFromProfile(
        { age: 30, gender: "Male", country: "Egypt" },
        { age: 24, gender: "Female", country: "Pakistan" },
      ),
    ).toEqual({ age: "30", gender: "Male", country: "Egypt" });
  });

  test("a profile age above the Marriage form's limit is not prefilled", () => {
    expect(
      marriageBasicsFromProfile(null, { age: 100, gender: "", country: "" }, 99),
    ).toEqual({ age: "", gender: "", country: "" });
  });
});
