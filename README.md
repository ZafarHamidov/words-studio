# Words Studio

English vocabulary flashcards with spaced repetition, SAT and common-word decks,
and all 570 academic words with dictionary example sentences.

## Live classroom with Supabase

[Open the classroom](https://zafarhamidov.github.io/words-studio/classroom/).
Create an account and choose **Teacher**, create a class, and share its class
code or joining link. Students choose **Student**, join the class, and practice
the same 570-word deck. Teachers can assign word ranges, see saved progress,
and export a class report. The dashboard refreshes every 20 seconds while open;
**Refresh** loads the latest results immediately.

Accounts and class records live in the separate `words-studio` Supabase project
(`mdxlfeuwixrismoydlgg`, Frankfurt). Students see their own practice records;
teachers see only classes they own. Learning progress uses two successful recalls
to mark a word as learned. This is self-reported practice, not an exam score.

Email/password signup works immediately. Email ownership confirmation is currently
disabled; no confirmation email or email password-reset flow is configured.
Signed-in users can change their password from their account panel. A class code
is needed to access a teacher's class. Teacher/student roles are fixed at signup.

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

`docker-compose.yml` uses one public `web` service on internal port **8080**.
The image runs as non-root user `app` and serves Flask through Gunicorn. It follows
the [student deployment guide](https://deploy.tlfedu.tech/guides/students/deploys.md)
and [Docker contract](https://deploy.tlfedu.tech/guides/docker/agents.md).

After the GitHub account joins `leaders-tech`, transfer this repository to that
organization and push the latest commit. In the project's **Secrets** page at
<https://deploy.tlfedu.tech/my/projects>, set `ADMIN_PASSWORD` to a unique password
of at least 12 characters, then select **Redeploy now**. Sign in to the published
app as **admin** using that password. Never commit the password.

SQLite lives at `/data/app.sqlite3` in the `sqlite_data` named volume, so progress
is shared across devices and survives container replacement. The first start
loads all 570 academic cards with examples. Use **Settings → Import Progress** to
restore a browser or local Flask backup; the server first saves a recovery copy
under `/data/backups`. **Export Progress** downloads the same portable format.

`GET /api/health` is a public health check; the app and study APIs require login.
The **Verify hosted container** workflow builds the actual Linux image, checks
its non-root user and health, and verifies that saved data survives replacing
the container. Local application checks run with `python scripts/test_hosted.py`.
Local Docker needs `DB_PATH=/data/app.sqlite3` and `ADMIN_PASSWORD` passed as
ordinary runtime environment variables; TLF PaaS supplies them from its settings
and secrets automatically.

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
