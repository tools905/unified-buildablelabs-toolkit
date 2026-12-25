"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, CircleCheck, Plus, Send, Trash2 } from "lucide-react";
import {
  deleteEmailAction,
  previewContactsAction,
  recipientCountAction,
  sendTestAction,
  startSendAction,
  updateEmailAction,
} from "@/app/tools/newsletter/email-actions";
import { ConfirmDialog } from "@/components/newsletter-email/confirm-dialog";
import { AddPeople } from "@/components/newsletter-email/add-people";
import { connectGmailUrl, GmailAccount } from "@/components/newsletter-email/gmail-account";
import { EmailPreview } from "@/components/newsletter-email/email-preview";
import { Field, Select } from "@/components/newsletter-email/fields";
import type { NewsletterEmail, NewsletterListStats, PreviewContact } from "@/components/newsletter-email/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  isWebUrl,
  MAX_READING_ITEMS,
  newsletterEmailProblems,
  PREVIEW_TEXT_MAX,
  SUBJECT_WARN_LENGTH,
  type NewsletterEmailContent,
  type ReadingItem,
} from "@/lib/validation/newsletter-email-schema";
import { EMAIL_DESIGNS, emailDesign, emailDesigns, type EmailDesignId } from "@/lib/utils/newsletter-email-designs";

type Values = NewsletterEmailContent & { list_id: string | null };

const AUTOSAVE_MS = 900;
const people = (value: number) => `${value.toLocaleString("en-US")} ${value === 1 ? "person" : "people"}`;

function editable(email: NewsletterEmail): Values {
  return {
    list_id: email.list_id,
    subject: email.subject,
    preview_text: email.preview_text,
    intro: email.intro,
    story_title: email.story_title,
    story_excerpt: email.story_excerpt,
    site_url: email.site_url,
    medium_url: email.medium_url,
    substack_url: email.substack_url,
    reading_items: email.reading_items,
    sign_off_name: email.sign_off_name,
    design: email.design,
    cover_url: email.cover_url,
    topic: email.topic,
    button_label: email.button_label,
  };
}

