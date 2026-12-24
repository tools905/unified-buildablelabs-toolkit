# Gmail tracking for Talent Bank: one-time setup

Newsletters to an uploaded list use the same Google app with a separate, send-only connection. The two extra
steps are in `docs/NEWSLETTER_EMAILS.md`.

About 10 minutes. Do it signed in to Google as **aditi@buildablelabs.com**. Because the app is marked
*Internal*, only @buildablelabs.com accounts can use it and Google doesn't need to review it.

What it allows: Talent Bank **reads** mail to and from candidates (this month and the two before) and
shows it on each candidate's journey, and it **puts ready drafts** in your Gmail: the follow-up emails go
in as replies inside the candidate's thread. You send them yourself from Gmail. The tool never sends or
deletes anything (Google's name for the draft permission is "manage drafts and send emails"; the tool
only uses the drafts part).

## 1. Make a Google Cloud project

1. Open <https://console.cloud.google.com>.
2. At the top, click the project picker → **New project**. Name it `Team Connect`, then **Create**.
3. Make sure `Team Connect` is selected in the project picker.

## 2. Turn on the Gmail API

1. Open <https://console.cloud.google.com/apis/library/gmail.googleapis.com>.
2. Click **Enable**.

## 3. Set up the sign-in screen

1. Open <https://console.cloud.google.com/auth/overview> → **Get started**.
2. App name: `BuildableLabs Team Connect`. User support email: aditi@buildablelabs.com. **Next**.
3. Audience: **Internal**. **Next**.
4. Contact email: aditi@buildablelabs.com. **Next**, tick the agreement, **Create**.
5. Go to **Data Access** → **Add or remove scopes**. Search for `gmail`, tick
   `.../auth/gmail.readonly` and `.../auth/gmail.compose`, then **Update** → **Save**.

## 4. Create the sign-in client

1. Go to **Clients** → **Create client**.
2. Application type: **Web application**. Name: `Team Connect`.
3. Under **Authorised redirect URIs**, click **Add URI** and paste the redirect address shown in
   Team Connect → Talent Bank → **Emails** (it looks like
   `https://www.buildablelabs.com/teams/api/talent/gmail/callback`).
4. Click **Create**. Copy the **Client ID** and the **Client secret**.

## 5. Add them to Vercel

1. Open the Team Connect project on Vercel → **Settings** → **Environment Variables**.
2. Add `GOOGLE_CLIENT_ID` = the Client ID (Production).
3. Add `GOOGLE_CLIENT_SECRET` = the Client secret (Production).
4. Go to **Deployments**, open the latest one → **⋯** → **Redeploy**.

## 6. Connect

In Team Connect → Talent Bank → **Emails** → **Connect Gmail**. Pick aditi@buildablelabs.com and
click **Allow**. You're sent back to Talent Bank with "Gmail connected".

From then on, opening a candidate checks Gmail for their mail, and the assessment's *sent* and
*came back* marks fill in by themselves. Disconnect any time from the same place.
