// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  forgetPersonInBrowser,
  GETTING_STARTED_COOKIE,
  HOME_SHAPE_COOKIE,
} from "./person-browser-state";

describe("forgetPersonInBrowser", () => {
  beforeEach(() => {
    document.cookie = `${GETTING_STARTED_COOKIE}=1; path=/`;
    document.cookie = `${HOME_SHAPE_COOKIE}=g.s3.a; path=/`;
    document.cookie = "pace-tz=America/Phoenix; path=/";
    localStorage.setItem(GETTING_STARTED_COOKIE, "1");
  });

  it("forgets the card's dismissal and Home's shape, and nothing else", () => {
    forgetPersonInBrowser();
    expect(document.cookie).not.toContain(GETTING_STARTED_COOKIE);
    expect(document.cookie).not.toContain(HOME_SHAPE_COOKIE);
    // The browser's own timezone is the browser's, not the person's.
    expect(document.cookie).toContain("pace-tz=America/Phoenix");
    expect(localStorage.getItem(GETTING_STARTED_COOKIE)).toBeNull();
  });
});
