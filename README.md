# Words

English vocabulary flashcards with spaced repetition, SAT and common-word decks,
and all 570 academic words with dictionary example sentences.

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

Teachers can create, edit, archive, and restore assignments; open any student's
row to see their practiced words; change the class goal; replace joining codes;
and export a class report. Archiving assignments preserves practice records.
Students can filter the deck by Not started, In practice, Learned, or Due for
review. Study sessions can contain 5, 10, or 20 words, with individual-word practice,
pronunciation, a remembered/revisit recap, and a repeat-missed-words action. Space
reveals a meaning; 1 selects Review again and 2 selects Remembered. Each answer
is saved individually, including safe retries after connection failures.
Both roles can update their display name, change a password, and open
**How Words works** from their account panel. The dashboard refreshes every
20 seconds; **Refresh** loads the latest results immediately.

Reports include per-student weekly goals and a dated CSV with class context.
The footer links to help, a plain-language explanation of account data, and the
demo. Browser pronunciation depends on the device's available speech voices.

Accounts and class records live in the separate `words-studio` Supabase project
(`mdxlfeuwixrismoydlgg`, Frankfurt). Students see their own practice records;
teachers see only classes they own. Learning progress uses two successful recalls
to mark a word as learned. This is self-reported practice, not an exam score.

Email/password signup currently works immediately while a separate email sender
is being set up. The app now supports confirmation resend, email reset requests,
and the recovery link screen with matching-password validation. Until a verified
SMTP sender is connected, requests clearly explain that email delivery is not
available. Signed-in users can change their password from their account panel.
Teacher/student roles are fixed at signup.

After connecting a verified SMTP sender in Supabase Auth, set
`mailer_autoconfirm=false` and `classroom/config.js`'s `emailDeliveryReady=true`.
The confirmation/recovery email templates are prepared in
`supabase/auth-email-templates.json`. Include each deployed classroom URL and its
exact `?auth=recovery` variant in Supabase's redirect allowlist. Publish the
browser configuration after switching email delivery on. SMTP credentials belong
only in Supabase's private settings.

The versioned database setup is in `supabase/migrations/`. Table permissions and
row-level security protect read access; authorized database functions perform
class, assignment, and review changes. `classroom/config.js` contains only the
public browser key. Never put a secret/service-role key into this file or Pages.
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
surfaces and forest-green navigation. Run `npm ci`, `npx playwright install chromium`,
`python scripts/build_pages.py`, and `npx playwright test` for isolated desktop and
mobile checks. These tests use synthetic browser fixtures and never write real
accounts or progress. Screenshots are saved to `output/design/` and checked by the
**Verify classroom design** workflow.

With Playwright installed, run a local static server and:

```sh
node scripts/test_pages.cjs /path/to/node_modules/playwright http://localhost:8000/_site/
```

The browser check covers persistence after reload, two simultaneous tabs,
card/deck editing, review scheduling, backups, dictionary lookup, and mobile layout.

The real classroom checks use synthetic accounts against the configured Supabase
project: `python scripts/test_classroom_api.py`, then
`node scripts/test_classroom.cjs /path/to/node_modules/playwright http://localhost:8000/_site/classroom/`.
Credentials are written only to ignored `.env.classroom-test`; test account IDs
are recorded in `.tmp/supabase_ops/test-actors.json`. Delete those exact synthetic
accounts through Supabase Auth after verification to remove their test classes
and progress. `--reuse` on the API check reuses an existing test session.
