# Emailing a blog post to a list

1. **Newsletter** page, **Import client list** (or the *Client lists* section): add people one at a time or from a sheet (`.csv` or `.xlsx`). It finds the email and name columns by itself, whatever they are called and whichever tab they are on, and ignores the rest.
2. Open a published post and press **Send**. The email is filled in from the post and can be edited.
3. Choose the list. More people can be added here too.
4. Not connected yet? The page asks for a **Gmail** account first. Newsletters go out from that address.
5. Send a test to the person in CC and wait for their OK, then send to the list. The test is optional: without one for
   the current version, the page says so and asks again before sending.

Drafts, progress and history: `/tools/newsletter/emails` ("Email"), with the folders Drafts, Outbox and Sent. It also
lists the emails to website subscribers. `/tools/newsletter/sends` now redirects there.

A new email holds the first 4 or 5 lines of the post and a few summary points, never the whole post. The points are
written by the AI provider when `OPENROUTER_API_KEY` or `DEEPSEEK_API_KEY` is set
(`lib/services/newsletter-summary-service.ts`). Without one, they are the post's section headings, to be reworded.

The Medium and Substack links come from the post's Cross-post history (the newest link saved for each). Pressing Send
again fills in any that are still blank in the draft.

This is separate from the envelope icon, which emails a post to people who signed up on the website
(`newsletter-send-service.ts`, through Resend). One unsubscribe covers both (triggers in migration 20261225060000).

## Designs

The Design box in the editor offers Classic, Christmas and New Year (`lib/utils/newsletter-email-designs.ts`). In season
the page suggests one, but never picks it. "Use the … greeting" replaces the subject, preview text and intro, only when
pressed. Changing the design counts as an edit, so the page says the new version is untested.

Christmas is a magazine-style email ("The BuildableLabs Times"): masthead, story picture, topic and headline, snow down both
sides and a greeting at the end. It goes out under that name, still from the sender's own address. Its pictures are
`public/email/christmas-2026-*`, made from an outside video, so `scripts/email-art` doesn't redraw them. The older
`christmas-banner` and `christmas-footer` stay for emails already sent.

The moving banner is a GIF, because mail apps don't reliably run website animation. Its first frame is complete, for apps that
don't play GIFs, and people who asked for less motion get a still picture where their app supports it.

The pictures are in `public/email` and load from the live site. **Never rename or delete one**: emails already sent
still use it. To redraw them, edit `scripts/email-art/scenes.html` and run `scripts/email-art/build.sh`. To add a
festival, draw a scene and add an entry to the designs file; the database needs no change.

## Practice mode and live mode

Real email goes out only when `NEWSLETTER_LIST_DELIVERY=live`. With anything else, "sent" messages are written as
JSON files to `NEWSLETTER_LIST_OUTBOX_DIR` (default: a folder in the system temp directory), connecting Gmail is
only pretended, and every page says "Practice mode". Never set `live` in a local `.env`.

A send belongs to the mode it was started in. A practice-mode machine connected to the live database leaves
real sends alone, and a practice test doesn't count for a live send.

| Variable | Needed for live | Meaning |
|---|---|---|
| `NEWSLETTER_LIST_DELIVERY` | yes | `live` or `simulate` |
| `NEWSLETTER_LIST_CC` | yes | one address, in CC on every email; should get the test first |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | yes | the Google app Talent Bank uses. Changing the secret means everyone connects again |
| `NEXT_PUBLIC_APP_URL` | yes | unsubscribe links and Google's way back are built from it |
| `NEWSLETTER_SITE_URL`, `NEWSLETTER_POST_PATH` | no | where the link to the post goes (shared with the website newsletter) |
| `NEWSLETTER_LIST_BATCH_SIZE` | no (5) | emails sent at the same time |
| `NEWSLETTER_LIST_BATCH_PAUSE_MS` | no (5500) | pause between batches |

## Gmail

Each person connects their own account (`newsletter_senders`). The permission only allows sending, not reading.
Google's limits (checked 2026-12-24): about 60 emails a minute through the API, which the defaults stay under,
and about 2,000 emails a day per paid Workspace account, shared with that person's normal email. When the
daily limit is hit the send pauses; press Resume the next day.

Bounces arrive as ordinary emails in the sender's inbox. The toolkit doesn't see them, and it doesn't count opens
or clicks.

## The person in CC

Replies to every email go to this person too (`Reply-To`), and so does the envelope icon in the Christmas design.
A test can go to up to 5 addresses at once; it counts as tested once this person gets it.

`NEWSLETTER_LIST_CC` is copied on every email, where the recipient can see it. Tests go to one address with nobody
copied, and only a test sent to `NEWSLETTER_LIST_CC` counts as this version being tested. Nothing records their OK; ask them for it.

- They get one email per person on the list.
- Their copy carries the recipient's own unsubscribe link. **If they click it, or use their mail app's unsubscribe
  button, that recipient is unsubscribed.**

## How a send works

1. `start_newsletter_email_send()` checks, under a lock, that the email hasn't changed and the list is still the
   size that was confirmed. It adds one `newsletter_email_sends` row per person, leaving out anyone unsubscribed.
2. `runNewsletterSend()` claims small batches with `claim_newsletter_email_sends()`, which hands each row to one
   worker and drops anyone who has unsubscribed since. A run lasts up to 45 seconds.
3. The `toolkit-newsletter-list-send` cron job starts the next run every minute until all rows are settled.

**No double emails.** There is one row per issue and address (unique in the database). Gmail can't recognise a
repeated request, so when it's unclear whether an email went out (a dropped connection, a Gmail error, a worker
that died) the row is marked failed with "may or may not have arrived" and never retried.

**Failures.** Problems that certainly happened before sending are retried 3 times (after 5 s, 30 s, 2 min). If
Google refuses the account itself (access withdrawn, daily limit) the send pauses, nobody is marked failed, and
the page shows Resume.

**Unsubscribing.** The link opens `/unsubscribe/<token>`, which unsubscribes with no second click. The page
does this with a POST from the browser, because mail scanners open every link and must not unsubscribe people.
Mail apps' own button posts to `/api/newsletter/unsubscribe/<token>`.

## Trying it locally

Needs Docker. This never touches the hosted project.

```bash
./scripts/local-supabase.sh        # prints the commands to load its settings
npx vitest run                     # includes tests/integration once those settings are loaded
./scripts/local-supabase.sh stop   # deletes the local database
```

In practice mode, addresses starting `fail-permanent` or `fail-temporary` fail that way.

## Going live

1. Apply `20261225060000_newsletter_list_emails.sql`, then `20261225120000_newsletter_email_designs.sql`, `20261225160000_newsletter_email_story_details.sql` and `20261225180000_newsletter_test_optional.sql`, to the hosted project before deploying. `toolkit_app_url` and `toolkit_cron_secret` must
   be in Supabase Vault (the other cron jobs already use them).
2. In the Google Cloud project from `docs/GMAIL_SETUP.md`:
   - **Data Access**: add the scope `.../auth/gmail.send`.
   - **Clients**: add the redirect address `https://<app>/teams/api/newsletter/gmail/callback`.
3. In Vercel, Production only: set `NEWSLETTER_LIST_CC`, check that `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`
   are there, and set `NEWSLETTER_LIST_DELIVERY=live` last. Redeploy.
4. Send to a small list of our own addresses first.
