# Words

A shared vocabulary classroom for students and English teachers, built around
all 570 Academic Word List words with dictionary example sentences. Students
practice and revisit words; teachers follow class and individual progress.

## Live classroom with Supabase

[Explore the interactive design demo](https://words.tlfedu.tech/demo/)
without an account. Switch between Student and Teacher, practice the real deck,
create classes, manage assignments, and view reports using fictional records.
The demo has its own browser-only storage and makes no Supabase requests. **Reset
demo** restores the sample classroom without touching real accounts or progress.

[Open the school-hosted classroom](https://words.tlfedu.tech/)
or the [GitHub Pages classroom](https://zafarhamidov.github.io/words-studio/classroom/).
Signup selects **Student** by default. Students enter their teacher's class code
or follow a joining link to start. Teachers choose **Teacher**, create a class,
and share its code or joining link. Both use the same 570-word deck.
If a teacher opens a student invitation, Words explains which account is needed
and clears the unused invitation so it cannot carry over to another sign-in.

Teachers can create, edit, archive, and restore assignments; open any student's
row to see their practiced words; change the class goal; replace joining codes;
and export a class report. Archiving assignments preserves practice records.
The roster supports name, progress, weekly-practice, and last-practice sorting,
plus sorting by due reviews and a Not started filter. Individual student details include assignment progress
and searchable practiced words. Assignment forms preview their selected words.
Teachers can add plain-text instructions of up to 1,200 characters. Students see
a note preview on each assignment and the full instructions when opening its words.
Opening a definition from an assignment provides a return button to its instructions.
Assignment creation and edits share one owner-checked database function; each
form keeps a stable write ID so a lost response can be retried without duplicates.
If the write succeeds but the following refresh fails, a notice confirms that the
assignment was saved and offers the normal Refresh action.
Older assignment-editing clients preserve these instructions.
Teachers can open **Student progress** on an assignment to see completed,
in-practice, unstarted, and due-review counts for that word range. Search and
filter the student list, open a learner's full history, or download a full-class
assignment report. The report refreshes on demand and remains available for
archived assignments. Student details recalculate their main totals from the
latest saved word records; late responses cannot overwrite a reopened view.
Assignment lists support title/instruction searches, word numbers or ranges,
overdue filtering for teachers, and due-date or newest-first ordering.
Class creation and settings also share a retry-safe save function. Retrying
preserves the class ID, joining code, archive state, and existing progress.
**Class settings → Archive class** pauses new joins and reviews while retaining
read access to the history. The teacher can restore the class and its existing code.
Students can filter the deck by Not started, In practice, Learned, or Due for
review. Study sessions can contain 5, 10, or 20 words, with individual-word practice,
pronunciation, a remembered/revisit recap, and a repeat-missed-words action. Space
reveals a meaning; 1 selects Review again and 2 selects Remembered. Each answer
is saved individually, including safe retries after connection failures.
Mixed practice takes due reviews from the entire class deck before adding new
words from the earliest unfinished assignment. Overdue assignments remain in
focus. **Practice options** also offers due-only and new-word-only sessions;
suggestions stop when no words are ready and show the next review time. Choosing
a specific word or assignment still allows deliberate early revision. Student
assignment cards show word-level progress and separate completed work.
Deck search accepts words, meanings, exact numbers such as `#120`, and ranges
such as `120–135`.
The meaning quiz offers four definitions, immediate feedback, and an explicit
save-and-continue step. Its correct and missed choices use the same practice
progress system; it is not an exam. The four-week practice calendar and weekly
charts use Europe/Berlin school dates, including daylight-saving transitions.
Dictionary sentences are shown with their own source definition and part of
speech, keeping alternate meanings distinct from the original word-list hint.
Both roles can update their display name, change a password, and open
**How Words works** from their account panel. The dashboard refreshes every
20 seconds; **Refresh** loads the latest results immediately.
During practice, every answer is saved immediately; the dashboard summary
refreshes once at the end or when the session closes. A summary refresh failure
does not turn a confirmed answer into a failed save.
Password fields include Show/Hide controls; account password changes require
matching confirmation and verification of the current password.
**Your account → Delete account** permanently removes the signed-in account,
profile, memberships, and practice records after a current-password check and
typing `DELETE`. Teachers are also warned that every class they own, its
assignments, and students' progress in those classes will be removed; students'
accounts and unrelated classes remain. The database requires password
authentication within the last five minutes and accepts no target user ID.
Deleting the account removes its refresh sessions; old access tokens have no
remaining profile or class membership with which to access classroom records.

Reports include per-student weekly goals and a dated CSV with class context.
Teachers can see due-review counts in the roster and class report. Students can
use **Your account → Download my progress** for a spreadsheet of all 570 words,
their own review counts, and their current class progress. It is a readable
report, not a restorable account backup.
CSV files include fixed last-practice dates, a UTF-8 marker for names in Excel,
and protection against names being interpreted as spreadsheet formulas.
The footer links to help, a plain-language explanation of account data, and the
demo. Browser pronunciation depends on the device's available speech voices.

Accounts and class records live in the separate `words-studio` Supabase project
(`mdxlfeuwixrismoydlgg`, Frankfurt). Students see their own practice records;
teachers see only classes they own. Learning progress uses two successful recalls
to mark a word as learned. This is self-reported practice, not an exam score.

New accounts must confirm their email address before signing in. Confirmation
and password-reset emails are sent by **Words <zvodimah@gmail.com>** through
Gmail SMTP. The confirmation screen supports resending; **Forgot password?**
sends a reset link that opens matching new-password fields. Existing confirmed
accounts keep their access and classroom progress. Signed-in users can also
change their password from their account panel. Teacher/student roles are fixed
at signup.
The recovery callback requires an Auth recovery event or a recent email-authenticated
session verified by the SDK. A normal password session plus the callback URL alone
shows the reset-link request form. Reloading a recent verified email session keeps
the new-password form available.

Supabase Auth has `mailer_autoconfirm=false`, and the public classroom config has
`emailDeliveryReady=true`. The active confirmation/recovery templates are
versioned in `supabase/auth-email-templates.json`. Each deployed classroom URL and
its exact `?auth=recovery` variant are included in Supabase's redirect allowlist.
The Gmail app password is stored only in Supabase's private SMTP settings; it
must never be added to this repository. A new deployment domain must be added to
the redirect allowlist before its email links can be used.

The versioned database setup is in `supabase/migrations/`. Table permissions and
row-level security protect read access; authorized database functions perform
class, assignment, and review changes. `classroom/config.js` contains only the
public browser key. Never put a secret/service-role key into this file or Pages.
Daily activity is maintained in the same transaction as each new review, behind
the scoped dashboard function. Duplicate review IDs do not increment its totals.
Activity charts and streaks read daily summaries; difficult-word reports use
bounded word-progress counters. Raw review history remains intact.
The dashboard aggregates weekly words, streaks, and assignment completion in
sets, using covering and learned-word indexes instead of repeated per-student
history queries. `classroom/study-model.js` holds the pure study-planning and
word-search rules; `classroom/report-model.js` owns reporting, assignment search,
and safe CSV formatting. Assignment reports use one scoped aggregate over word
progress, without scanning raw review history or issuing a request per student.
Classroom styling is owned by `classroom/base.css`,
`cloud.css`, and `design.css`; it no longer depends on the older prototype's CSS.
For another Supabase project, apply the migrations, update this public config,
and configure the Auth site/redirect URL to the new `/classroom/` address.
See [Supabase password authentication](https://supabase.com/docs/guides/auth/passwords)
and [row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security).

The original browser-local app and the fictional design preview remain separate
from these cloud accounts. Existing local progress is not automatically imported
into a classroom account.

## Classroom design preview

[Open the separate teacher design preview](https://zafarhamidov.github.io/words-studio/teacher-preview/).
It explores class progress through the 570-word deck, individual student details,
weekly goals, assignments, difficult words, and a linked student practice view.
The classroom records are fictional; the preview stores its own local demo state.
See `design/teacher-preview/README.md` for reference products and verification.

## TLF PaaS edition

The school deployment source is
[leaders-tech/words](https://github.com/leaders-tech/words).
The personal repository keeps the existing GitHub Pages address available.
Push the same tested commit to both `origin` and `tlf` when releasing.

The Docker image serves the real Supabase classroom at `/classroom/` and redirects
`/` there. It follows the school's single-web-service contract on port **8080**,
runs as a non-root user, and has a public `/api/health` endpoint. Accounts and
progress are stored in Supabase, so it needs no local database volume or shared
admin password. Only public frontend files are copied into the runtime image.
The `Verify hosted container` workflow checks the exact Linux image and verifies
that private paths are unavailable.
The classroom build keeps all 570 card positions and paired dictionary examples,
while omitting unused dictionary fields from the classroom bundle. Text assets
are compressed during the build and served with normal type, HEAD, conditional
request, and content-negotiation behavior. Fonts and their licenses are bundled
locally. The original source word data and browser-local edition remain available.

Open [school deployments](https://deploy.tlfedu.tech/my/projects) for build logs
and the assigned HTTPS address. Add any new address to Supabase's Auth redirect
allowlist before using email links there.

## GitHub Pages edition

The Pages edition runs entirely in the browser and saves cards, notes, and review
history in IndexedDB. Each browser/device has its own progress. Use **Settings →
Export Progress / Import Progress** to back it up or transfer it. Clearing site
data removes progress unless you have a backup.

New dictionary lookups use the free [Dictionary API](https://dictionaryapi.dev/).
The academic deck includes previously fetched examples from that API and
Cambridge Dictionary, with source URLs stored alongside the definitions. Server
dictionary tabs are available in the Flask edition.

Build the site with Node.js 22+ and Python:

```sh
npm ci
python scripts/build_pages.py
python -m http.server 8000
```

Open `http://localhost:8000/_site/`. Pushes to `main` publish `_site` through the
GitHub Pages workflow. Configure repository Pages settings to use GitHub Actions.
Each publishing attempt uses a unique artifact name, waits for that exact upload,
and retries a failed publish once after a short metadata-settling delay. Rerunning
a job therefore does not collide with an earlier attempt's upload.

## Local Flask edition

```sh
python -m pip install -r requirements.txt
python app.py
```

The Flask edition stores progress in the local `words.db` database. To transfer
that progress to the Pages edition, run:

```sh
python scripts/build_pages.py --export-progress
```

Import `output/private/words-studio-progress.json` using the website's Settings.
The database, exported progress, backups, PDFs, and local credentials are excluded
from Git and from the published site.

## Browser verification

The classroom design is defined in `classroom/design.css`, with warm paper
surfaces and forest-green navigation. Run `npm ci`, `npx playwright install chromium webkit`,
`python scripts/build_pages.py`, and `npx playwright test` for isolated desktop and
mobile checks. These tests use synthetic browser fixtures and never write real
accounts or progress. Screenshots are saved to `output/design/` and checked by the
**Verify classroom design** workflow.
The suite includes automated WCAG AA checks for representative screens, mobile
navigation and focus behavior, text enlarged to 200%, and WebKit phone checks.
Run `python -m unittest discover -s tests -p 'test_*.py'` for public server and
safe build-output checks, and `node --test tests/study-model.test.cjs tests/report-model.test.cjs` for study
planning and word search. `scripts/test_classroom_api.py` exercises the real
Supabase access rules with explicitly marked, temporary test accounts; clean up
those exact accounts after testing.

With Playwright installed, run a local static server and:

```sh
node scripts/test_pages.cjs /path/to/node_modules/playwright http://localhost:8000/_site/
```

The browser check covers persistence after reload, two simultaneous tabs,
card/deck editing, review scheduling, backups, dictionary lookup, and mobile layout.

The real classroom checks use synthetic accounts against the configured Supabase
project: `python scripts/test_classroom_api.py --confirmed-fixtures`, then
`node scripts/test_classroom.cjs /path/to/node_modules/playwright http://localhost:8000/_site/classroom/`.
Credentials are written only to ignored `.env.classroom-test`; test account IDs
are recorded in `.tmp/supabase_ops/test-actors.json`. Delete those exact synthetic
accounts through Supabase Auth after verification to remove their test classes
and progress. The fixture mode requires `SUPABASE_SERVICE_ROLE_KEY` in the test
process environment; it creates preconfirmed synthetic accounts without sending
email to their example.com addresses. Never expose this key in browser code or
commit it. Email delivery and confirmation links must be checked separately with
an inbox you control. `--reuse` on the API check reuses an existing test session.
Run `python scripts/test_account_deletion.py` with that private environment
variable and `SUPABASE_ACCESS_TOKEN` (for read-only database verification) to
verify student/teacher deletion, cascade boundaries, stale-session
access, and rejection of recovery-only authentication. This test automatically
cleans up its exact disposable accounts and never sends email.
