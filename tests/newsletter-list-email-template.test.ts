import { describe, expect, it } from "vitest";
import { personalize, RECEIVING_REASON, renderNewsletterEmail, withUtm } from "@/lib/utils/newsletter-list-email-template";
import { newsletterEmailProblems, updateNewsletterEmailSchema, type NewsletterEmailContent } from "@/lib/validation/newsletter-email-schema";

const content: NewsletterEmailContent = {
  subject: "What we learned, {{first_name}}",
  preview_text: "A short look back",
  intro: "Hi {{first_name}},\n\nIt has been a <busy> month.",
  story_title: "Shipping Small & Often",
  story_excerpt: "First paragraph.\n\nSecond paragraph.",
  site_url: "https://buildablelabs.com/blog/small?ref=1#top",
  medium_url: "https://medium.com/@bl/small",
  substack_url: "",
  reading_items: [{ description: "On queues", url: "https://example.com/queues" }],
  sign_off_name: "Ananya",
  design: "classic",
  cover_url: "",
  topic: "",
  button_label: "",
};
const unsubscribeUrl = "https://app.example.com/teams/unsubscribe/abc";
const render = (firstName = "Asha", change: Partial<NewsletterEmailContent> = {}) =>
  renderNewsletterEmail({ ...content, ...change }, { firstName, unsubscribeUrl });
const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1].replaceAll("&amp;", "&"));

describe("personalize", () => {
  it("fills the name in, or says there", () => {
    expect(personalize("Hi {{first_name}} and {{ First_Name }}", "Asha")).toBe("Hi Asha and Asha");
    expect(personalize("Hi {{first_name}}", "  ")).toBe("Hi there");
    expect(personalize("Hi {{first_name}}", "$&")).toBe("Hi $&");
  });
});

describe("withUtm", () => {
  it("keeps the rest of the address", () => {
    expect(withUtm("https://a.com/p?ref=1#top", "my-post")).toBe(
      "https://a.com/p?ref=1&utm_source=newsletter&utm_medium=email&utm_campaign=my-post#top",
    );
  });
});

