import { describe, it, expect } from "vitest";
import { renderNotificationEmail } from "./templates";

/**
 * Most notifications are one sentence. The project board's digests are not,
 * so an email can carry titled lists under its opening line.
 */

const base = {
  type: "project" as const,
  title: "Weekly project digest",
  message: "3 active projects: 2 updated this week, 1 blocked, 0 at risk.",
  link: "https://app.example.com/projects",
  tenantName: "Acme",
  recipientName: "Rae Lee",
};

describe("renderNotificationEmail", () => {
  it("renders a plain notification exactly as before when there are no sections", () => {
    const plain = renderNotificationEmail(base);
    const empty = renderNotificationEmail({ ...base, sections: [] });

    expect(plain.subject).toBe("[Acme] Project board: Weekly project digest");
    expect(plain.html).not.toContain("<h2");
    expect(plain.html).not.toContain("<ul");
    expect(empty).toEqual(plain);
  });

  it("puts each section under the message, as a heading and a list", () => {
    const { html, text } = renderNotificationEmail({
      ...base,
      sections: [
        { heading: "Blocked", lines: ["MEGA cutting arm — Ana, Design, target 15 Mar 2027"] },
        {
          heading: "Updates this week",
          lines: ["T400 arm (Ben): Casting ordered", "TP75 die (Ana): No change"],
        },
      ],
    });

    expect(html.indexOf(base.message)).toBeLessThan(html.indexOf("Blocked</h2>"));
    expect(html.indexOf("Blocked</h2>")).toBeLessThan(html.indexOf("Updates this week</h2>"));
    expect(html.indexOf("Updates this week</h2>")).toBeLessThan(html.indexOf("Open the project"));
    expect(html.match(/<li /g)).toHaveLength(3);

    expect(text).toContain("Blocked\n- MEGA cutting arm — Ana, Design, target 15 Mar 2027");
    expect(text).toContain("- T400 arm (Ben): Casting ordered\n- TP75 die (Ana): No change");
    expect(text.indexOf("- TP75 die")).toBeLessThan(text.indexOf("Open the project:"));
  });

  it("escapes what people typed, in headings and in lines", () => {
    const { html } = renderNotificationEmail({
      ...base,
      sections: [{ heading: "R&D <urgent>", lines: ['Arm: "use <b>6061</b>" & re-test'] }],
    });

    expect(html).toContain("R&amp;D &lt;urgent&gt;");
    expect(html).toContain("Arm: &quot;use &lt;b&gt;6061&lt;/b&gt;&quot; &amp; re-test");
    expect(html).not.toContain("<b>6061</b>");
  });

  it("leaves out a section with nothing in it", () => {
    const { html, text } = renderNotificationEmail({
      ...base,
      sections: [
        { heading: "At risk", lines: [] },
        { heading: "Blocked", lines: ["MEGA cutting arm"] },
      ],
    });

    expect(html).not.toContain("At risk");
    expect(text).not.toContain("At risk");
    expect(html).toContain("Blocked</h2>");
  });

  it("links the footer to the person's notification settings", () => {
    const { html, text } = renderNotificationEmail({
      ...base,
      settingsUrl: "https://app.example.com/settings/notifications",
    });

    expect(html).toContain('<a href="https://app.example.com/settings/notifications"');
    expect(text).toContain("https://app.example.com/settings/notifications");
  });

  it("offers a way out of this type of email that needs no sign-in", () => {
    const url = "https://app.example.com/unsubscribe?token=abc.def";
    const { html, text } = renderNotificationEmail({ ...base, unsubscribeUrl: url });

    expect(html).toContain(`<a href="${url}" style="color:#6b7280">Stop project board emails</a>`);
    expect(text).toContain(`Stop project board emails: ${url}`);
    expect(renderNotificationEmail(base).html).not.toContain("Stop project board emails");
  });

  it("still names the place when there is no address to link to", () => {
    const { html, text } = renderNotificationEmail(base);

    expect(html).toContain("Choose what is emailed to you in your settings.");
    expect(html).not.toContain("/settings/notifications");
    expect(text).toContain("Choose what is emailed to you in your settings.");
  });
});