export function EmailComposer({
  email,
  lists,
  initialContacts,
  userEmail,
  reviewer,
  sender,
  gmailResult,
  earlierSend,
  inSeason,
  canDelete,
  simulated,
}: {
  email: NewsletterEmail;
  lists: NewsletterListStats[];
  initialContacts: PreviewContact[];
  userEmail: string;
  // Copied on every email, and the person who should see a test before the list does.
  reviewer: string | null;
  // The connected Gmail address, or null when there is none yet.
  sender: string | null;
  gmailResult?: string;
  // When this blog post was already emailed: to which list, and when.
  earlierSend: { list: string; when: string } | null;
  // The design whose festival it is, suggested when another one is chosen.
  inSeason: EmailDesignId | null;
  canDelete: boolean;
  simulated: boolean;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Values>(() => editable(email));
  const [savedText, setSavedText] = useState(() => JSON.stringify(editable(email)));
  const [version, setVersion] = useState(email.content_version);
  const [testedVersion, setTestedVersion] = useState(email.tested_simulated === simulated ? email.tested_version : null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [contacts, setContacts] = useState(initialContacts);
  const [contactId, setContactId] = useState(initialContacts[0]?.id ?? "");
  const [testTo, setTestTo] = useState(reviewer ?? userEmail);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, startTest] = useTransition();

  const [confirm, setConfirm] = useState<{ name: string; recipients: number; version: number } | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sending, startSending] = useTransition();
  const [askingToConnect, setAskingToConnect] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, startDelete] = useTransition();

  const text = JSON.stringify(values);
  const dirty = text !== savedText;
  const problems = newsletterEmailProblems(values);
  const tested = !dirty && testedVersion === version;
  const list = lists.find((item) => item.id === values.list_id);
  const firstName = contacts.find((contact) => contact.id === contactId)?.first_name ?? "";

  const latest = useRef({ values, dirty });
  useEffect(() => {
    latest.current = { values, dirty };
  });

  // Saves what is on screen and says which version that is, or null when it could not be saved.
  const save = useCallback(
    async (next: Values): Promise<number | null> => {
      try {
        const result = await updateEmailAction(email.id, next);
        if (!result.ok) {
          setSaveError(result.error);
          return null;
        }
        setSaveError(null);
        setSavedText(JSON.stringify(next));
        setVersion(result.data.content_version);
        return result.data.content_version;
      } catch {
        setSaveError("Not saved. Check your connection; the next edit tries again.");
        return null;
      }
    },
    [email.id],
  );

  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => void save(values), AUTOSAVE_MS);
    return () => clearTimeout(timer);
    // `text` stands for `values`, which is a new object on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, dirty, save]);

  // Leaving within the last second of typing: save on the way out, or warn if the tab is closing.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (latest.current.dirty) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      if (latest.current.dirty) void updateEmailAction(email.id, latest.current.values).catch(() => {});
    };
  }, [email.id]);

  function set<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    setTestResult(null);
    setSendError(null);
  }

  function fillGreeting() {
    const { greeting } = emailDesign(values.design);
    if (!greeting) return;
    setValues((current) => ({ ...current, ...greeting }));
    setTestResult(null);
    setSendError(null);
  }

  function setReading(index: number, change: Partial<ReadingItem>) {
    set("reading_items", values.reading_items.map((item, i) => (i === index ? { ...item, ...change } : item)));
  }

  async function chooseList(listId: string | null) {
    set("list_id", listId);
    const result = await previewContactsAction(listId);
    if (!result.ok) return;
    setContacts(result.data);
    setContactId(result.data[0]?.id ?? "");
  }

  // Off to Google and back to this page, with nothing typed here lost.
  async function connect() {
    if (dirty && (await save(values)) === null) {
      setAskingToConnect(false);
      return;
    }
    latest.current.dirty = false;
    window.location.assign(connectGmailUrl(email.id));
  }

  function sendTest() {
    if (!sender) {
      setAskingToConnect(true);
      return;
    }
    setTestResult(null);
    startTest(async () => {
      if (dirty && (await save(values)) === null) return;
      const result = await sendTestAction(email.id, testTo, firstName);
      if (result.ok) {
        if (result.data.counts) setTestedVersion(result.data.version);
        setTestResult({ ok: !result.data.failed, message: [`Test sent to ${result.data.to}.`, result.data.failed].filter(Boolean).join(" ") });
      } else setTestResult({ ok: false, message: result.error });
    });
  }

  function askToSend() {
    if (!sender) {
      setAskingToConnect(true);
      return;
    }
    if (!values.list_id) return;
    const listId = values.list_id;
    setSendError(null);
    startSending(async () => {
      const saved = dirty ? await save(values) : version;
      if (saved === null) return;
      const result = await recipientCountAction(listId);
      if (!result.ok) setSendError(result.error);
      else if (!result.data.recipients) setSendError("Nobody on this list can be emailed.");
      else setConfirm({ ...result.data, version: saved });
    });
  }

  function send() {
    if (!confirm) return;
    startSending(async () => {
      const result = await startSendAction(email.id, { version: confirm.version, recipients: confirm.recipients });
      setConfirm(null);
      if (result.ok) router.refresh();
      else setSendError(result.error);
    });
  }

  const { label: designLabel, greeting, edition } = emailDesign(values.design);
  const greetingUsed =
    !greeting || (values.subject === greeting.subject && values.preview_text === greeting.preview_text && values.intro === greeting.intro);
  const whyNotSend = problems[0] ?? (!list ? "Choose a list." : null);
  // Advice only: sending without a test is allowed.
  const untested = tested
    ? null
    : testedVersion === null
      ? `${reviewer ? `${reviewer} hasn't been sent a test of this email` : "No test of this email has been sent"}.`
      : `This email was edited after the last test${reviewer ? ` to ${reviewer}` : ""}.`;
  const linkNote = (url: string) =>
    url.trim() && !isWebUrl(url) ? { note: "Use the full address, starting with https://", noteTone: "error" as const } : {};

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/tools/newsletter/emails" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="h-4 w-4" />
          Email
        </Link>
        <div className="flex items-center gap-3">
          <p role="status" className={saveError ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
            {saveError ?? (dirty ? "Saving…" : "Saved")}
          </p>
          {canDelete ? (
            <Button type="button" variant="ghost" size="icon" aria-label="Delete draft" onClick={() => setConfirmingDelete(true)}>
              <Trash2 className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      </div>
      <h1 className="break-words text-2xl font-semibold tracking-tight">{values.subject || "New email"}</h1>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardContent className="space-y-4 pt-5">
              <Field
                label="Design"
                note={inSeason && inSeason !== values.design ? `It's the season for the ${emailDesigns[inSeason].label} design.` : undefined}
              >
                {(field) => (
                  <Select {...field} value={values.design} onChange={(e) => set("design", e.target.value as EmailDesignId)}>
                    {EMAIL_DESIGNS.map((id) => (
                      <option key={id} value={id}>
                        {emailDesigns[id].label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              {greeting && !greetingUsed ? (
                <div className="space-y-2">
                  <Button type="button" variant="outline" onClick={fillGreeting}>
                    Use the {designLabel} greeting
                  </Button>
                  <p className="text-xs text-muted-foreground">Replaces the subject line, preview text and personal intro below.</p>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-6 pt-5">
              <Field
                label="Subject line"
                noteTone={values.subject.length > SUBJECT_WARN_LENGTH ? "warning" : "quiet"}
                note={
                  values.subject.length > SUBJECT_WARN_LENGTH
                    ? `${values.subject.length} characters. Over ${SUBJECT_WARN_LENGTH}, phones may cut it off.`
                    : `${values.subject.length} of ${SUBJECT_WARN_LENGTH} characters`
                }
              >
                {(field) => <Input {...field} maxLength={200} value={values.subject} onChange={(e) => set("subject", e.target.value)} />}
              </Field>
              <Field label="Preview text" note={`${values.preview_text.length} of ${PREVIEW_TEXT_MAX} characters`}>
                {(field) => (
                  <Input {...field} maxLength={PREVIEW_TEXT_MAX} value={values.preview_text} onChange={(e) => set("preview_text", e.target.value)} />
                )}
              </Field>
              <Field label="Personal intro (optional)" note={'{{first_name}} becomes their name, or "there" when we don\'t have one.'}>
                {(field) => (
                  <Textarea
                    {...field}
                    maxLength={5000}
                    value={values.intro}
                    placeholder="Hi {{first_name}}, …"
                    onChange={(e) => set("intro", e.target.value)}
                  />
                )}
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Main story</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              {edition ? (
                <>
                  <Field label="Story picture (optional)" note={linkNote(values.cover_url).note ?? "A link to the picture. The blog's cover is filled in for you."} noteTone={linkNote(values.cover_url).noteTone}>
                    {(field) => <Input {...field} type="url" placeholder="https://" value={values.cover_url} onChange={(e) => set("cover_url", e.target.value)} />}
                  </Field>
                  <Field label="Topic (optional)" note="The small line above the headline, next to the author's name.">
                    {(field) => <Input {...field} maxLength={80} value={values.topic} onChange={(e) => set("topic", e.target.value)} />}
                  </Field>
                </>
              ) : null}
              <Field label={edition ? "Headline" : "Blog title"}>
                {(field) => <Input {...field} maxLength={300} value={values.story_title} onChange={(e) => set("story_title", e.target.value)} />}
              </Field>
              <Field label="Opening and summary" note="The first few lines of the post, then short points. Start a line with - to make it a bullet, and put ** around words to make them bold.">
                {(field) => (
                  <Textarea {...field} className="min-h-56" maxLength={20000} value={values.story_excerpt} onChange={(e) => set("story_excerpt", e.target.value)} />
                )}
              </Field>
              <Field label="Button text (optional)">
                {(field) => (
                  <Input {...field} maxLength={60} placeholder="Read the full post" value={values.button_label} onChange={(e) => set("button_label", e.target.value)} />
                )}
              </Field>
              <Field label="Site link" {...linkNote(values.site_url)}>
                {(field) => <Input {...field} type="url" placeholder="https://" value={values.site_url} onChange={(e) => set("site_url", e.target.value)} />}
              </Field>
              <Field label="Medium link (optional)" {...linkNote(values.medium_url)}>
                {(field) => <Input {...field} type="url" placeholder="https://" value={values.medium_url} onChange={(e) => set("medium_url", e.target.value)} />}
              </Field>
              <Field label="Substack link (optional)" {...linkNote(values.substack_url)}>
                {(field) => <Input {...field} type="url" placeholder="https://" value={values.substack_url} onChange={(e) => set("substack_url", e.target.value)} />}
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>What else we&apos;re reading (optional)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              {values.reading_items.map((item, index) => (
                <div key={index} className="flex items-end gap-2">
                  <div className="min-w-0 flex-1 space-y-4">
                    <Field label={`Item ${index + 1} description`}>
                      {(field) => <Input {...field} maxLength={300} value={item.description} onChange={(e) => setReading(index, { description: e.target.value })} />}
                    </Field>
                    <Field label={`Item ${index + 1} link`} {...linkNote(item.url)}>
                      {(field) => <Input {...field} type="url" placeholder="https://" value={item.url} onChange={(e) => setReading(index, { url: e.target.value })} />}
                    </Field>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove item ${index + 1}`}
                    onClick={() => set("reading_items", values.reading_items.filter((_, i) => i !== index))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              {values.reading_items.length < MAX_READING_ITEMS ? (
                <Button type="button" variant="outline" onClick={() => set("reading_items", [...values.reading_items, { description: "", url: "" }])}>
                  <Plus className="h-4 w-4" />
                  Add an item
                </Button>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5">
              <Field label={edition ? "Author" : "Sign-off name"} note={edition ? "Shown above the headline. The email signs off as The BuildableLabs Team." : "BuildableLabs goes on the line below."}>
                {(field) => <Input {...field} maxLength={100} value={values.sign_off_name} onChange={(e) => set("sign_off_name", e.target.value)} />}
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Test and send</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <Field
                label="Send to list"
                note={list ? `${people(list.active)} will get it.` : lists.length ? undefined : "No lists yet. Add people below to make one."}
              >
                {(field) => (
                  <Select {...field} value={values.list_id ?? ""} onChange={(e) => void chooseList(e.target.value || null)}>
                    <option value="">Choose a list</option>
                    {lists.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <details className="border border-border">
                <summary className="cursor-pointer px-4 py-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  Add people
                </summary>
                <div className="border-t border-border p-4">
                  <AddPeople lists={lists} defaultListId={values.list_id} onSaved={(id) => void chooseList(id)} />
                </div>
              </details>
              <GmailAccount sender={sender} result={gmailResult} onConnect={() => void connect()} />
              <Field label="Send the test to" note={`Put a comma between addresses, up to 5. Only they get the test.${reviewer ? ` A test is optional, but it's best to send ${reviewer} one first.` : ""}`}>
                {(field) => <Input {...field} inputMode="email" autoComplete="off" value={testTo} onChange={(e) => setTestTo(e.target.value)} />}
              </Field>
              <Button type="button" variant="outline" onClick={sendTest} disabled={testing}>
                {testing ? "Sending test…" : "Send test"}
              </Button>
              {testResult ? (
                <p role={testResult.ok ? "status" : "alert"} className={testResult.ok ? "flex items-center gap-2 text-sm" : "text-sm text-destructive"}>
                  {testResult.ok ? <CircleCheck className="h-4 w-4 shrink-0 text-emerald-400" /> : null}
                  {testResult.message}
                </p>
              ) : null}

              <div className="space-y-3 border-t border-border pt-6">
                <Button type="button" size="lg" onClick={askToSend} disabled={sender ? !!whyNotSend || sending : false} aria-describedby="send-note">
                  <Send className="h-4 w-4" />
                  {list ? `Send to ${people(list.active)}` : "Send"}
                </Button>
                <p id="send-note" className="text-sm text-muted-foreground">
                  {(sender ? whyNotSend : "Connect your Gmail account to send.") ??
                    (untested ? `${untested} You can still send it.` : reviewer ? `${reviewer} was sent a test of this version.` : "This version has been tested.")}
                </p>
                {earlierSend ? (
                  <p className="text-sm text-amber-400">
                    This post was already emailed to {earlierSend.list} on {earlierSend.when}. Anyone on both lists would get it again.
                  </p>
                ) : null}
                {sendError ? (
                  <p role="alert" className="text-sm text-destructive">
                    {sendError}
                  </p>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-4 xl:sticky xl:top-6">
          {contacts.length ? (
            <Field label="Preview as">
              {(field) => (
                <Select {...field} value={contactId} onChange={(e) => setContactId(e.target.value)}>
                  {contacts.map((contact) => (
                    <option key={contact.id} value={contact.id}>
                      {contact.first_name ? `${contact.first_name} (${contact.email})` : `${contact.email} (no first name)`}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : null}
          <EmailPreview contactEmail={reviewer} content={values} firstName={firstName} unsubscribeUrl="https://buildablelabs.com/unsubscribe-preview" />
        </div>
      </div>

      <ConfirmDialog
        open={!!confirm}
        title={confirm ? `Send '${values.subject}' to ${people(confirm.recipients)} on '${confirm.name}'?` : ""}
        confirmLabel="Send"
        busy={sending}
        onConfirm={send}
        onCancel={() => setConfirm(null)}
      >
        <p>{simulated ? "Practice mode: nothing will be delivered." : "Emails start going out straight away and can't be called back."}</p>
        {untested ? <p className="mt-2 break-words text-amber-400">{untested}</p> : null}
        {sender ? <p className="mt-2 break-words">From {sender}.</p> : null}
        {earlierSend ? (
          <p className="mt-2 text-amber-400">
            Already emailed to {earlierSend.list} on {earlierSend.when}.
          </p>
        ) : null}
        {reviewer ? <p className="mt-2 break-words">{reviewer} is in CC on every email, so everyone will see that address.</p> : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={askingToConnect}
        title="Connect your Gmail account first"
        confirmLabel="Connect Gmail"
        busy={false}
        onConfirm={() => void connect()}
        onCancel={() => setAskingToConnect(false)}
      >
        <p>Newsletters go out from your own address. Google will ask you to allow sending, and then you come back here.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirmingDelete}
        title="Delete this draft?"
        confirmLabel="Delete draft"
        destructive
        busy={deleting}
        onConfirm={() =>
          startDelete(async () => {
            // Nothing left to save on the way out.
            latest.current.dirty = false;
            const result = await deleteEmailAction(email.id);
            if (result && !result.ok) {
              setConfirmingDelete(false);
              setSaveError(result.error);
            }
          })
        }
        onCancel={() => setConfirmingDelete(false)}
      >
        <p>It can&apos;t be brought back.</p>
      </ConfirmDialog>
    </div>
  );
}
