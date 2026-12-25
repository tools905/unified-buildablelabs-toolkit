import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeliveryResult, Mailer } from "@/lib/services/newsletter-gmail-mailer";
import * as emailService from "@/lib/services/newsletter-list-email-service";
import { connectPracticeSender, disconnectSender, senderFor } from "@/lib/services/newsletter-gmail-service";
import { resumeNewsletterSends, runNewsletterSend } from "@/lib/services/newsletter-list-send-service";
import type { SheetRow } from "@/lib/utils/newsletter-list";

// Runs against a real Postgres, because that is what enforces "nobody gets it twice". Start one with
// scripts/local-supabase.sh. Without it these are skipped, and they refuse any address but localhost.
const local = /^http:\/\/(127\.0\.0\.1|localhost):/.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");

describe.skipIf(!local)("newsletter emails (database)", () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  let admin: SupabaseClient<any>;
  let member: SupabaseClient<any>;
  let outsider: SupabaseClient<any>;
  let pg: Client;
  let userId: string;
  let workspaceId: string;
  let outbox: string;

  const people = (...emails: string[]): SheetRow[] => emails.map((email, i) => ({ row: i + 2, email, firstName: `P${i}`, company: "" }));
  const address = (name: string) => `${name}-${randomUUID().slice(0, 8)}@example.com`;
  const fast = { pauseMs: 0, sleep: async () => {} };

  async function signUp() {
    const email = address("user");
    const password = randomUUID();
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    await admin.from("profiles").upsert({ id: data.user.id, email });
    const client = createClient<any>(url, anonKey, options);
    const signedIn = await client.auth.signInWithPassword({ email, password });
    if (signedIn.error) throw signedIn.error;
    return { client, id: data.user.id };
  }

  async function makeList(emails: string[]) {
    const listName = `List ${randomUUID()}`;
    await emailService.saveImport(member, workspaceId, userId, { rows: people(...emails), listId: null, listName });
    return (await emailService.listLists(member, workspaceId)).find((list) => list.name === listName)!;
  }

  const content = (listId: string | null) => ({
    list_id: listId,
    subject: "Hello {{first_name}}",
    preview_text: "Preview",
    intro: "Hi {{first_name}}",
    story_title: "A story",
    story_excerpt: "Words.",
    site_url: "https://buildablelabs.com/blog/a",
    medium_url: "",
    substack_url: "",
    reading_items: [],
    sign_off_name: "Ananya",
    design: "classic" as const,
  });

  const reload = async (id: string) => (await emailService.getEmail(member, workspaceId, id))!;
  const statsOf = async (id: string) => (await emailService.getStats(member, [id]))[id];

  async function draftFor(listId: string) {
    const { id } = await emailService.createEmail(member, workspaceId, userId, "Ananya");
    await emailService.updateEmail(member, id, content(listId));
    await emailService.sendTest(admin, await reload(id), userId, "tester@example.com", "Asha");
    return reload(id);
  }

  async function startedSend(emails: string[]) {
    const list = await makeList(emails);
    const email = await draftFor(list.id);
    await emailService.startSend(admin, email, userId, { version: email.content_version, recipients: list.active });
    return email.id;
  }

  // Remembers every delivery. Like Gmail, it delivers again if asked again.
  function recorder(respond: (to: string, attempt: number) => DeliveryResult | undefined = () => undefined) {
    const delivered: string[] = [];
    const calls: string[] = [];
    const mailer: Mailer = async (message) => {
      calls.push(message.to);
      const answer = respond(message.to, calls.filter((to) => to === message.to).length);
      if (answer) return answer;
      delivered.push(message.to);
      return { ok: true, id: `id-${message.key}` };
    };
    return { mailer, delivered, calls };
  }

  beforeAll(async () => {
    vi.stubEnv("NEWSLETTER_LIST_DELIVERY", "simulate");
    vi.stubEnv("NEWSLETTER_LIST_CC", "");
    outbox = await mkdtemp(path.join(tmpdir(), "newsletter-outbox-"));
    vi.stubEnv("NEWSLETTER_LIST_OUTBOX_DIR", outbox);
    admin = createClient<any>(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, options);
    pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    const user = await signUp();
    member = user.client;
    userId = user.id;
    outsider = (await signUp()).client;
    const { data, error } = await admin.from("workspaces").insert({ name: `Test ${randomUUID()}`, created_by: userId }).select("id").single();
    if (error) throw error;
    workspaceId = data.id;
    const joined = await admin.from("workspace_members").upsert({ workspace_id: workspaceId, user_id: userId, role: "member", status: "active" }, { onConflict: "workspace_id,user_id" });
    if (joined.error) throw joined.error;
    await connectPracticeSender(admin, { userId, name: "Ananya", email: "ananya@example.com" });
  });

  // Leaves nothing half-sent for a test that resumes every send.
  beforeEach(async () => {
    await pg.query("update newsletter_emails set status = 'paused' where workspace_id = $1 and status = 'sending'", [workspaceId]);
  });

  afterAll(async () => {
    if (workspaceId) await admin.from("workspaces").delete().eq("id", workspaceId);
    await pg?.end();
    vi.unstubAllEnvs();
  });

  describe("uploading", () => {
    it("handles 5,000 rows and tells new, saved and unsubscribed people apart", async () => {
      const gone = address("gone");
      await admin.from("newsletter_unsubscribes").insert({ workspace_id: workspaceId, email: gone });
      const many = Array.from({ length: 4998 }, (_, i) => `bulk${i}-${randomUUID().slice(0, 6)}@example.com`);
      const list = await makeList([...many, gone, "nope"]);
      expect(list).toMatchObject({ total: 4998, active: 4998 });

      const again = await emailService.checkImport(member, workspaceId, people(...many, gone), null);
      expect(again.contacts).toHaveLength(4998);
      expect(again.alreadySaved).toBe(4998);
      expect(again.rejected).toMatchObject([{ reason: "unsubscribed" }]);

      const sameList = await emailService.checkImport(member, workspaceId, people(...many), list.id);
      expect(sameList.contacts).toHaveLength(0);
      expect(sameList.rejected.every((row) => row.reason === "duplicate")).toBe(true);
    }, 60_000);

    it("stores a person once however many lists they are on, and keeps a known name when the sheet has none", async () => {
      const email = address("both");
      await makeList([email]);
      await emailService.saveImport(member, workspaceId, userId, {
        rows: [{ row: 2, email: email.toUpperCase(), firstName: "", company: "Acme" }],
        listId: null,
        listName: `Second ${randomUUID()}`,
      });
      const { data } = await member.from("newsletter_contacts").select("*").eq("email", email);
      expect(data).toHaveLength(1);
      expect(data![0]).toMatchObject({ first_name: "P0", company: "Acme" });
    });

    it("shows who is on a list and takes someone off it", async () => {
      const [keep, drop] = [address("a-keep"), address("b-drop")];
      const list = await makeList([keep, drop]);
      const members = await emailService.listPeople(member, list.id);
      expect(members.map((person) => person.email)).toEqual([keep, drop]);
      expect(await emailService.listPeople(outsider, list.id)).toEqual([]);
      await emailService.removeFromList(outsider, list.id, members[1].id);
      await emailService.removeFromList(member, list.id, members[1].id);
      expect((await emailService.listPeople(member, list.id)).map((person) => person.email)).toEqual([keep]);
    });

    it("refuses a second list with the same name", async () => {
      const input = { rows: people(address("a")), listId: null, listName: `Same ${randomUUID()}` };
      await emailService.saveImport(member, workspaceId, userId, input);
      await expect(emailService.saveImport(member, workspaceId, userId, input)).rejects.toThrow("already a list");
    });
  });

  describe("the Send button's rules", () => {
    it("needs a test of the current version; any edit cancels it", async () => {
      const list = await makeList([address("a")]);
      const { id } = await emailService.createEmail(member, workspaceId, userId, "Ananya");
      await emailService.updateEmail(member, id, content(list.id));
      const start = async () => {
        const email = await reload(id);
        return emailService.startSend(admin, email, userId, { version: email.content_version, recipients: 1 });
      };
      await expect(start()).rejects.toThrow("test of this version");
      await emailService.sendTest(admin, await reload(id), userId, "tester@example.com", "");
      await emailService.updateEmail(member, id, { ...content(list.id), intro: "Edited" });
      await expect(start()).rejects.toThrow("test of this version");
      await emailService.sendTest(admin, await reload(id), userId, "tester@example.com", "");
      await emailService.updateEmail(member, id, { ...content(list.id), intro: "Edited", design: "christmas" });
      await expect(start()).rejects.toThrow("test of this version");
      await emailService.sendTest(admin, await reload(id), userId, "tester@example.com", "");
      await emailService.updateEmail(member, id, { ...content(list.id), intro: "Edited", design: "christmas", topic: "New topic" });
      await expect(start()).rejects.toThrow("test of this version");
      await emailService.sendTest(admin, await reload(id), userId, "tester@example.com", "");
      await expect(start()).resolves.toBe(1);
    });

    it("with a reviewer set, only a test to them alone unlocks it, and they are in CC on every email", async () => {
      vi.stubEnv("NEWSLETTER_LIST_CC", "Reviewer@example.com");
      try {
        const list = await makeList([address("a"), address("b"), "reviewer@example.com"]);
        const { id } = await draftFor(list.id); // draftFor tests to tester@example.com
        const start = async () => {
          const email = await reload(id);
          return emailService.startSend(admin, email, userId, { version: email.content_version, recipients: 3 });
        };
        await expect(start()).rejects.toThrow("test of this version");

        const before = new Set(await readdir(outbox));
        expect(await emailService.sendTest(admin, await reload(id), userId, "reviewer@example.com", "")).toMatchObject({ unlocks: true });
        const [file, ...others] = (await readdir(outbox)).filter((name) => !before.has(name));
        expect(others).toEqual([]);
        const test = JSON.parse(await readFile(path.join(outbox, file), "utf8"));
        expect(test.to).toBe("reviewer@example.com");
        expect(test).not.toHaveProperty("cc");
        expect(test.replyTo).toBe("reviewer@example.com");

        const several = await emailService.sendTest(admin, await reload(id), userId, "one@example.com, fail-permanent@example.com two@example.com", "");
        expect(several).toMatchObject({ to: "one@example.com, two@example.com", unlocks: false });
        expect(several.failed).toContain("fail-permanent@example.com");
        await expect(emailService.sendTest(admin, await reload(id), userId, "one@example.com, nope", "")).rejects.toThrow("valid email");
        await expect(emailService.sendTest(admin, await reload(id), userId, "a@x.com b@x.com c@x.com d@x.com e@x.com f@x.com", "")).rejects.toThrow("5 people");

        await start();
        const messages: { to: string; cc?: string }[] = [];
        await runNewsletterSend(admin, id, {
          ...fast,
          mailer: async (message) => {
            messages.push(message);
            return { ok: true, id: message.key };
          },
        });
        expect(messages).toHaveLength(3);
        for (const { to, cc } of messages) expect(cc).toBe(to === "reviewer@example.com" ? undefined : "reviewer@example.com");
      } finally {
        vi.stubEnv("NEWSLETTER_LIST_CC", "");
      }
    });

    it("saving without changes, or picking another list, keeps the test", async () => {
      const [one, two] = [await makeList([address("a")]), await makeList([address("b")])];
      const email = await draftFor(one.id);
      await emailService.updateEmail(member, email.id, content(one.id));
      await emailService.updateEmail(member, email.id, content(two.id));
      expect((await reload(email.id)).content_version).toBe(email.tested_version);
    });

    it("stops if the list is no longer the size that was confirmed", async () => {
      const list = await makeList([address("a"), address("b")]);
      const email = await draftFor(list.id);
      await expect(emailService.startSend(admin, email, userId, { version: email.content_version, recipients: 5 })).rejects.toThrow("now has 2 people");
      expect((await reload(email.id)).status).toBe("draft");
      expect((await statsOf(email.id)).total).toBe(0);
    });

    it("two clicks at once start it only once", async () => {
      const list = await makeList([address("a"), address("b")]);
      const email = await draftFor(list.id);
      const expected = { version: email.content_version, recipients: 2 };
      const clicks = await Promise.allSettled([1, 2, 3].map(() => emailService.startSend(admin, email, userId, expected)));
      expect(clicks.filter((click) => click.status === "fulfilled")).toHaveLength(1);
      expect((await statsOf(email.id)).total).toBe(2);
    });

    it("freezes the content once sending starts", async () => {
      const id = await startedSend([address("a")]);
      await expect(emailService.updateEmail(member, id, content(null))).rejects.toThrow("already been sent");
    });
  });

  describe("starting from a blog post", () => {
    async function makePost(status: "draft" | "published") {
      const slug = `post-${randomUUID().slice(0, 8)}`;
      const { data, error } = await admin
        .from("newsletter_posts")
        .insert({ workspace_id: workspaceId, created_by: userId, title: "Why we test", deck: "A short deck", body: "First **bold** paragraph.\n\nSecond one.", slug, status })
        .select("id")
        .single();
      if (error) throw error;
      return { id: data.id as string, slug };
    }

    it("fills the email in from the post, and Send again opens the same draft", async () => {
      vi.stubEnv("NEWSLETTER_SITE_URL", "https://site.example.com");
      const post = await makePost("published");
      const { id } = await emailService.emailForPost(member, workspaceId, userId, "Ananya", post.id);
      const email = await reload(id);
      expect(email).toMatchObject({
        post_id: post.id,
        subject: "Why we test",
        preview_text: "A short deck",
        story_title: "Why we test",
        story_excerpt: "First bold paragraph.\n\nSecond one.",
        site_url: `https://site.example.com/times/${post.slug}`,
        sign_off_name: "Ananya",
      });
      expect(await emailService.emailForPost(member, workspaceId, userId, "Ananya", post.id)).toEqual({ id });

      expect(await emailService.lastSendOfPost(member, email)).toBeNull();
      const list = await makeList([address("blog")]);
      await emailService.updateEmail(member, id, { ...content(list.id) });
      await emailService.sendTest(admin, await reload(id), userId, "tester@example.com", "");
      const ready = await reload(id);
      await emailService.startSend(admin, ready, userId, { version: ready.content_version, recipients: 1 });
      const again = await emailService.emailForPost(member, workspaceId, userId, "Ananya", post.id);
      expect(again.id).not.toBe(id);
      expect(await emailService.lastSendOfPost(member, await reload(again.id))).toMatchObject({ list_name: list.name });
    });

    it("takes the Medium and Substack links from Cross-post, and never overwrites a typed one", async () => {
      const post = await makePost("published");
      const crossPost = async (platform: string, url: string | null, postedAt: string) => {
        const { data: capsule, error } = await admin
          .from("newsletter_capsules")
          .insert({ workspace_id: workspaceId, post_id: post.id, draft_version: "v", sealed_by: userId })
          .select("id")
          .single();
        if (error) throw error;
        const added = await admin.from("newsletter_capsule_atoms").insert({
          capsule_id: capsule.id, platform, workspace_id: workspaceId, html: "x", status: "posted", platform_url: url, posted_at: postedAt,
        });
        if (added.error) throw added.error;
      };
      await crossPost("medium", "https://medium.com/@b/old", "2026-12-01T00:00:00Z");
      await crossPost("medium", "https://medium.com/@b/new", "2026-12-05T00:00:00Z");
      await crossPost("medium", null, "2026-12-09T00:00:00Z");

      const { id } = await emailService.emailForPost(member, workspaceId, userId, "Ananya", post.id);
      expect(await reload(id)).toMatchObject({ medium_url: "https://medium.com/@b/new", substack_url: "" });

      // Posted on Substack after the draft was started, and the Medium link was changed by hand.
      await emailService.updateEmail(member, id, { ...content(null), medium_url: "https://medium.com/@b/typed" });
      await crossPost("substack", "https://b.substack.com/p/a", "2026-12-10T00:00:00Z");
      await emailService.emailForPost(member, workspaceId, userId, "Ananya", post.id);
      expect(await reload(id)).toMatchObject({ medium_url: "https://medium.com/@b/typed", substack_url: "https://b.substack.com/p/a" });
    });

    it("refuses a post that isn't published, whose link wouldn't work", async () => {
      const post = await makePost("draft");
      await expect(emailService.emailForPost(member, workspaceId, userId, "", post.id)).rejects.toThrow("Publish this post");
    });
  });

  describe("the connected Gmail account", () => {
    it("has to be connected before a test or a send", async () => {
      const list = await makeList([address("a")]);
      const email = await draftFor(list.id);
      await disconnectSender(admin, userId);
      try {
        await expect(emailService.sendTest(admin, email, userId, "tester@example.com", "")).rejects.toThrow("Connect your Gmail");
        await expect(emailService.startSend(admin, email, userId, { version: email.content_version, recipients: 1 })).rejects.toThrow("Connect your Gmail");
      } finally {
        await connectPracticeSender(admin, { userId, name: "Ananya", email: "ananya@example.com" });
      }
      await expect(emailService.startSend(admin, email, userId, { version: email.content_version, recipients: 1 })).resolves.toBe(1);
    });

    it("a practice connection doesn't count for real sending, and no browser can read any connection", async () => {
      vi.stubEnv("NEWSLETTER_LIST_DELIVERY", "live");
      expect(await senderFor(admin, userId)).toBeNull();
      vi.stubEnv("NEWSLETTER_LIST_DELIVERY", "simulate");
      expect(await senderFor(admin, userId)).toMatchObject({ email: "ananya@example.com" });
      expect((await member.from("newsletter_senders").select("*")).data ?? []).toEqual([]);
    });
  });

  describe("sending", () => {
    it("sends each person their own email, once, and finishes", async () => {
      const emails = Array.from({ length: 12 }, (_, i) => address(`p${i}`));
      const id = await startedSend(emails);
      const seen: { to: string; html: string; url: string }[] = [];
      const mailer: Mailer = async (m) => {
        seen.push({ to: m.to, html: m.html, url: m.oneClickUnsubscribeUrl });
        return { ok: true, id: m.key };
      };
      expect(await runNewsletterSend(admin, id, { ...fast, mailer, batchSize: 5 })).toEqual({ state: "done", sent: 12 });
      expect(seen.map((m) => m.to).sort()).toEqual([...emails].sort());
      expect(new Set(seen.map((m) => m.url)).size).toBe(12);
      for (const m of seen) {
        for (const other of emails) expect(m.html).not.toContain(other);
        expect(m.html).toContain(`Hi P${emails.indexOf(m.to)}<`);
      }
      expect(await reload(id)).toMatchObject({ status: "sent" });
      expect(await runNewsletterSend(admin, id, { ...fast, mailer })).toEqual({ state: "stopped", sent: 0 });
      expect(seen).toHaveLength(12);
    });

    it("several workers at once never send anyone a second copy", async () => {
      const emails = Array.from({ length: 30 }, (_, i) => address(`w${i}`));
      const id = await startedSend(emails);
      const { mailer, calls } = recorder();
      await Promise.all([1, 2, 3, 4].map(() => runNewsletterSend(admin, id, { ...fast, mailer, batchSize: 4 })));
      await runNewsletterSend(admin, id, { ...fast, mailer });
      expect(calls.sort()).toEqual([...emails].sort());
    });

    it("after a crash between sending and recording, carries on without a second copy to anyone", async () => {
      const emails = Array.from({ length: 6 }, (_, i) => address(`c${i}`));
      const id = await startedSend(emails);
      const { mailer, delivered, calls } = recorder();

      // The worker claims three people and delivers to them, then dies before writing anything down.
      const { data: claim } = await admin.rpc("claim_newsletter_email_sends", { target_newsletter: id, worker: randomUUID(), batch_size: 3 });
      for (const row of claim.rows) {
        await mailer({ to: row.email, subject: "", html: "", text: "", oneClickUnsubscribeUrl: "", key: `newsletter-send/${row.id}` });
      }
      expect(await runNewsletterSend(admin, id, { ...fast, mailer })).toMatchObject({ state: "busy" });

      await pg.query("update newsletter_email_sends set claimed_at = now() - interval '6 minutes' where newsletter_id = $1 and status = 'sending'", [id]);
      await pg.query("update newsletter_emails set worker_until = now() - interval '1 minute' where id = $1", [id]);
      expect(await runNewsletterSend(admin, id, { ...fast, mailer })).toMatchObject({ state: "done" });
      expect(calls).toHaveLength(6);
      expect(delivered.sort()).toEqual([...emails].sort());
      // The three we can't be sure about are reported, not sent again.
      expect(await statsOf(id)).toMatchObject({ sent: 3, failed: 3, remaining: 0 });
      expect(await emailService.failuresCsv(member, id)).toContain("may or may not have arrived");
    });

    it("retries temporary failures 3 times and permanent ones never", async () => {
      const [flaky, dead, bad, fine] = ["flaky", "dead", "bad", "fine"].map(address);
      const id = await startedSend([flaky, dead, bad, fine]);
      const { mailer, calls } = recorder((to, attempt) => {
        if (to === bad) return { ok: false, kind: "permanent", message: "No such address" };
        if (to === dead || (to === flaky && attempt < 3)) return { ok: false, kind: "temporary", message: "Busy" };
      });
      // Skips the wait between tries instead of sleeping through it.
      const sleep = () => pg.query("update newsletter_email_sends set next_attempt_at = now() where newsletter_id = $1 and status = 'queued'", [id]);
      expect(await runNewsletterSend(admin, id, { mailer, pauseMs: 0, sleep })).toMatchObject({ state: "done" });
      const tries = (to: string) => calls.filter((call) => call === to).length;
      expect([tries(fine), tries(bad), tries(flaky), tries(dead)]).toEqual([1, 1, 3, 4]);
      expect(await statsOf(id)).toMatchObject({ sent: 2, failed: 2 });

      const csv = await emailService.failuresCsv(member, id);
      expect(csv).toContain(`${bad},P2,,failed,No such address,1`);
      expect(csv).toContain(`${dead},P1,,failed,Busy,4`);
      expect(csv).not.toContain(fine);
    });

    it("pauses when the account is blocked, blames nobody, and carries on after Resume", async () => {
      const emails = Array.from({ length: 5 }, (_, i) => address(`q${i}`));
      const id = await startedSend(emails);
      const blocked = recorder(() => ({ ok: false, kind: "account", message: "Daily quota reached" }));
      expect(await runNewsletterSend(admin, id, { ...fast, mailer: blocked.mailer, batchSize: 2 })).toEqual({ state: "paused", sent: 0 });
      expect(blocked.calls).toHaveLength(2);
      expect(await reload(id)).toMatchObject({ status: "paused", last_error: "Daily quota reached" });
      expect(await statsOf(id)).toMatchObject({ failed: 0, remaining: 5 });

      await emailService.resumeSend(admin, await reload(id));
      await pg.query("update newsletter_email_sends set next_attempt_at = now() where newsletter_id = $1", [id]);
      const open = recorder();
      expect(await runNewsletterSend(admin, id, { ...fast, mailer: open.mailer })).toEqual({ state: "done", sent: 5 });
    });

    it("the cron job finishes a send whose worker ran out of time", async () => {
      const id = await startedSend(Array.from({ length: 4 }, (_, i) => address(`t${i}`)));
      expect(await runNewsletterSend(admin, id, { ...fast, budgetMs: 0 })).toMatchObject({ state: "out_of_time" });
      vi.stubEnv("NEWSLETTER_LIST_BATCH_PAUSE_MS", "0");
      expect((await resumeNewsletterSends(admin))[id]).toEqual({ state: "done", sent: 4 });
      expect((await readdir(outbox)).length).toBeGreaterThanOrEqual(4);
    });

    it("a machine in practice mode leaves a real send alone, and the other way round", async () => {
      const id = await startedSend([address("real")]);
      const { mailer, calls } = recorder();
      await pg.query("update newsletter_emails set simulated = false where id = $1", [id]);
      expect(await runNewsletterSend(admin, id, { ...fast, mailer })).toEqual({ state: "stopped", sent: 0 });
      await pg.query("update newsletter_emails set simulated = true where id = $1", [id]);
      vi.stubEnv("NEWSLETTER_LIST_DELIVERY", "live");
      expect(await runNewsletterSend(admin, id, { ...fast, mailer })).toEqual({ state: "stopped", sent: 0 });
      vi.stubEnv("NEWSLETTER_LIST_DELIVERY", "simulate");
      expect(calls).toEqual([]);
    });
  });

  describe("unsubscribing", () => {
    const tokenFor = async (newsletterId: string, email: string) =>
      (await admin.from("newsletter_email_sends").select("unsubscribe_token").eq("newsletter_id", newsletterId).eq("email", email).single()).data!.unsubscribe_token;

    it("is remembered in the queue, the next send and the next upload", async () => {
      const [stay, leave] = [address("stay"), address("leave")];
      const id = await startedSend([stay, leave]);
      const token = await tokenFor(id, leave);
      expect(await emailService.unsubscribeByToken(admin, token)).toBe(true);
      expect(await emailService.unsubscribeByToken(admin, token)).toBe(true);

      const first = recorder();
      await runNewsletterSend(admin, id, { ...fast, mailer: first.mailer });
      expect(first.calls).toEqual([stay]);
      expect(await statsOf(id)).toMatchObject({ sent: 1, skipped: 1, unsubscribed: 1 });

      const list = (await emailService.listLists(member, workspaceId)).find((item) => item.total === 2 && item.active === 1)!;
      const next = await draftFor(list.id);
      expect(await emailService.startSend(admin, next, userId, { version: next.content_version, recipients: 1 })).toBe(1);

      const upload = await emailService.checkImport(member, workspaceId, people(leave.toUpperCase()), null);
      expect(upload.rejected).toMatchObject([{ reason: "unsubscribed" }]);
    });

    it("one unsubscribe covers the website newsletter too, both ways", async () => {
      const [onSite, onList] = [address("site"), address("list")];
      const { error } = await admin
        .from("newsletter_subscribers")
        .insert([onSite, onList].map((email) => ({ email, workspace_id: workspaceId, status: "active" })));
      expect(error).toBeNull();

      await admin.from("newsletter_subscribers").update({ status: "unsubscribed" }).eq("email", onSite);
      const upload = await emailService.checkImport(member, workspaceId, people(onSite), null);
      expect(upload.rejected).toMatchObject([{ reason: "unsubscribed" }]);

      const id = await startedSend([onList]);
      expect(await emailService.unsubscribeByToken(admin, await tokenFor(id, onList))).toBeTruthy();
      const { data } = await admin.from("newsletter_subscribers").select("status").eq("email", onList).single();
      expect(data).toEqual({ status: "unsubscribed" });
    });

    it("ignores links that aren't real", async () => {
      expect(await emailService.unsubscribeByToken(admin, "nonsense")).toBe(false);
      expect(await emailService.unsubscribeByToken(admin, randomUUID())).toBe(false);
    });
  });

  describe("who can do what", () => {
    it("hides everything from people outside the workspace", async () => {
      const list = await makeList([address("private")]);
      const email = await draftFor(list.id);
      for (const table of ["newsletter_contacts", "newsletter_lists", "newsletter_emails", "newsletter_email_sends", "newsletter_list_stats", "newsletter_email_stats"]) {
        expect((await outsider.from(table).select("*").eq("workspace_id", workspaceId)).data ?? []).toEqual([]);
      }
      expect((await outsider.from("newsletter_emails").update({ subject: "x" }).eq("id", email.id).select("id")).data ?? []).toEqual([]);
    });

    it("doesn't let a signed-in browser skip the test, the queue or the unsubscribe list", async () => {
      const list = await makeList([address("rules")]);
      const email = await draftFor(list.id);
      expect((await member.from("newsletter_emails").update({ tested_version: 1 }).eq("id", email.id)).error).toBeTruthy();
      expect((await member.from("newsletter_emails").update({ status: "sent" }).eq("id", email.id)).error).toBeTruthy();
      expect((await member.from("newsletter_unsubscribes").insert({ workspace_id: workspaceId, email: "a@b.com" })).error).toBeTruthy();
      expect((await member.from("newsletter_email_sends").insert({ newsletter_id: email.id, workspace_id: workspaceId, email: "a@b.com" })).error).toBeTruthy();
      const start = { target_newsletter: email.id, target_user: userId, expected_version: 1, expected_recipients: 1, is_simulated: false };
      expect((await member.rpc("start_newsletter_email_send", start)).error).toBeTruthy();
    });
  });
});