describe("renderNewsletterEmail", () => {
  it("adds UTM parameters to every link except unsubscribe, in both versions", () => {
    const { html, text } = render();
    const links = hrefs(html);
    const textLinks = text.match(/https?:\/\/\S+/g) ?? [];
    for (const all of [links, textLinks]) {
      expect(all.length).toBeGreaterThanOrEqual(5);
      for (const link of all) {
        if (link === unsubscribeUrl) continue;
        expect(link).toContain("utm_source=newsletter&utm_medium=email&utm_campaign=shipping-small-often");
      }
      expect(all).toContain(unsubscribeUrl);
    }
  });

  it("escapes what people type and what the sheet contains", () => {
    const { html } = render('<img src=x onerror="a()">');
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;busy&gt;");
    expect(html).toContain("Shipping Small &amp; Often");
  });

  it("says why they got it and how to stop, in both versions", () => {
    const { html, text } = render();
    expect(html).toContain("You&#39;re receiving this because you&#39;ve worked with BuildableLabs.");
    expect(text).toContain(RECEIVING_REASON);
    expect(text).toContain(`Unsubscribe: ${unsubscribeUrl}`);
  });

  it("points the button at the first link there is and lists the rest", () => {
    expect(render().text).toMatch(/Read the full post: https:\/\/buildablelabs\.com[\s\S]*Also on Medium: https:\/\/medium/);
    expect(render("A", { site_url: "" }).text).toMatch(/Read the full post: https:\/\/medium/);
  });

  it("leaves out the reading section when it is empty", () => {
    expect(render("A", { reading_items: [{ description: "", url: "" }] }).html).not.toContain("What else we're reading");
  });

  it("never lets an unsafe link through", () => {
    expect(render("A", { site_url: "javascript:alert(1)" }).html).not.toContain("javascript:");
  });

  it("shows the logo, and says the name when pictures are blocked", () => {
    const { html } = render();
    expect(html).toContain("/teams/email/logo.png");
    expect(html).toContain(">BuildableLabs</span>");
    expect(html).not.toContain("-banner");
  });

  it("dresses the email for the festival, with a still picture for people who asked for less motion", () => {
    const { html, text } = render("Asha", { design: "new-year" });
    expect(html).toContain("/teams/email/new-year-banner.gif");
    expect(html).toMatch(/prefers-reduced-motion: reduce\)" srcset="[^"]*new-year-banner\.png"/);
    expect(html).toContain('alt="Happy New Year from all of us at BuildableLabs"');
    expect(text).toBe(render("Asha").text);
  });

  describe("the Christmas edition", () => {
    const edition = (change: Partial<NewsletterEmailContent> = {}, contactEmail: string | null = "hello@example.com") =>
      renderNewsletterEmail(
        { ...content, design: "christmas", intro: "", cover_url: "https://pics.example.com/cover.jpg", topic: "OpenAI <Skydive>", button_label: "Read the guide", ...change },
        { firstName: "Asha", unsubscribeUrl, contactEmail, now: new Date("2026-12-24T20:00:00Z") },
      );

    it("has the masthead, India's date, the picture, topic, button, snow and greeting", () => {
      const { html, text } = edition();
      for (const part of ["Christmas edition", "25 Dec 2026", "The BuildableLabs Times", "https://pics.example.com/cover.jpg", "OpenAI &lt;Skydive&gt; &nbsp;/&nbsp; Ananya",
        "Read the guide &nbsp;&rarr;", "christmas-2026-snow-left.gif", "christmas-2026-snow-right.gif", "christmas-2026-greeting.gif", "christmas-2026-greeting.png"]) {
        expect(html).toContain(part);
      }
      expect(html).not.toContain("undefined");
      expect(text).toMatch(/^The BuildableLabs Times, Christmas edition\n\nShipping Small & Often/);
      expect(text).toContain("Read the guide: https://buildablelabs.com/");
    });

    it("links the envelope to the contact address, and each person's own unsubscribe page", () => {
      expect(edition().html).toContain('href="mailto:hello@example.com?subject=Hello%20from%20the%20Christmas%20edition"');
      expect(edition({}, null).html).not.toContain("mailto:");
      expect(hrefs(edition().html)).toContain(unsubscribeUrl);
      expect(edition().html).toContain("unsubscribe from The BuildableLabs Times</a> anytime.");
    });

    it("leaves out what is blank, and keeps the intro when there is one", () => {
      const bare = edition({ cover_url: "javascript:alert(1)", topic: "", button_label: "" }).html;
      expect(bare).not.toContain("javascript:");
      expect(bare).toContain("Read the full post &nbsp;&rarr;");
      expect(edition({ intro: "Hi {{first_name}}," }).html).toContain("Hi Asha,");
    });
  });

  it("makes **words** bold, safely, and drops the stars in plain text", () => {
    const { html, text } = render("Asha", { story_excerpt: "- **How <b>did</b> it do?** Three of 2 ** 3" });
    expect(html).toContain("<strong>How &lt;b&gt;did&lt;/b&gt; it do?</strong> Three of 2 ** 3");
    expect(text).toContain("- How <b>did</b> it do? Three of 2 ** 3");
  });

  it("falls back to Classic for a design it doesn't know", () => {
    expect(render("Asha", { design: "gone" as never }).html).toBe(render("Asha").html);
  });

  it("turns lines starting with a dash into a bullet list", () => {
    const { html, text } = render("Asha", { story_excerpt: "Opening.\n\nIn short:\n- One & only\n- Two" });
    expect(html).toMatch(/In short:<\/p>\n<ul[^>]*><li[^>]*>One &amp; only<\/li><li[^>]*>Two<\/li><\/ul>/);
    expect(text).toContain("In short:\n- One & only\n- Two");
  });

  it("keeps the subject on one line", () => {
    expect(render("Asha\r\nBcc: x@y.com").subject).toBe("What we learned, Asha Bcc: x@y.com");
  });
});

describe("newsletterEmailProblems", () => {
  it("passes a finished issue", () => expect(newsletterEmailProblems(content)).toEqual([]));

  it("catches missing parts, broken links and misspelt placeholders", () => {
    expect(newsletterEmailProblems({ ...content, subject: " " })).toEqual(["Add a subject line."]);
    expect(newsletterEmailProblems({ ...content, medium_url: "medium.com/x" })[0]).toContain("Medium link");
    expect(newsletterEmailProblems({ ...content, intro: "Hi {{firstname}}" })[0]).toContain("{{firstname}}");
    expect(newsletterEmailProblems({ ...content, site_url: "", medium_url: "" })).toEqual(["Add at least one link to the full post."]);
  });

  it("limits preview text when saving", () => {
    expect(updateNewsletterEmailSchema.safeParse({ ...content, list_id: null, preview_text: "x".repeat(151) }).success).toBe(false);
  });
});
