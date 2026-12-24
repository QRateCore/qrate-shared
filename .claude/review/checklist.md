# QRate Review Checklist — the living practices file

> Read by the `qrate-reviewer` subagent on EVERY review. This is where good practices
> accumulate: when a finding recurs (same `trap` slug twice in `findings.jsonl`), it is
> promoted into a numbered check here (or into `.claude/rules/` if it governs authoring,
> not just review). Keep each check one line of "what to look for" + one line of "why".
> Delete checks that stop being true — a stale check is noise that trains reviewers to skim.

## How to use

Run only the sections whose trigger matches the diff. For each triggered check, the review
output must say PASS / FAIL / N/A — never silently skip a triggered check.

---

## A. Every change (always triggered)

- **A1 Secrets / infra identifiers.** No hardcoded Lambda URLs, `execute-api` / `cloudfront.net`
  hosts, Cognito pool/client IDs, `AKIA*`, `sk-ant-*`, literal `password=`/`token=`, real
  resource UUIDs as defaults. *Why: git history is permanent (`.claude/rules/secret-scan.md`).*
- **A2 Tests exist and were run.** New behaviour has a test; the builder's "tests pass" claim is
  verified. No `test.skip`, `it.skip`, `xit`, `@pytest.mark.skip`. Targeted runs are for finding bugs;
  the PASS itself needs the whole suite green (A6). *Why: CI red burns a deploy cycle; skips are banned.*
- **A3 Piped exit codes.** No `cmd | tail -N && git push` / `pytest | tail` gating anything.
  *Why: `tail`'s exit code masks the test failure (memory `pipe_tail_masks_test_failure`).*
- **A4 Does the diff match the stated intent?** Unrelated hunks, stray debug code, files from a
  parallel session swept into the commit (shared git index). *Why: concurrent agents share one index.*
- **A5 Error paths.** Swallowed exceptions, `catch {}` / bare `except:`, best-effort helpers whose
  failure is only `console.warn`-ed on a path that matters.
- **A5q A lost best-effort hand-off has a retry path or an alarm, not just a log line** (2026-12-10, Avi;
  `silent-best-effort`, recurring; from core e1b6c875 / 53f81956, the Uber→Clover review). A best-effort
  enqueue, dispatch, relay or webhook call that the diff adds (or newly relies on), whose loss leaves
  cross-system state stranded — an order never pushed to the POS, a POS ticket left for a cancelled order, a
  payment or refund never relayed — must have a **retry path** (a sweep that finds the stranded rows, or a
  raise so the queue redelivers) or an **EMF metric with an alarm**. An `ERROR`/`WARN` log line alone ⇒
  **P3**. Also check the redelivery really retries: a raise AFTER the state change committed (the retry then
  finds nothing to do) is not a retry path. **Trigger:**
  `git diff <base>..HEAD -- . ':!*tests*' ':!*test_*' | grep -nE "^\+.*(_log\(['\"](ERROR|WARN)|logger\.(error|warning|exception)|console\.(error|warn)|print\(f?['\"](ERROR|WARN))"`
  and read each hit: is it the failure branch of a send/enqueue/relay? If so, name the sweep or the alarm.
  *Why: e1b6c875 `_dispatch_pos` (`ubereats_processor.py:513`) only logged `pos_dispatch_failed` for both
  `push_order` (the Uber order never reached Clover) and `cancel_order` (the ticket stayed on Clover for food
  nobody collects); two review passes each found one of them.*
- **A6 The WHOLE suite is green — not just the touched files** (2026-11-12, Avi: "the reviewer should be
  checking that all tests are always green"). Before PASS, all four hold (reviewer procedure step 6):
  (a) the repo's FULL unit/CI suite + typecheck — the same commands its pipeline CI stage runs (owner
  `npx turbo run typecheck test --filter=@qrate/owner` [+ owner-mobile] or `npx vitest run` from the
  workspace root; core `./scripts/test-backend.sh` / `cd backend && pytest`) — was run by the reviewer,
  or by the builder with the exact command + full summary output at the reviewed HEAD; never through
  `| tail`. (b) **Any red test is P1 BLOCK, whether or not this diff caused it** — the only exception is
  a diff whose purpose is fixing those reds and that leaves the suite strictly greener (before/after
  counts), and a timing-budget red that passes when rerun alone (A6t). (c) The latest E2E-Dev run that ACTUALLY ran (`list-action-executions --pipeline-name
  qrate-cicd-<repo>-dev`; logs `/aws/codebuild/qrate-cicd-<repo>-deploy`, stream `e2e-dev/<build-id>`,
  `--profile qrate-breakglass`) is green — owner/admin/waiter E2E is nightly-only (`RUN_E2E`), so a green
  push run is SKIPPED, not passed. Red E2E is P1 BLOCK unless this diff fixes those reds, or the builder
  shows an in-flight fix for them AND this diff touches none of the failing specs' surfaces. A commit that
  fixes reds is never blocked by those same reds (deadlock escape). (d) Every E2E spec the diff adds or
  edits has RUN green — evidenced per the saved-transcript rule below; `--list` is not evidence, and a
  `describe.serial` whose earlier test failed reports the new ones as "did not run". **Post-deploy-only
  specs** (2026-11-13, Avi; `new-e2e-spec-never-run`, recurring): an added or edited spec that can only
  run once the change is on dev is still NOT RUN and still blocks — there is no sign-off exception (Avi
  chose strict). Run it first against a local build or with its reads route-mocked. Any dev run cited as
  evidence is reported FILE BY FILE, and a test that ended through a `pending-backend` /
  annotate-and-return escape counts as NOT RUN, not as passed. **Saved pass transcript** (2026-11-16,
  Avi; trap `new-e2e-spec-never-run`): for every new or edited E2E spec the brief cites a saved
  transcript of a run of THAT spec at the reviewed HEAD — the file path plus its `N passed` line — or
  the reviewer makes its own run at the reviewed HEAD. `--list` output, or an HTML report from a
  different run, does not count. (A6t's timing-budget allowance is for the UNIT full suite only; it never
  turns a new or edited E2E spec that did not pass into evidence.) **Cross-repo E2E dependencies**
  (2026-12-06, Avi; `new-e2e-spec-never-run`, recurring; from waiter 776b5ca / a144459). A new or edited E2E
  spec whose assertions need another repo's change (its commit says `[DEPLOY SECOND]` or names the
  `<repo> <sha>` it needs) is evidenced only by a pass from AFTER that change reached dev. The brief names the
  dependency's dev execution (id, `Succeeded`, `lastUpdateTime`, and a source sha that contains it:
  `git merge-base --is-ancestor <dep sha> <run source sha>`) and a run of the spec that STARTED after that
  time, from the committed spec unmodified (`git diff <run sha> <reviewed HEAD> -- <spec> <the fixtures and
  helpers it imports>` is empty: no injected fields, no dropped assertions, no scratch copy). A run made
  before the dependency was on dev (unless the committed spec itself route-mocks those reads), or of an
  edited copy, is NOT RUN: **P1** under (d). If the dependency is not on dev yet, push it first and wait.
  **Trigger:** `git diff --name-only --diff-filter=AM <base>..HEAD -- e2e/ | grep -E '\.spec\.ts$'` and
  `git log --format=%B <base>..HEAD | grep -nE '\[DEPLOY SECOND\]|(qrate-)?(core|patron|waiter|owner|admin|canary|recommender) [0-9a-f]{7,40}'`;
  both hit ⇒ in scope. *Why: 776b5ca's new `tablet-guest-pictures.spec.ts` had one committed run, RED at
  step 3, because core 5b6c7054 reached dev only at 13:46 (run 3d3aa451); the "green" run was a modified,
  since-deleted copy that injected `avatar_url` and dropped the core assertion.* The verdict states
  `Suite: full suite: N passed / M failed (<command>)` with M = 0, or M = only A6t reds, each listed and `E2E: last E2E-Dev: <run id> <result>`.
  *Why: 2026-11-12 a review passed an owner change on targeted vitest files while owner E2E-Dev had 40
  reds (34 pre-existing), and a pre-existing red in the same `describe.serial` spec aborted the new
  tests so they never ran.*
  **(a) means the WHOLE summary, never its last line** (2026-12-13, Avi; `full-suite-red`, recurring; from
  canary 0dac7ff, and 3357bb0 before it). The suite result in a brief quotes the runner's WHOLE summary:
  every count it prints — passed, failed, errors, flaky, skipped, did not run, interrupted — e.g.
  `1169 passed / 2 failed (npx playwright test --project=unit)` or pytest's `2 failed, 1169 passed, 3 errors`,
  plus the exit code. A single line is not the summary: Playwright prints `N failed` and `N flaky` ABOVE the
  closing `N passed (time)` line, so `tail -1` (or the last line read by eye) shows a red run as all passed.
  The reviewer judges green by the suite's exit code, or by the whole summary read from a saved output file,
  never by one line of it: **any failed or error count above 0 is red** (A6(b)), whatever the passed line
  says. A fully green run prints no failed count, so a green quote is the whole summary plus `exit=0`
  (e.g. `1169 passed (11.5s), exit=0`). A brief whose suite quote has neither a failed/error count nor the
  exit code is not evidence: the reviewer runs the suite itself, and the incomplete quote is **P2** (the red
  it hid, if any, is P1 under (b)). **Trigger:** on the brief's quoted suite text,
  `printf '%s\n' "<suite quote>" | grep -ciE '[0-9]+ (failed|errors?)|exit[ _]?(code|status)?[ =:]*[0-9]+'` — 0
  is the finding (any spelling of the exit code counts, in any case: `exit=0`, `exit 0`, `(exit 0)`,
  `exit: 0`, `exit code 0`, `Exit code 0`, `exitCode 0`, `exit_code=0`, `exit status 0`, `EXIT=0`); on a run, `<suite command> > <out> 2>&1; echo "exit=$?"`, then
  `sed 's/\x1b\[[0-9;]*[A-Za-z]//g' <out> | grep -nE '^[[:space:]]*[1-9][0-9]* (failed|errors?|interrupted)\b|[^0-9][1-9][0-9]* (failed|errors?)[,| ]'`
  — any output, or `exit` ≠ 0, is red. *Why: 0dac7ff's brief reported the canary unit project as
  "1169 passed" — the last line — while the run ended `2 failed` (canary-tables.spec.ts:49 and the
  kar-multi-menu-price journey guard) / `1169 passed`, exit 1; 3357bb0's brief claimed 1164 passed over
  1 failed.*
  **(a) holds for COMMITTED evidence too** (2026-12-13, Avi; `evidence-count-mismatch`, recurring; from canary
  2c8e4c9). A run result that a commit message or a doc (`docs/canaries/*.md`, `coverage/journeys.yaml` notes,
  plan docs) records as evidence quotes every count the runner printed for that run — passed, failed, flaky,
  skipped, did not run, interrupted — or every step's outcome, including the steps that did not run. A red
  serial run nearly always has steps that did not run; leaving them out makes the record say less broke than
  did. Omitted count ⇒ **P3** (E15 governs WHICH run is cited; this governs what is said about it).
  **Trigger** (no `-i` on the first grep: `FAIL` / `FAILED` are markers, the exit code is matched in any case by
  its character classes, and a count after `=` such as `passed=266 failed=0` does not count):
  `git diff <base>..HEAD -- docs/ coverage/ | grep -nE '^\+.*((^|[^A-Za-z])FAIL(ED)?([^A-Za-z]|$)|[Ee][Xx][Ii][Tt]([Ee][Dd]| ?[Cc][Oo][Dd][Ee]| [Ss][Tt][Aa][Tt][Uu][Ss])?[ =:]*[1-9]|(^|[^=0-9])[1-9][0-9]* (failed|failures?))' | grep -viE '[1-9][0-9]* (skipped|interrupted)|did not run|didn.t run|never ran|not run|fail[- ]?(open|closed|safe)'`
  and `git log --format=%B <base>..HEAD | grep -nE '(^|[^A-Za-z])FAIL(ED)?([^A-Za-z]|$)|[Ee][Xx][Ii][Tt]([Ee][Dd]| ?[Cc][Oo][Dd][Ee]| [Ss][Tt][Aa][Tt][Uu][Ss])?[ =:]*[1-9]|(^|[^=0-9])[1-9][0-9]* (failed|failures?)' | grep -viE '[1-9][0-9]* (skipped|interrupted)|did not run|didn.t run|never ran|not run|fail[- ]?(open|closed|safe)'`
  (matches `exit 1`, `exit=1`, `exited 1`, `Exit code 1`, `exitCode 1`, `exit status 1`, `EXIT=1`, `Tests FAILED`,
  `kgg-02 FAIL`, `2 failed`; a `0 skipped` does not excuse a missing not-run count; "fail closed" prose is not a
  result) — read each hit against the cited run's own summary (its log); a count the log prints and the line leaves
  out is the finding. *Why: 2c8e4c9 recorded ECS 39b24343 as "exit 1 — kgg-00 PASS, kgg-01 PASS, kgg-02 FAIL,
  kgg-04 PASS" (`docs/canaries/kar-geofence-gate.md:11`, message line 8) while the log printed `1 failed`,
  `1 did not run` (kgg-03), `4 passed`.*
  **(c) A fresh E2E-Dev run outranks local reruns** (2026-12-13, Avi; `red-e2e-dev`, recurring; from waiter
  d6ef8f2 / eb97259). A spec that is red in the latest E2E-Dev run stays red — for (c) and for every later
  review of that repo — until an E2E-Dev run started with `RUN_E2E=true` (the nightly schedule, or
  `aws codepipeline start-pipeline-execution --name qrate-cicd-<repo>-dev --variables name=RUN_E2E,value=true --profile qrate-breakglass`)
  on the pushed sha, or a later tip that contains it, sums to 0 failed across its shards. Local reruns of the
  red spec (green against a local app, or a laptop run against deployed dev) do not clear it and are not
  exception (ii)'s in-flight fix on their own: when local and E2E-Dev disagree, E2E-Dev wins. A diff that
  fixes the reds still pushes under the deadlock escape; its message calls the fix pending a fresh E2E-Dev
  run, and the builder starts that run right after the push and reports its execution id, source sha and
  summed shard result (the fix may also redden another spec; that is a new red under (c)). A rebuttal of an
  E2E-Dev red that rests only on local reruns leaves the P1 standing. **Trigger:**
  `git log --format=%B <base>..HEAD | grep -niE 'E2E[- ]local|local(ly)?[^.]{0,60}(green|passed)|against the local app|re-?ran?[^.]{0,40}(green|passed)'`
  (and the same grep on the brief), while the latest E2E-Dev that ran is red: a hit that names a spec red in
  that run, with no `RUN_E2E=true` execution id on a sha containing the fix, is the finding. *Why: waiter
  E2E-Dev 2daa1337 (RUN_E2E=true on fa4b33e) was red at item-cancel.spec.ts:190 and
  close-check-state-reset.spec.ts:333; d6ef8f2 answered with "E2E local: both specs 20/20 green against the
  local app" and eb97259 with "E2E local … 23 passed"; the fresh RUN_E2E=true run c36dd585 on eb97259 then
  Failed (shard 4: `1 failed` table-ui-states.spec.ts:20 / `48 passed`), and only 80126748 on c86a07e went
  green.*
  **Gate-only syncs list repo health first** (2026-11-22, Avi; from the 2026-11-21.1 rollout). Before a
  review of a diff that touches only the gate files (`.claude/review/`, `.claude/agents/qrate-reviewer.md`,
  `.claude/rules/qrate-code-review-gate.md`, the gate hooks in `.claude/settings.json`, and the
  `.gitignore` lines `sync_gate.py` adds — its un-ignore block and `.claude/review/__pycache__/`, as in
  G17) in more than one repo, the brief lists, for EVERY repo in the sync, its latest dev pipeline execution (id, status,
  source sha) as the CI / unit-test result, and its latest E2E-Dev run that actually ran (or "no E2E-Dev
  stage"). A repo that is red is left out of the sync up front, with the reason in the brief, or fixed
  first — it is not left for the reviewer to find as a BLOCK mid-review. A gate-only sync brief without
  this list is **P2**, and any red repo still in the batch is P1 under (b). *Why: in the 21.1 round three
  repos (qrate-core, qrate-engineering-team, qrate-patron-webapp) were found red only during review,
  which held the whole batch.*
  **Re-check each tip right before its push** (2026-12-05, Avi; `gate-sync-upstream-moved-ci-in-flight`,
  recurring). The health list is a snapshot; the pre-push rebase can land the gate commit on a tip nobody
  checked. Right before pushing each repo, re-run `git ls-remote origin refs/heads/<default>`; for any
  repo whose default branch moved since the health list was taken, cite the new tip's FINISHED dev run
  (execution id + `Succeeded`, `list-pipeline-executions --pipeline-name qrate-cicd-<repo>-dev`) before
  pushing. **An unfinished run counts as a moved tip** (2026-12-06, Avi; same trap): a health-list or
  re-check run whose status is `InProgress` or `Stopping` is unchecked even when its CI action is already
  green, because a later stage (deploy, db-init, smoke, canary gate) can still fail it. Wait until the
  WHOLE execution is `Succeeded` and cite it. A `Superseded` run counts only through the finished run that
  superseded it, on a tip that contains the listed sha. `Failed` means the repo is red: leave it out (A6(b)).
  A repo with no dev pipeline only needs the moved range read for
  `.claude/` changes. Check after push: `git rev-parse <pushed gate commit>~1` is the tip it landed on;
  any repo where that differs from the health-list sha must have its new tip's dev run cited in the
  builder's report. Pushing onto an unchecked moved tip that turns out red ⇒ **P2**. *Why: in the
  2026-12-05.2 round, qrate-core's base b27d142e still had CI running at brief time, and three repos moved
  between the health list and the push (online-webapp 17d71893→f5eaf72e, patron 10f164c5→de256a90,
  waiter cff67ee5→73e7d59); patron and waiter had dev builds still in progress. In the 2026-12-05.3
  round, core's gate commit 50926d9a landed on b54f1d96, whose run f521b56b had CI `Succeeded` at 14:42:51
  while Deploy-Dev was still running; the push went at ~14:43 (its own run ed0058e2 started 14:43:08) and
  f521b56b then `Failed` at 14:55 in the post-deploy step.*
  **Key the batch and the health list by ORIGIN REMOTE, not folder name** (2026-12-13, Avi;
  `gate-sync-upstream-moved-ci-in-flight`, recurring). Build the sync batch and the health list from
  `git -C <dir> remote get-url origin`, one row per remote (pipeline `qrate-cicd-<remote repo name>-dev`),
  never from directory names: the workspace holds aliases, other clones and worktrees of the same remote
  (e.g. `qrate-patron-webapp-payments` and `wt-room-flash` → `QRateCore/qrate-patron-webapp`,
  `qrate-table-device-sim` → `QRateCore/qrate-table-device`). A remote excluded for an unfinished or red dev
  run is excluded under EVERY local alias; an alias row that says "no dev pipeline" for a remote that has one
  leaves that remote unchecked (**P1** when its run is red or in flight, as in A6(b)). Right before pushing
  each repo, re-run `git ls-remote origin refs/heads/<default>`; for any remote whose default branch moved
  since the health list was taken, cite the new tip's dev run (execution id + status) as the re-check rule
  above says: only a WHOLE execution that is `Succeeded` counts (CI green alone does not, 2026-12-06), so
  otherwise wait. Read the run's `GitHub-Source` revision, not `sourceRevisions[0]`: webapp pipelines also
  carry a `Core-Spec-Source` revision (a qrate-core sha). **Trigger:**
  `for d in <every dir in the batch>; do git -C "$d" remote get-url origin; done | sort | uniq -d` (any output
  is an alias pair: collapse it to one row) and, per row, `git ls-remote <remote> refs/heads/<default>`
  against the health-list sha. *Why: in a 2026-12-11 sync the builder left qrate-patron-webapp out because
  its dev run 4412475b was `InProgress` on base 3d16f45e, but kept the `qrate-patron-webapp-payments`
  checkout (the same remote) in the batch as "no dev pipeline", which would have pushed onto the unchecked
  patron tip (reviewer P1). Dry-run 2026-12-13 over the workspace's QRate checkouts: the trigger prints
  `git@github.com:QRateCore/qrate-patron-webapp.git` and `git@github.com:QRateCore/qrate-table-device.git`.*
- **A6t Timing-budget reds under load** (2026-11-16, Avi; trap `full-suite-red-perf-budget-under-load`,
  recurring). A timing-budget test (a perf budget such as "renders in <200 ms", or a 5 s test timeout)
  that fails ONLY in a saturated full run is rerun ON ITS OWN at the same HEAD, on a machine that is not
  saturated (`uptime` load average below the core count; if it is higher, wait and rerun — a solo run
  under heavy load proves nothing either way).
  - **Still red alone** → a real red: P1 BLOCK under A6(b).
  - **Passes alone** → does NOT block by itself. Log it as **P3** under trap
    `full-suite-red-perf-budget-under-load` with the test FILE in the summary, and list it in the verdict
    with the full-run failure, the load average at the time and the solo-run output. The builder files
    it, or fixes it in the same change, to use a load-tolerant budget.
  - **Same test file logged this way in a second review** → **P2** until its budget is fixed (match on
    the trap slug + test file; older entries under `flaky-unit-under-load` / `full-suite-red` count).
  - **The fix for a repeat (P2) timing red is the app's GLOBAL ceiling, not a per-file one**
    (2026-11-28, Avi). When the same test file has been logged under this trap twice, the fix raises
    `testTimeout` / `hookTimeout` in that app's `vitest.config.ts` (and Testing Library's
    `asyncUtilTimeout` in its `setupFiles`, when the reds are `findBy` / `waitFor` misses) — e.g.
    qrate-owner-webapp da73e823: 20 s / 30 s / 3 s for apps/owner and apps/mobile. A NEW per-file
    `vi.setConfig({ testTimeout })` or per-file `configure({ asyncUtilTimeout })` added to fix such a red
    is **P3** (`per-file-timeout-instead-of-global`): it fixes one file while the next heavy file reddens,
    and it silently ignores a later change to the global ceiling. Keep a per-file budget only for a file
    that needs MORE than the global ceiling, with a comment saying why. A per-file value EQUAL to the
    global one is redundant; one BELOW it overrides and tightens the ceiling for that file (it is often
    the cause of the red) — remove it (both P3, never a block).
    *Why: 2026-11-15→28 the owner suite gained ~10 per-file 20 s budgets one review at a time while
    other heavy files kept going red (45 timeouts in 27 files at load ~32 on c306e039); one global
    ceiling made the full run green at load 56 (850/850 files).*
  - **A per-call `{ timeout }` is a per-file budget too** (2026-12-05, Avi;
    `per-file-timeout-instead-of-global`, recurring). In a UNIT test, a `findBy*` / `findAllBy*` /
    `waitFor` (or `expect.poll`) given its own `{ timeout: N }` to cure a red that appears only under
    load (a full-suite run, a loaded machine) counts as a per-file budget: **P3**, from the FIRST
    occurrence — the repeat count above does not have to be reached. The fix is the app's global Testing
    Library `asyncUtilTimeout` in its `setupFiles` (and/or vitest `testTimeout` in `vitest.config.ts`),
    never a per-call value. The same keep/remove rules apply: keep one only for a call that genuinely
    needs MORE than the global ceiling, with a comment saying why (a per-call value BELOW the ceiling,
    and a literal instead of a named constant, are governed by A8). Playwright E2E specs are out of scope
    here (per-call timeouts are normal there). **Trigger:**
    `git diff <base>..HEAD -- '*.test.*' '*__tests__*' ':!e2e/*' | grep -nE '^\+[^+].*[{,] *timeout: *[0-9_]+'`;
    read each hit: a per-call async-util or test option whose comment or commit message names load, a
    full-suite run or flakiness is the finding. *Why: qrate-patron-webapp 21d86368 gave
    `findByTestId('sage-picks-toast', undefined, { timeout: 8000 })`
    (`src/components/menu-layouts/kar/__tests__/KarExperience.sagePicks.test.tsx:166`) because the
    re-raise "has taken >3 s" in a loaded full-suite run; the same file was logged under
    `full-suite-red-perf-budget-under-load` the same day; the patron `vitest.config.ts` sets `testTimeout`
    but no global `asyncUtilTimeout`.*
  *Why: 2026-11-15/16 the owner full suite went red under load (EditModal 5 s timeouts,
  `FoodLibraryTable.perf` 200 ms budget) in several sessions, and each time the files passed alone —
  "passes alone" must be proven and recorded, never assumed, and two reviewers must reach the same
  verdict on it.*
  Older `full-suite-red` entries that name a directory instead of a test file count only when their
  summary names the same test. A checklist change that adds or removes an exception updates the matching
  step in `.claude/agents/qrate-reviewer.md` in the same version bump (grep both for the rule's key
  phrase, e.g. "only exception", "0 failed").

- **A6db Real-Postgres evidence is a FRESH database at the reviewed HEAD, and every CI DB step** (2026-12-08,
  Avi; `full-suite-red`, recurring; from the core by_guest review, 28f43140 → 7602c6d6). A DB-backed result
  counts only if it ran against a NEWLY created database at the reviewed HEAD, after the final rebase. A run on
  a long-lived local DB (real tables in `public` hide search_path and schema bugs) or from before the rebase
  is not evidence. For qrate-core, a brief whose diff touches `backend/` cites the result of EVERY pytest step
  in `schemaIntegrationScript` (`infrastructure-cdk-cicd/lib/cicd-core-pipeline-stack.ts`), not only the files
  the diff touches, by running the block verbatim (only `set -e`→`set +e` and the host/port changed) and
  giving each step's count. Missing ⇒ the reviewer runs it; a red step is **P1** under A6(b). *Why: a
  pre-rebase "48 passed" for `test_owner_table_service_db.py` was 1 failed at HEAD, and a brief that listed only
  the touched DB files missed a red `test_waiter_pin_signin_db.py` step.*
- **A7 A comment or test title that states a behaviour matches the code** (2026-12-03, Avi;
  `comment-contradicts-code`, recurring; from owner c9aad69a and table-device 32af2f6). A comment, docstring
  or test title that the diff adds or edits and that states a behaviour (a duration or timing, which branch
  runs, what is or is not captured, sent or shown) is read against the code it describes at HEAD, and a test
  whose title claims a behaviour asserts it. Firmware/C++ struct and member blocks: after a member line is
  edited, each trailing `//` comment still sits on the member it describes, and no line carries two.
  Contradiction ⇒ **P3**. **Trigger:** test titles —
  `git diff <base>..HEAD -- '*.test.*' '*__tests__*' '*test_*.py' | grep -nE '^\+[^+].*(it|test|describe)\(.*[^A-Za-z](as long as|until|for [0-9]+ ?(ms|s|sec|seconds)|takes|waits|within|before|after)[^A-Za-z]'`,
  then read each hit's body for an assertion of the claim; firmware —
  `git diff -U0 <base>..HEAD -- '*.h' '*.c' '*.cpp' | grep -nE '^\+[^+].*//.*[[:space:]]{2,}//'` (two
  comments on one line) and `git diff -U0 <base>..HEAD -- '*.h' '*.c' '*.cpp' | grep -nE '^[+-][^+-].*;[[:space:]]*//'`
  (each edited member with a trailing comment, read against its member). *Why: c9aad69a's test title said a
  clip-less caption is shown "for as long as it takes to say" while `SimSpeaker.ts:148` moves on with no
  wait; 32af2f6 merged `probeOffUntilMs`'s comment onto the `probeFresh` line (`app_recs.h:100`), the second
  misplaced member comment in one change after `device_host.h`.*
  **Canary step titles and journey sentences claim only what the step asserts** (2026-12-13, Avi;
  `comment-contradicts-code`, recurring; from canary 5bc75b5, fixed in 517c18f, and 2c8e4c9). A7 applies to
  every canary `test('<prefix>-NN …')` title and every `label` / `journey` in a `*_STEPS` manifest the diff adds
  or edits: each clause (split at `;`, "and", ",") names something an `expect` in that step's body checks.
  A clause no `expect` in the step checks is removed, moved to the step that checks it, or asserted ⇒ **P3**
  when left. **Trigger:**
  `git diff <base>..HEAD -- 'src/*.spec.ts' src/config.ts | grep -nE "^\+.*(test(\.[a-z]+)?\(['\"][a-z0-9_]+-[0-9]{2}|journey: ['\"])"`;
  for each clause, pick its key word `<w>` and count it in that step's body (bash):
  `git show HEAD:<spec> | awk -v id='<id>' 'index($0, "test(\x27" id) || index($0, "test(\"" id) {p=1; next} p && /^  test\(/ {exit} p' | grep -ciE '<w>'`
  — 0 is the finding. *Why: 5bc75b5's aoa-05 title said "sign-in is refused and the old session is dead"
  (`admin-owner-access-pipeline.spec.ts:184`), but the step never re-uses the owner's `ownerIdToken` after the
  delete (the count for `ownerIdToken|old session` in its body is 0); 517c18f retitled it "the address cannot
  come back", which its `409 owner_deleted` expect checks. 2c8e4c9's kgg-00 journey left out the INSIDE-admitted
  precondition the step asserts.*
- **A8 Test timeouts are named constants and never undercut the app's global ceiling** (2026-12-06, Avi;
  `per-file-timeout-instead-of-global`, recurring; from patron 2f80b245 / 9e0f5c26 → dev deploy 48d065bf at
  b4918e6a). In a test file the diff adds or edits (unit, E2E or canary spec), a timeout on a `+` line is a
  named constant (`const PAY_SHEET_TIMEOUT_MS = …`), not a literal: literal ⇒ **P3**. In a UNIT test, a
  per-call `{ timeout }` (`waitFor`, `findBy*`, `expect.poll`) whose value is BELOW the app's global Testing
  Library `asyncUtilTimeout` (patron: 8000 ms in `src/test/setup.ts`; Testing Library's default 1000 ms where
  the app sets none) overrides and tightens that ceiling for that call. It is not allowed unless a comment on
  that line or on its constant says why the call must give up sooner ⇒ **P2**. A diff that sets or raises the
  global ceiling also sweeps the existing per-call values below it (each one now undercuts the ceiling it was
  meant to raise): any left ⇒ **P2**. Values above the ceiling and load cures follow A6t. **Trigger:**
  literals — `git diff -U0 <base>..HEAD -- '*.test.*' '*.spec.*' '*__tests__*' | grep -nE '^\+[^+].*[{,] *timeout: *[0-9][0-9_]*'`;
  below the ceiling — read the ceiling with `git grep -nE 'asyncUtilTimeout: *[0-9_]+' HEAD`, then
  `git diff -U0 <base>..HEAD -- '*.test.*' '*__tests__*' ':!e2e/*' | grep -nE '^\+[^+].*[{,] *timeout: *([0-9][0-9_]*|[A-Z][A-Z0-9_]*)'`
  (resolve a constant with `git grep -nE '<NAME> *= *[0-9_]+' HEAD -- <file>`); a changed ceiling —
  `git diff <base>..HEAD | grep -nE '^\+[^+].*asyncUtilTimeout: *[0-9_]+'`, and on a hit
  `git grep -nE '[{,] *timeout: *[0-9][0-9_]*' HEAD -- '*.test.*' '*__tests__*' ':!e2e/*'`, comparing each
  value to the new ceiling. *Why: 2f80b245 added literal `waitFor(…, { timeout: 5000 })` waits to the
  settlement `pick()` helper; 9e0f5c26 set `asyncUtilTimeout: 8000` and left 43 per-call values below it,
  among them `KarServiceBubble.electronicPay.test.tsx:63-64`, whose 5000 ms pick wait reddened dev deploy
  48d065bf (at b4918e6a) until 9446890f removed them.*
- **A9 A retried call whose first attempt may have landed is tracked as outcome-unknown, not as not-done**
  (2026-12-10, Avi; `retry-outcome-unknown-not-tracked`; from canary 469d53d, the Sage door). When the diff
  retries (or re-runs as a fresh attempt) a NON-idempotent call — a POST/PUT with no idempotency key or
  client id the server dedupes on — after a 5xx, a 429 on a write, a timeout or a network error, the failed
  attempt may already have taken effect. The retry path must record it as **outcome unknown**: count it
  against every cap and budget the success path counts (orders per run, writes per minute), and reconcile it
  (read back whether it landed; clean it up in teardown). Treating it as "nothing happened" — a counter or
  `push` that runs only after a 2xx — ⇒ **P2**. Not needed when the server provably dedupes the retry
  (idempotency key / client id, cited by file:line). **Trigger:**
  `git diff <base>..HEAD -- . ':!*tests*' ':!*test_*' ':!*__tests__*' | grep -nE "^\+.*(status *(>=|>) *(499|500)|status *>= *300|=== *429|isTransient|retr(y|ies)|ETIMEDOUT|AbortError|timed? ?out)"`,
  then for each retried call name its method and idempotency, and where the failed attempt is counted and
  reconciled. *Why: 469d53d made a 429/5xx on the puck's `POST /table-devices/me/order` and its confirm
  `…/turn` (`sage-puck.ts:263,277`) a retried `SageDoorFault`, but `orders.push` (`sage-door.ts:78`) runs only
  on success and the per-run cap (`sage-door.ts:54`) counts only `orders` — so a confirm turn that placed the
  order before its 5xx was neither capped nor cleaned up.*
- **A10 A diff that moves a submodule pointer shows that exact sha on the submodule's remote before PASS**
  (2026-12-13, Avi; `submodule-pointer-not-on-remote`, recurring — the third hit after C6 and G14 already said
  it). This is the always-on trigger for C6 / G14, which hold the method; it applies in EVERY repo, not only
  webapps. When the diff changes a gitlink, the review records, for each moved pointer, the command and output
  proving the new sha is on the submodule's remote branch — the read-only throwaway bare-repo check in C6
  (`git init --bare <tmp>`, `git -C <tmp> fetch --no-tags <url> <branch>`,
  `git -C <tmp> merge-base --is-ancestor <sha> FETCH_HEAD`, exit 0), or `git ls-remote <url> <branch>` equal to
  the sha. "It will be pushed first" is not proof. Pointer not on the remote ⇒ **P1** (C6). **Trigger:**
  `git diff --raw <base>..HEAD | awk '$1 ~ /160000/ || $2 ~ /160000/'` (or
  `git diff <base>..HEAD --submodule=short | grep -E '^\+Subproject commit'`); every hit needs that proof in the
  review. *Why: owner 617d3248 moved `packages/shared` 857e5c2 → qrate-shared 4cae62b and was sent to review
  before 4cae62b was pushed; rounds 1 and 2 blocked on it (dry-run 2026-12-13: the trigger prints
  `:160000 160000 857e5c25 4cae62b7 M packages/shared`).*
- **A11 Every commit sha cited as evidence — in the brief, a commit message or a committed doc — is on GitHub**
  (2026-12-17, Avi YES 2026-12-17; `stale-commit-message-after-rebase`, recurring, and
  `ephemeral-evidence-pointer`; from canary 96f8172 and 47318e9). D20 covers a sibling sha that a commit message
  names next to its repo name; this check covers every cited sha: the repo's own, one with no repo name, one in
  `docs/` or `checklist.md` text, and one in the builder's brief ("tested at", "green on", "fixed in", "a local
  build of", "mutation-red at"). Each must be reachable from a branch on its repo's origin, after a fetch:
  `git cat-file -e` alone is not enough, since a local-only commit left by a rebase or an amend exists in the
  checkout but not on GitHub, and nobody can check the claim later. A cited sha on no origin branch ⇒ **P2**
  when a test, run, mutation or dry-run result is claimed at it (or it is D20's deploy-order dependency), else
  **P3**; the builder cites the pushed sha that carries the same patch. Exempt: the commits being reviewed (the
  `<base>..HEAD` range of each repo in the batch; D20 governs naming those), a pipeline execution id (D20's
  status-word and execution-id rule), an ECS task id (32 hex), and a sha the same sentence says was never pushed
  (a reviewer-blocked or discarded scratch commit) when the claim also names where the result can be checked.
  "Not yet pushed" / "since rebased" is not exempt. **Trigger** (bash; W = the dir holding every QRate checkout,
  each fetched first, e.g. `for r in "$W"/qrate-* "$W"/shared-design; do git -C "$r" fetch -q origin; done`; the
  workspace keeps qrate-shared-design as `shared-design/`, so a loop over `qrate-*` alone never sees its shas):
  `{ git log --format=%B <base>..HEAD; git diff <base>..HEAD -- . ':!*lock*' ':!*.d.ts' ':!*.svg' | grep '^+'; } | tr '\n' ' ' | sed -E 's/[0-9a-f]{8} +(Succeeded|Failed|InProgress|Stopped|Stopping|Superseded|Cancelled)//g; s/(run|runs|E2E-Dev|pipeline|execution) +[0-9a-f]{8}//g; s/(pre|post)-([0-9a-f])/\1 \2/g' | tr -c '0-9A-Za-z_#-' '\n' | grep -xE '[0-9a-f]{7,40}' | grep '[a-f]' | awk 'length($0)!=32' | sort -u | while read -r s; do git rev-list <base>..HEAD | grep -q "^$s" && continue; f=; for r in "$W"/qrate-* "$W"/shared-design; do git -C "$r" branch -r --contains "$s" 2>/dev/null | grep -q . && { f=1; break; }; done; [ -z "$f" ] && echo "$s"; done`
  — each printed sha is read in context (exemptions above); one that is cited is the finding. Pipe the brief's
  text through the same filter (from the first `tr` on). The `sed` drops pipeline execution ids written as
  `<id> Succeeded` / `run <id>` and splits `pre-<sha>` / `post-<sha>`; the second `tr` keeps a sha that follows
  `/` (`c21cf1d/8ba87e8` pairs), `(`, `@`, `..` or a backtick, and drops UUIDs, `#rrggbbaa` colours and
  `nat-…` / `STR-…` ids, which carry `-` or `#`. *Why: canary
  96f8172 recorded its filtered-flow proof as "a local build of patron f7a44ec0", and 47318e9 cited patron
  5ca5710e and canary 6be836e / 6c9633f; none was ever on GitHub (rebased before push), and both docs still say
  so on canary `origin/main` (`kar-no-allergen-data-hide.md:60`, `kar-allergen-two-phone.md:24`). The gate's own
  2026-12-15.1 D25/D26 text cited the local patron af06a4e2 / 70519e6e (reviewer P3s 2026-12-16).*
- **A12 A test-only dependency that drives randomized or property tests is pinned to one exact version**
  (2026-12-17, Avi YES 2026-12-17; `unpinned-test-dependency-version-skew`; from core 96055a49, pinned in 5c30859b and
  85339333). Hypothesis, schemathesis, Faker, fast-check, `@faker-js/faker` and similar choose their examples
  from the library version as well as the seed, so a range (`>=`, `~=`, `^`, `~`, no version) lets CI install a
  newer release than the builder ran, explore a different path and turn `main` red with no code change. Every
  such dependency the diff adds or edits is pinned exactly: `==X.Y.Z` in `requirements*.txt` / `pyproject.toml`,
  `"X.Y.Z"` (no `^` / `~`) in `package.json`. A range ⇒ **P2**. **Trigger:**
  `git diff <base>..HEAD -- '*requirements*.txt' '*pyproject.toml' '*setup.cfg' '*package.json' | grep -nE '^\+.*(hypothesis|schemathesis|[Ff]aker|fast-check|jsverify)' | grep -vE '(hypothesis|schemathesis|[Ff]aker|fast-check|jsverify)[A-Za-z0-9_.-]*(\[[^]]*\])?(==[0-9][0-9.]*["'\'',]*|"[[:space:]]*:[[:space:]]*"[0-9]+\.[0-9]+\.[0-9]+",?|[[:space:]]*=[[:space:]]*(\{[[:space:]]*version[[:space:]]*=[[:space:]]*"[0-9]+\.[0-9]+\.[0-9]+"[[:space:]]*(,[^}]*)?\}|"[0-9]+\.[0-9]+\.[0-9]+"))[[:space:]]*(#.*)?$'`
  — any output is the finding. The filter drops every exact form: `==X.Y.Z` in `requirements*.txt`, `setup.cfg` and
  a PEP 621 `pyproject.toml` list (`"hypothesis==6.176.1",`), Poetry's `hypothesis = "6.176.1"` and
  `hypothesis = {version = "6.176.1"}`, and package.json's `"fast-check": "4.11.0"`; `>=`, `~=`, `^`, `~` and a bare
  name still print (2026-12-17.4; the first filter printed the PEP 621 and Poetry pins). Every exact form is tied to
  the package name and anchored at the line end (2026-12-18.1): before, a range followed by a marker such as
  `hypothesis>=6.100; python_full_version == "3.11.4"` was dropped because the marker's version looked like a pin. When the diff ADDS a test that imports one of them
  (`git diff <base>..HEAD | grep -nE '^\+[[:space:]]*(from hypothesis|import hypothesis|from schemathesis|from faker|.*from .(fast-check|@faker-js/faker).)'`),
  also read its spec on HEAD (`git grep -nE '(hypothesis|schemathesis|[Ff]aker|fast-check)' HEAD -- '*requirements*.txt' '*pyproject.toml' '*package.json'`).
  *Why: 96055a49 added `hypothesis>=6.100`; core dev run e5ce87a4 (2026-12-15) installed 6.176.0 and failed
  `tests/test_fuzz_d2_seeds.py::test_machine_smoke[pos]` (INV-POS-5) on a path the builders' local runs had not
  explored; 5c30859b pinned `==6.176.0` "so the fuzz smoke is deterministic" and 85339333 moved it to CI's
  `==6.176.1` (reviewer P2: CI 6.176.0 against 6.155.0 locally; the smoke was red only on CI's version).*
- **A13 A change to a rule or behaviour rewrites every comment, docstring, spec header and doc that describes the
  old one, in the same change** (2026-12-17, Avi YES 2026-12-17; `stale-comment-after-contract-change` /
  `comment-contradicts-code`, recurring; from core 3513b26d, fixed in d7fdf48c, and canary cfd4864). A7 reads only
  the comments a diff adds or edits, D7 / D9 cover API contracts and cross-component outcomes, and E7 a canary's
  schedule status; A13 is the general case. When a diff changes what a rule allows, refuses, shows, sends, bills or
  runs, every description of the OLD rule that the diff leaves alone is rewritten in the same change (or the same
  review batch, for another repo): code comments, docstrings, test titles and docstrings, spec and canary headers,
  `docs/`, OpenAPI descriptions, README / CLAUDE.md / `.claude/rules/`. A leftover ⇒ **P3**; **P2** when it is in a
  doc that agents or client repos build from (OpenAPI, README, CLAUDE.md, `.claude/rules/`, App-Doc), as in D7.
  **Trigger** (python, from the repo root; `<W>` = one or more words naming the rule that changed, taken from the
  subject, e.g. `claim`, `schedule`, `tip`; prints `F1` = a place that still carries five consecutive words, with a
  never / no / not / only / always / cannot / nobody / until / unless / none / every among them, of comment or doc
  prose the diff removed and did not re-add, read across line breaks; and `F2` = an untouched line, in a file the diff
  touches, that states an absolute about `<W>`):
  `python3 - <base> HEAD <W> <<'EOF'`
  `import re,subprocess as s,sys`
  `b,h,*K=sys.argv[1:]; g=lambda *a: s.run(['git',*a],capture_output=True).stdout.decode('utf-8','replace')`
  `A={'never','no','not','only','always','cannot','nobody','unless','until','none','every'}`
  `W=lambda t: re.findall(r"[a-z][a-z']*|[.;](?=\s|$)",t.lower())`
  `G=lambda w: {' '.join(w[i:i+5]) for i in range(len(w)-4) if A & set(w[i:i+5])}`
  `old,new,add,f=set(),set(),set(),''`
  `for l in g('diff','-U0',f'{b}..{h}').split('\n'):`
  `  if l.startswith('+++ '): f=l[6:]; continue`
  `  m=re.match(r'@@ -\S+ \+(\d+)(?:,(\d+))?',l)`
  `  if m: add|={(f,n) for n in range(int(m[1]),int(m[1])+int(m[2] or 1))}; continue`
  `  if l[:1] in ('+','-') and not l.startswith('---') and (re.search(r'\.(md|txt|ya?ml|rst)$',f) or re.match(r'\s*(#|//|/?\*|"""|-|>)',l[1:])):`
  `    (old if l[0]=='-' else new).update(G(W(l[1:])))`
  `gone,touched,seen=old-new,{x for x,_ in add},set()`
  `X=re.compile(r"(^|[^a-z])((never|always|only|cannot|can't|no longer|nobody)[^a-z][^.;]{0,50}|(not|no) (be )?)(%s)|(%s)[a-z]*[^.;]{0,30}(^|[^a-z])(never|always|only|no longer)([^a-z]|$)"%(('|'.join(K),)*2),re.I) if K else None`
  `prev,ws=None,[]`
  `def scan():`
  `  for i in range(len(ws)-4):`
  `    k,n=' '.join(w for w,_ in ws[i:i+5]),ws[i][1]`
  `    if k in gone and (prev,n) not in add and (prev,n) not in seen: seen.add((prev,n)); print(f'F1 {prev}:{n}: {k}')`
  `for l in g('grep','-I','-n','-e','',h,'--','.',':!*lock*',':!*/generated/*',':!*.svg').split('\n'):`
  `  m=re.match(r'[^:]+:(.+?):(\d+):(.*)',l)`
  `  if not m: continue`
  `  if m[1]!=prev: scan(); prev,ws=m[1],[]`
  `  ws+=[(w,int(m[2])) for w in W(m[3])]`
  `  if X and m[1] in touched and (m[1],int(m[2])) not in add and X.search(m[3]): print(f'F2 {m[1]}:{m[2]}: {m[3].strip()[:120]}')`
  `scan()`
  `EOF`
  — every printed line is read against the rule at HEAD; one that still states the OLD rule is the finding. F1 is
  the "rewritten here, left there" case (the diff rewrote the old wording in some places, often across a line wrap
  that a one-line grep misses); F2 is the "never touched" case (the diff changed the code and no comment). Pass
  every word the rule goes by (`claim claimable Mine`); a word that also names unrelated things (`order`) floods F2,
  so pick the narrowest. *Why: 3513b26d let the phone holding a seat Mine / un-Mine a Whole Table dish but left
  "never claimable" in `diner_orders.py:547,5721,5752`, `table_claims.py:19,254` and `test_table_claims.py:120`
  (reviewer P3s 2026-12-15/16); d7fdf48c rewrote the diner_orders ones, and `table_claims.py:19,271` and
  `test_diner_orders.py:2912,2977` still say it on core `origin/main`. Canary d2144bd gave six on-demand canaries a
  DISABLED schedule row; cfd4864 rewrote five spec headers' "on demand only (no schedule row)" and missed
  `kar-alcohol-diet-exempt-pipeline.spec.ts:38`, where the phrase wraps onto line 39. Dry-run in the 2026-12-17.4
  gate commit message.*
- **A14 A diff that deletes a component's last caller also deletes the helpers only that component used**
  (2026-12-18, Avi YES 2026-12-18; `dead-code`, recurring; from qrate-owner-webapp b3454e89, fixed in 5e6d1383). When the
  diff deletes a file (a component, page, hook or service), every local export that file imported and that has no
  other non-test caller left at HEAD is deleted in the same change, or re-homed with a named new caller. Its
  tests go too: a helper kept alive only by its own unit test is still dead. Read transitively: a helper whose only
  caller is another orphaned helper is orphaned as well (`getCommissionCsv` below, called only by
  `downloadCommissionCsv`). A helper left with no caller ⇒ **P3** (**P2** when it calls a write endpoint or a
  money / safety path, so a later change can wire it up unreviewed). **Trigger** (python; TypeScript files, local
  imports only — `./` and `@/`; for a deleted Python or Swift file, read its imports by hand):
  `python3 - <base> HEAD <<'EOF'`
  `import re,subprocess as s,sys`
  `b,h=sys.argv[1:3]; g=lambda *a: s.run(['git',*a],capture_output=True,text=True,errors='replace').stdout`
  `for f in g('diff','--diff-filter=D','--name-only',f'{b}..{h}','--','*.ts','*.tsx').split():`
  `  if re.search(r'\.(test|spec)\.|__tests__|(^|/)e2e/',f): continue`
  `  for names,mod in re.findall(r"import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*['\"]([^'\"]+)['\"]",g('show',f'{b}:{f}')):`
  `    if not mod.startswith(('.','@/')): continue`
  `    for n in names.split(','):`
  `      n=n.replace('type ','').split(' as ')[0].strip()`
  `      if n and len(g('grep','-nw',n,h,'--','*.ts','*.tsx',':!*.test.*',':!*__tests__*',':!*.spec.*',':!e2e/*').splitlines())==1:`
  `        print(f,'->',n,'has no caller left (non-test) at',h[:10])`
  `EOF`
  — each printed name is the finding unless the diff names its new caller. It counts a name's occurrences as a whole
  word in non-test `.ts` / `.tsx` at HEAD; exactly one (the definition) means nothing calls it. *Why: b3454e89 removed
  the Book-keeping QRate fees tab (`QrateFeesTab.tsx`) and left `downloadCommissionCsv` and the
  `getCommissionCsv` it wraps in `owner-commission-service.ts` with no non-test caller (reviewer P3, 2026-12-13,
  deferred to Avi); 5e6d1383 deleted them with their test. Dry-run in the 2026-12-18.4 gate commit message.*
- **A15 A payment or POS call retried with the same idempotency key treats every ambiguous answer as outcome-unknown,
  never as a decline** (2026-12-18, Avi YES 2026-12-18; `retry-outcome-unknown-not-tracked`, recurring; from the
  reviewer-blocked draft of qrate-core c4d1c215, which shipped the fix). A9's money-path twin. When a charge, refund,
  void, POS order create or ticket call carries an idempotency key and may be retried, only a REAL refusal (402, or
  a 4xx whose code names the card / account: `card_declined`, `insufficient_funds`, …) may run the decline path —
  cancel the order, delete the POS order or saved card, tell the guest "you were not charged". 408, 409, 425, 429,
  401, 403, a 5xx, a timeout and a network error are **outcome unknown**: keep the order, retry with the SAME key
  (capped), and on the cap alert a person that the card MAY be charged. Cleanup runs only after a real refusal. A
  `status >= 500` / `status < 500` split that sends everything below 500 to the decline path ⇒ **P1** (a 409/429 on
  a same-key retry can follow a charge that landed: the guest is told they were not charged and the POS order is
  deleted). **Trigger** (python; any language):
  `python3 - <base> HEAD <<'EOF'`
  `import re,subprocess as s,sys`
  `b,h=sys.argv[1:3]; g=lambda *a: s.run(['git',*a],capture_output=True,text=True,errors='replace').stdout`
  `ex=['--','.',':!*test*',':!*__tests__*',':!*.spec.*',':!e2e/*']`
  `for f in g('diff','--name-only','--diff-filter=AM',f'{b}..{h}',*ex).split():`
  `  added=set(); n=0`
  `  for l in g('diff','-U0',f'{b}..{h}','--',f).splitlines():`
  `    m=re.match(r'@@ -\S+ \+(\d+)',l)`
  `    if m: n=int(m[1]); continue`
  `    if l.startswith('+') and not l.startswith('+++'): added.add(n); n+=1`
  `  L=g('show',f'{h}:{f}').split('\n')`
  `  for i,t in enumerate(L,1):`
  `    if i not in added: continue`
  `    if not re.search(r"status(_code|Code)?\)?\s*(>=|<)\s*500|status(_code|Code)?\)?\s*(>=|<)\s*400|\b400\s*<=\s*\w+\s*<\s*500|//\s*100\s*===?\s*4",t): continue`
  `    before='\n'.join(L[max(0,i-16):i]); near='\n'.join(L[max(0,i-4):i+6])`
  `    if not re.search(r'idempoten',before,re.I): continue`
  `    if re.search(r'is_\w*(refusal|decline)|isCard(Refusal|Decline)',near,re.I): continue`
  `    src='\n'.join(L); codes=set(re.findall(r'\b[1-5][0-9][0-9]\b',near))`
  `    for c in set(re.findall(r'\b[A-Z][A-Z0-9_]{2,}\b',near)):`
  `      d=re.search(r'^\s*'+c+r'\s*[:=][^\n]*',src,re.M); codes|=set(re.findall(r'\b[1-5][0-9][0-9]\b',d[0])) if d else set()`
  `    if {'401','403','408','409','425','429'}<=codes: continue`
  `    print(f'{f}:{i}: status split after a same-key (idempotent) call neither calls a refusal classifier nor names all of 401/403/408/409/425/429: {t.strip()[:90]}')`
  `EOF`
  — each printed line is the finding. It reads every status split the diff adds at 400/500 with an idempotency key
  in the 16 lines above, and stays quiet only when the lines around it call a refusal classifier
  (`is_card_refusal`, `isCardDecline`) or name EVERY one of 401, 403, 408, 409, 425 and 429 (directly or through an
  UPPER_CASE constant defined in the file, e.g. `CREATE_NOT_MADE`); naming one or two of them is not enough
  (2026-12-18.4 round 2: a retry of only 5xx + 429 was silenced). A split written another way (`Math.floor(status / 100) === 4`, a status
  set) is read by hand. *Why: c4d1c215's blocked draft sent any `< 500` from the saved-card pay at release to
  `_decline` (Clover order deleted, order cancelled, guest told not charged, card deleted); the reviewer reproduced
  429 / 409 / 401 on real Postgres (P1, 2026-12-18). c4d1c215 shipped `is_card_refusal` (402 or a card-decline code)
  and retries everything else under the same key, capped. Dry-run in the 2026-12-18.4 gate commit message.*

## B. qrate-core — backend / schema / infra

- **B1 CORS 3-file trap.** New HTTP method or CORS change ⇒ `Access-Control-Allow-Methods` updated in
  ALL of `shared/constants.py`, `cognito_auth.py`, `auth.py`. *STR-87.*
- **B2 New route on a non-proxy prefix** ⇒ registered in `infrastructure-cdk/lib/menucrawler-stack.ts`.
  Verify existing prefixes with `get-resources`, don't assume (`/admin/{proxy+}` DOES exist).
- **B3 Migrations are additive only.** `SCHEMA_SQL` / `database-init`: no `UPDATE`/`DELETE` on existing
  rows, no `RENAME TO`/`DROP COLUMN`/`DROP TABLE` (orphan re-creation on older refs). Seeds with
  `ON CONFLICT DO NOTHING` don't change existing rows — flag if the intent needs an UPDATE.
- **B4 Schema-guard comma trap.** No prose commas inside a `CREATE TABLE` body comment
  (test_schema_consistency splits on commas → phantom columns).
- **B5 `db_utils.py` 4 copies in sync** if any one changed.
- **B6 Auth on every new endpoint**, and ownership/IDOR check (restaurant id in path belongs to caller).
- **B7 EMF dimensions bounded.** No `RestaurantId`/`UserId`/`OrderId`/`SessionId` in `Dimensions`
  (`.claude/rules/cloudwatch-cost-patterns.md`). New log groups have explicit retention.
- **B8 Money.** Option prices clamped ≥ 0 server-side; patron never sees a negative price; no tax
  unless `payments_enabled` or `features.upi` AND rate > 0 (memory `no_silent_tax`).
- **B9 Tests run from `backend/`** (conftest puts the shared layer on `sys.path`).
- **B10 Schema ships BEFORE the code that reads it — across release trains too** (2026-11-12, Avi).
  The deploy runs `cdk deploy` (new code live) BEFORE db-init (migration), so a commit that adds a column
  AND reads it 500s in that window. Split it: the schema commit `[DEPLOY FIRST]`, the code `[DEPLOY SECOND]`,
  and a prod release train must carry the schema commit in an EARLIER train than the code (or prove prod
  already has the column before approving). **Degrade wording** (2026-11-16, Avi; trap
  `code-before-schema-window`): a reader that degrades to an empty 200 in the cdk→db-init window is P2
  (silent wrong data); a reader that 500s is P1. Either way, the commit message says which.
  **Prod exposure** (2026-11-24, Avi; trap `code-before-schema-window`, recurring; from the waiter PIN
  sign-in review, core d8ca78c8). B10 fires when one diff adds a column AND reads it: the column is named by
  `git diff <base>..HEAD -- backend/lambdas/database-init/ | grep -nE '^\+.*ADD COLUMN IF NOT EXISTS'`, and its
  RUNTIME readers are the files whose added lines name it:
  `git diff <base>..HEAD -- 'backend/lambdas/' 'layers/' ':!backend/lambdas/database-init/*' ':!*/tests/*'
  | awk -v c=<column> '/^\+\+\+ b\//{f=substr($0,7)} /^\+[^+]/ && $0 ~ ("(^|[^A-Za-z0-9_])" c "([^A-Za-z0-9_]|$)") {print f}' | sort -u`.
  The window is **P1 by default** (P2 if the reader degrades to an empty 200). It drops to **P2 only when the
  commit body PROVES no prod request can reach any reader**, per reader, with commands — file or `def`
  absence on the release branch is NOT proof (a new helper or module is called from routes that ARE on prod;
  a cherry-picked train has new shas, so commit ancestry is not proof either). The proof, against the newest
  release branch `latest=$(git ls-remote --heads origin 'refs/heads/release/*' | awk '{sub("refs/heads/","",$2); print $2}' | sort -V | tail -1)`
  after `git fetch origin "$latest"`:
  1. every caller chain from the reader up to an entry point —
     `git grep -nE '<function|module>' HEAD -- 'backend/lambdas/' 'layers/' ':!*/tests/*'`, repeated upward
     (every lambda dir, not only `*/src/` — the metric/analytics rollups keep their SQL in package dirs);
  2. for each entry point, either it is a CLIENT-invoked route/dispatch that is absent on prod
     (`git grep -nE '<route regex>' "origin/$latest" -- <handler>` prints nothing) AND no client already on
     prod calls it, or it sits behind a guard prod traffic cannot meet, named with evidence (e.g. a request
     header/scheme only the new client sends, plus `git grep -n` of the guard showing it returns BEFORE any DB
     read). A SELF-triggering entry point — an EventBridge schedule, SQS/stream consumer or other event source
     created by the same `cdk deploy` — fires in the prod window with no client, so "absent on release" is
     never proof for it: it stays P1 unless guarded.
  When any chain is unproven, it is prod-exposed. Either way the commit body states the window: which
  surface errors, in which envs, and why prod has none.
- **B11 A new DB-backed test file is wired into CI** (2026-11-15, Avi; `db-tests-skip-in-ci`, from the
  cart-suggestions review). A new test file that skips without `TEST_DATABASE_URL` ⇒ it is added to the CI
  schema-integration step in `infrastructure-cdk-cicd/lib/cicd-core-pipeline-stack.ts`, or it never runs in
  the pipeline.
  **Skipped in CI needs a written re-run precondition** (2026-12-01, Avi; `db-tests-skip-in-ci`, recurring,
  from the rec_slates cleanup review of core 73fa1197). A new test file (or test) that needs a real
  database and is skipped in CI (no CI step runs it) is a **P2**, unless the commit message names (a) the
  exact command and precondition to run it locally, with the result at the pushed sha, and (b) the
  pipeline change that will run it in CI, or states why none is planned. **Applies in EVERY repo, not only
  core** (widened 2026-12-02, Avi; `db-tests-skip-in-ci`, recurring, from qrate-recommender
  `tests/test_knowledge_tags_pg.py`, added in c673cbc and skipped in CI until core 4a2786dd wired it).
  **Trigger:** for each test file the diff adds or edits,
  `grep -nE "TEST_DATABASE_URL|_TEST_URL|_(DB|PG)_REQUIRED" <file>`; for each hit, grep its basename in
  the file(s) that run THIS repo's tests in CI: core —
  `grep -n "<file basename>" infrastructure-cdk-cicd/lib/cicd-core-pipeline-stack.ts` at the reviewed HEAD;
  any other repo — the stack in core that names it, found by its repo constant
  (`git -C <core checkout> grep -l "'<repo>'" origin/main -- infrastructure-cdk-cicd/lib/ | grep pipeline-stack`,
  e.g. qrate-recommender → `cicd-recommender-pipeline-stack.ts`, qrate-customer-service-webapp →
  `cicd-servejoy-pipeline-stack.ts`), then
  `git -C <core checkout> show origin/main:<that stack> | grep -n "<file basename>"`; plus any buildspec in
  the repo itself (`git ls-files | grep -i buildspec`, then grep each). When no stack names the repo
  (qrate-drinks-webapp: its deployed pipeline has no stack source), read the deployed CodeBuild project's
  buildspec (`aws codebuild batch-get-projects --names <project> --profile qrate-breakglass --query 'projects[0].source.buildspec'`);
  a file that cannot be found is never read as "no hit". No hit in any of them means it is skipped in CI;
  then read the commit message(s) for (a) and (b).
  **An EDITED DB harness must run in the DEPLOYED buildspec** (2026-12-08, Avi; `db-tests-skip-in-ci`,
  recurring; from core e1f1607d). Applies to every existing test file the diff EDITS that hits the
  `TEST_DATABASE_URL|_TEST_URL|_(DB|PG)_REQUIRED` grep above, not only new files. The stack source is not
  evidence: the CI CodeBuild project runs the buildspec deployed with the cicd stack, which can lag the repo.
  Check the deployed one. First list the CodeBuild projects the repo's dev pipeline runs:
  `aws codepipeline get-pipeline --name qrate-cicd-<repo>-dev --profile qrate-breakglass --query
  'pipeline.stages[].actions[].configuration.ProjectName' --output text` (core: `qrate-cicd-qrate-core-ci`;
  recommender: `qrate-cicd-qrate-recommender-deploy-dev`; most webapps: `…-deploy-dev`). Then, for each named
  project, `aws codebuild batch-get-projects --names <project> --profile qrate-breakglass --query
  'projects[0].source.buildspec' --output text | grep -c <file basename>`. Also grep core's deployed
  `qrate-cicd-qrate-core-ci` buildspec when core's stack runs this repo's DB tests (B11 above, e.g.
  recommender `test_knowledge_tags_pg.py`). `AccessDenied` (the `qrate` profile), `None`, an empty buildspec
  or `projectsNotFound` is UNRESOLVED, never a 0; resolve it or say so. Every resolved buildspec printing 0 ⇒
  it does not run in CI today. A 0 is a **P2** unless the commit message names the local re-run command with its
  result at the pushed sha AND who redeploys the cicd stack (or why the file stays out). *Why: e1f1607d edited
  `test_pos_gate_schema.py`, `test_pos_links_integration.py` and `test_pos_live_guard_schema.py`; none is in
  the deployed `qrate-cicd-qrate-core-ci` buildspec, and `test_waiter_pin_signin_db.py` /
  `test_table_checks_db.py` are in the stack source but not deployed, so their reds went unseen.*
  **A NEW DB file wired into the core stack names the cicd deploy that carries it** (2026-12-13, Avi;
  `db-tests-skip-in-ci`, recurring; from core de1084c9). When the diff ADDS a `*_DB_REQUIRED` /
  `TEST_DATABASE_URL` test file and wires it into `infrastructure-cdk-cicd/lib/cicd-core-pipeline-stack.ts`,
  the stack edit alone does not run it: the CI project runs the buildspec deployed with the cicd stack. The
  commit message names the deploy that carries it there — a `qrate-cicd-infra` execution (id) or a manual
  `cdk deploy` of the cicd app (who, when) — and never says "CI runs it" / "the CI stage runs it" until the
  deployed buildspec greps ≥ 1 for the file (the deployed-buildspec command above). A claim before that, or
  no named deploy, is a **P2**. **Trigger:** `git diff <base>..HEAD -- infrastructure-cdk-cicd/lib/cicd-core-pipeline-stack.ts | grep -E '^\+' | grep -oE 'test_[a-z0-9_]+\.py' | sort -u`
  (every name form the stack uses: `_db.py`, `_pg.py`, `_schema.py`, `_integration.py`, plain); keep each
  file that `git diff --diff-filter=A --name-only <base>..HEAD` lists AND whose content hits
  `TEST_DATABASE_URL|_TEST_URL|_(DB|PG)_REQUIRED`. For each kept file the message must match
  `grep -ciE 'qrate-cicd-infra|infrastructure-cdk-cicd.{0,40}deploy|cicd (stack|app) (re)?deploy'` (≥ 1),
  and must not match `grep -ciE '(CI|pipeline)( stage)? runs|CI runs it'` unless the deployed-buildspec
  count is ≥ 1. *Why: de1084c9 wired `test_waitlist_retention_db.py` into the stack and
  said "(CI stage runs it)"; the deployed `qrate-cicd-qrate-core-ci` buildspec did not contain it until the
  project was redeployed at 12:52, after the commit (reviewer P2, 2026-12-13). Dry-run on de1084c9: kept
  file `test_waitlist_retention_db.py`, named → 0, claim → 1 (hit). The fix was operational (the cicd
  redeploy), not a commit, so the control is a scratch commit (G16) with de1084c9's tree and a message
  saying the file "reaches the deployed CI buildspec with qrate-cicd-infra execution e5b86d7d": named → 1,
  claim → 0 (no hit). Over core `origin/main` history since 2026-11-25 the trigger keeps files of all three
  name forms it meets (`_db.py` c01c13aa, `_pg.py` d5e28c87, `_schema.py` 7dbb027e).*
- **B12 Import dedupe is count-aware** (2026-11-19, Avi; `import-dedup-drops-genuine-repeats`, recurring,
  from the bookkeeping-entries review). A bulk import that skips lines already saved must skip at most as
  many copies of a key as are ALREADY SAVED (a Counter, not a set), and must never dedupe lines within the
  batch itself — two identical real lines (same date, payee, amount) are two entries. Require a test that
  saves 1 and imports 2 identical lines and asserts exactly 1 is added.
- **B13 A new allergen writer must survive the legacy Dietary routes** (2026-12-02, Avi;
  `partial-junction-row-wipes-allergens`, recurring, from core d5e28c87 / recommender 2090de5, fixed in core
  4a2786dd). A diff (core or qrate-recommender) that adds a writer of `food_tags.allergens`, or of any other
  allergen store (`menu_item_dietary_tags`, `allergens_state`, an allergen suggestion that an accept turns
  into `food_tags.allergens`), must show that the legacy junction-rebuilding Dietary routes
  (`routes/owner_dietary.py`: `add_dietary_tags`, `bulk_update_dietary_tags`, `_sync_tag_array_to_food_tags`)
  cannot erase what it wrote: a test (real Postgres where a trigger is involved) that writes through the new
  path, then calls a legacy route on the same dish, and asserts the new value is still there. Not shown ⇒
  **P2**. **Trigger:** `git diff <base>..HEAD -- . ':!*/tests/*' ':!tests/*' | grep -nE '^\+.*allergen'` and
  read the hits for writes (UPDATE / INSERT / `jsonb_set` / `||` on an allergen store, or a key map that
  routes a value into one); for each writer, run
  `git diff <base>..HEAD -- '*tests*' | grep -nE '^\+.*(add_dietary_tags|bulk_update_dietary_tags|_sync_tag_array_to_food_tags)'`
  on the core diff of the same batch — no hit means it is not shown.
- **B14 A sweep or replay that re-sends a non-idempotent queued side effect waits out redelivery and is
  capped** (2026-12-10, Avi; `reenqueue-on-non-idempotent-push`, recurring; from core b5eb0d24, fixed in
  1556057e). Applies to any code the diff adds that re-enqueues or re-sends work another path already sent —
  a backstop sweep, a webhook-replay branch, a re-dispatch on retry — when the consumer is NOT idempotent
  (a Clover/POS order push, a payment capture, a notification). (a) The re-send window opens only after the
  queue's FULL redelivery span: `visibilityTimeout × maxReceiveCount + the consumer Lambda's timeout` (read
  them from the CDK stack, e.g. `pos-kitchenhub-stack.ts` outbound queue 120 s × 3 + client 60 s = 7 min).
  (b) It is **capped per item**: a one-shot window exactly one schedule tick wide, or a persisted attempt
  count — never "every tick while the row is missing", which turns one stuck push into a ticket per minute.
  (c) A replay branch never re-sends while the first send may still be in flight. Missing (a) or (b) ⇒
  **P2**; (c) ⇒ **P2**. Not needed once the consumer is provably idempotent (a claim/lease that turns a
  second send into a no-op), cited by file:line. **Trigger:**
  `git diff <base>..HEAD -- . ':!*tests*' ':!*test_*' | grep -nE "^\+.*(INTERVAL '[0-9]+ (second|minute)s?'|send_message\(|_dispatch[A-Za-z_]*\(|\b(re)?push_order\b)"`,
  then for each re-send read its window against the consumer queue's settings. *Why: b5eb0d24's
  `UNPUSHED_SQL` re-sent Uber orders with no push row once they were 3 minutes old
  (`ubereats_processor.py:1172`), inside the outbound queue's ~7-minute redelivery span
  (`pos-kitchenhub-stack.ts:212,215`), every minute for 30 minutes — while the Clover push re-sends a `sent`
  row — so one slow push could put many tickets in the kitchen.*

- **B15 Fixture provisioning isolates each fixture and creates the accounts first** (2026-12-10, Avi;
  `fixture-provision-one-failure-stops-all`; from core canary-bootstrap 1c7e592a, fixed in 528b6057; applies
  equally to qrate-canary setup scripts). A provisioner the diff adds or changes that creates several
  fixtures (restaurants, tables, devices, menus) and the accounts that use them must (a) create the accounts
  BEFORE any fixture write, and (b) run each fixture in its OWN try/except, collecting the error under that
  fixture's name and carrying on, so the result reports success or failure PER FIXTURE (e.g.
  `fixture_errors: {name: error}`). One try around the whole loop, or a loop body with no try, lets the first
  failure stop every later fixture and every account ⇒ **P2**. **Trigger:**
  `git diff <base>..HEAD -- . ':!*tests*' ':!*test_*' ':!*__tests__*' | grep -nE '^\+[[:space:]]*for [A-Za-z_, ]+ in [A-Za-z_.]*(FIXTURE|fixture|SEED|seed)[A-Za-z_]*|^\+.*for \((const|let) [^)]* of [A-Za-z_.]*(FIXTURE|fixture|SEED|seed)'`,
  then read each loop: is its body in a per-item try that records the item's error, and are the account
  calls (`_provision_cognito_user`, `admin_create_user`, …) before it? *Why: 1c7e592a looped
  `for … in FUZZ_FIXTURES` (`handler.py:5124`) with no per-fixture try and created the 5 accounts after the
  loop (`:5136`); one fixture's `CheckViolation` (fuzz-online's live-tickets write) rolled back and skipped
  Fuzz Online, Fuzz POS and all 5 accounts, reported as one `fuzz_error`.*
- **B16 A scoping guard acts only when EVERY target it names is in its allow-list** (2026-12-10, Avi;
  `scoping-guard-any-match-acts`; from core chaos a89acd3d / b1e7b263, fixed in 528b6057 / 4c05acd2). A guard
  that limits an action to allowed targets (the chaos plan's restaurants, a fuzz/test fixture list, a
  canary allow-list, a migration's restaurant scope) collects EVERY restaurant id the request names — path
  (any segment, not only a `restaurants/{id}` position), path and query params, JSON body — and treats any id
  NOT in the allow-list as foreign: it does not act. An any-overlap test (`ids & allow`, `.intersection`,
  `.some(…)`, `any(…)`) lets a mixed request (one allowed id plus a foreign one) through ⇒ **P1**. **Trigger:**
  `git diff <base>..HEAD -- . ':!*tests*' ':!*test_*' ':!*__tests__*' | grep -nE "^\+.*([])a-z_'] & [a-z_(]|\.intersection\(|isdisjoint\(|\.some\(|\bany\()"`,
  then read each hit that decides whether to act on a target: it must be a subset test (`ids <= allow`,
  `not (ids - allow)`, `.every(…)`), with a test that sends one allowed and one foreign id and asserts no
  action. *Why: a89acd3d's `qrate_chaos` faulted a tagged request when
  `ids & plan['restaurants']` was non-empty (`lambda_entry.py:72`), so a request naming a plan restaurant and
  a real one was faulted; 4c05acd2 also had to treat a non-plan UUID in ANY path segment as foreign
  (`/diner/cocktail-catalog/<id>`).*
- **B17 A new real-DB CI step is cited as rerun at the exact commit being pushed** (2026-12-10, Avi;
  `db-step-evidence-stale-sha`, recurring with A6db; from the core D5 review round 3, 1c7e592a..4c05acd2).
  A diff that adds a schema-integration or real-Postgres step to a pipeline (core
  `infrastructure-cdk-cicd/lib/cicd-core-pipeline-stack.ts` `schemaIntegrationScript`, or any CI buildspec)
  or a new DB-backed test file it runs must cite that step's command and pass count from a rerun at the
  sha being pushed: in the brief as the reviewed HEAD sha (after the final rebase — a commit message cannot
  name its own sha, so it says "at this commit" with the count). A run "at the previous commit <sha>", at a
  pre-rebase sha or on a long-lived DB (A6db) is not evidence ⇒ **P2**, and the reviewer runs the step
  itself; a red step ⇒ **P1** (A6). **Trigger:**
  `git diff <base>..HEAD -- infrastructure-cdk-cicd/ '*buildspec*' | grep -nE '^\+.*pytest'` — any hit; then
  `git log --format=%B <base>..HEAD | grep -niE 'previous commit|at [0-9a-f]{7,40}|passed'` and compare each
  cited sha with HEAD. *Why: 4c05acd2 wired `test_fuzz_fixtures_db.py` into the schema-integration script
  (`cicd-core-pipeline-stack.ts:469`) citing "Local run at the previous commit c15440c3 … 5 passed", not a run
  at the pushed commit; round 3 had to rerun it.*
- **B18 A server-side price rule matches the patron card for every option kind** (2026-12-13, Avi YES
  2026-12-11; `server-option-price-diverges-from-patron-card`, from core 6b435d82 / d8e19246). When core
  computes or re-computes what a line costs (base, sides, add-ons, modifiers, choices, wine servings,
  suggestion offers), each option kind must be priced exactly as the patron card shows it, and the commit
  message or brief cites the card code (file:line in qrate-patron-webapp `origin/main`) for each kind it
  prices. Today's card rules: an "Includes" / "Choose one" side with `price_override` NULL is FREE (the card
  charges `price_override ?? 0`, never the side dish's own price); an add-on with override `0` is FREE and
  with override NULL costs its own price. A test per kind asserts the stored price equals the card's (a
  free side, a 0 add-on, a NULL add-on at minimum). A kind priced without a card citation or a test ⇒
  **P2**; a kind that charges a different amount than the card ⇒ **P1** (the bill disagrees with the menu
  the guest ordered from). **Trigger:**
  `git diff <base>..HEAD -- backend layers ':!*/tests/*' | grep -nE '^\+.*(price_override|COALESCE\([^)]*price|_line_pricing|resolve_base|unit_price *=)'`
  — any hit ⇒ `git log --format=%B <base>..HEAD | grep -ciE '(^|[^a-z])card([^a-z]|$)|\.tsx?([^a-z]|$)'`
  (0 = the card is neither named nor cited) and read the tests for one case per kind. *Why: the review of d8e19246's first version found `_server_price_line`
  charging a NULL-override (free) side at `COALESCE(price_override, mi.price)`: Burger $18 + free rice ($4)
  stored $22. 6b435d82, which introduced server pricing, cited no card code. Dry-run: the trigger on
  6b435d82 → 27 diff hits, card check → 0 (hit); control on the fix d8e19246 → 10 diff hits, card check → 3
  (no hit). On core `origin/main` the trigger's pattern matches 403 lines, in every existing form
  (`price_override` 322, `COALESCE(…price` 93, `_line_pricing` 10, `resolve_base` 6, `unit_price =` /
  `unit_price=` 11).*

- **B19 A guard whose identity the caller passes in is tested through the REAL handler or dispatch** (2026-12-13,
  Avi; `missing-test-new-logic`, recurring; from core d154cf96, the canary_scope owner guard, B5 review). When a
  diff adds a guard parameter that names who is acting (`subject`, `actor`, `caller`, `principal`, `user_id`,
  `owner_id`, `staff_id` …) and that defaults to `None` or is otherwise optional, the guard fails open whenever
  a caller forgets to forward it. A unit test that calls the route function with the argument set proves
  nothing about that. The diff therefore includes a test that goes through the real entry point
  (`handler.handler(event, …)`, `lambda_handler`, the route table / dispatcher) with a real token, and that test
  goes RED when the forwarding is removed — the reviewer deletes the keyword argument at the call site and runs
  it. No such test, or one that stays green with the forwarding removed ⇒ **P2**. **Trigger:**
  `git diff <base>..HEAD -- . ':!*/tests/*' ':!*test_*' | grep -nE '^\+.*def [a-z_]+\(.*[(,] *(subject|actor|caller|principal|sub|user_id|owner_id|staff_id)[a-z_]*(: *[]A-Za-z_.[| ]+)? *= *None'`
  (also read multi-line `def` signatures the diff adds); for any hit,
  `git diff <base>..HEAD -- ':(glob)**/tests/**' | grep -cE '^\+.*(lambda_handler|handler\.handler|_dispatch|route_request|dispatch_route)\('`
  — 0 is the finding, and a non-zero count is mutation-checked as above. *Why: the reviewed version of
  d154cf96 added `create_admin_owner(body, subject: Optional[str] = None)` (`routes/admin_owners.py`), whose
  canary guard is skipped when `subject` is None, with only route-level tests; nothing pinned that
  `handler.py` forwards the token subject (reviewer P2). d154cf96 as pushed adds the dispatch test in
  `tests/test_handler.py`.*
- **B20 A query or function that a fuzz / chaos test hooks onto changes together with the hook** (2026-12-17,
  Avi YES 2026-12-17; `fuzz-barrier-regex-misses-edited-sql`; from core 1fa0b597, fixed in aec5496e). The chaos-D2 models park
  an actor by matching the SQL text it executes (`h.HOOKS.add('<actor>', <regex>, park)` in
  `tests/fuzz_d2/models/*.py`), and other fuzz / chaos tests `monkeypatch` / `patch` route functions by name.
  When a diff edits a query a hook regex matched, or renames, moves or re-signs a patched function, the hook moves
  in the SAME diff, and the fuzz / chaos suites that use it are run at HEAD (A6db: a fresh Postgres) with the
  summary line in the brief. A regex that stops matching only shows on a real database: the race model never
  parks its actor, so the seeds red when the DB step runs and test nothing where it is skipped. Hook left behind
  ⇒ **P1**. **Trigger** (from core's root; collects
  every SQL-shaped regex passed to a hook registration in a fuzz / chaos test file — a `HOOKS.add` or `FAULTS.arm`
  pattern, a `Writer(...)` read, given inline or as a module constant such as `OWNER_READ` — and prints each one that matches a changed source file FEWER
  times at HEAD than at base; only hook registrations are collected, as below):
  `python3 - <base> HEAD <<'EOF'`
  `import ast,re,subprocess as s,sys`
  `b,h=sys.argv[1:3]; g=lambda *a: s.run(['git',*a],capture_output=True,text=True).stdout`
  `src=[x for x in g('diff','--name-only',f'{b}..{h}','--','backend','layers').split() if x.endswith('.py') and '/tests/' not in x]`
  `P={}`
  `for f in [f for f in g('ls-tree','-r','--name-only',h).split() if f.endswith('.py') and re.search(r'tests/(fuzz_|test_fuzz_|[^/]*chaos)',f)]:`
  `  t=ast.parse(g('show',f'{h}:{f}')); c={x.id:n.value.value for n in t.body if isinstance(n,ast.Assign) and isinstance(n.value,ast.Constant) for x in n.targets if isinstance(x,ast.Name)}`
  `  for n in ast.walk(t):`
  `    for a in (n.args if isinstance(n,ast.Call) and getattr(n.func,'attr',getattr(n.func,'id','')) in ('add','arm','Writer') else []):`
  `      p=a.value if isinstance(a,ast.Constant) else c.get(getattr(a,'id',''))`
  `      if isinstance(p,str) and re.search(r'SELECT|FROM|WHERE|JOIN|UPDATE|INSERT|pg_advisory',p): P.setdefault(p,f'{f}:{n.lineno}')`
  `for p,loc in P.items():`
  `  for x in src:`
  `    try: m=[len(re.findall(p,g('show',f'{r}:{x}'))) for r in (b,h)]`
  `    except re.error: break`
  `    if m[1]<m[0]: print('HOOK',loc,x,m)`
  `EOF`
  — each `HOOK` line is the finding unless the same diff edits that pattern. Only the hook registrations are read:
  `HOOKS.add`, `FAULTS.arm` and `Writer(...)` (2026-12-17.4; reading every call's SQL-shaped argument made
  `sql.replace('FROM orders WHERE', …)` in `fuzz_d2/models/mk_upi.py:140` a pattern and printed a false HOOK on core
  1e221f30). A new registration helper is added to that tuple in the same diff, or the drop is intended and the
  seeds' fresh-Postgres run is cited. For `monkeypatch` / `patch` targets, `git diff <base>..HEAD -- backend layers ':!*/tests/*' | grep -oE '^-[[:space:]]*def [A-Za-z0-9_]+'`
  and `git grep -n '<name>' HEAD -- ':(glob)backend/**/tests/**/*fuzz*' ':(glob)backend/**/tests/*chaos*'` for
  each removed name (a patch of a missing name raises, so running the suites is the proof). *Why: 1fa0b597 (pay
  at the front desk) added a plain `payment_requested_at` column to the owner status lock in
  `routes/owner_orders.py`; `OWNER_READ` in `tests/fuzz_d2/models/race.py` allows only `to_jsonb(orders) ->> '…'`
  columns after `upi_paid_at`, so the barrier never fired (reviewer P1: chaos-D2 DB step 5 failed / 50 passed at HEAD). aec5496e read the
  column through `to_jsonb` to match. Dry-run in the G16 commit message.*
- **B21 A CI/CD stack change names who deploys it and, once deployed, that deploy's id** (2026-12-17, Avi;
  `ci-step-not-live-until-cicd-deploy`; from core 3c8ca723). A change to `infrastructure-cdk-cicd/lib/` or to a
  buildspec it deploys — a new real-database CI step first of all, but any CI step, env var or project setting —
  does nothing until the cicd stack itself is deployed: a push only queues a `qrate-cicd-infra` run that waits at
  `Approve-Infra`, or someone runs `cdk deploy` of the stack by hand. Until then the step is NOT live, and CI
  results that "include" it are not evidence. The commit message therefore (a) names ONE deployer — a person or a
  session ("Avi deploys QRateCicdCorePipeline after this push"), never "whoever next deploys", "the next manual cdk
  deploy" or nobody — and (b) either gives the deploy's id when it has already run (the CloudFormation stack ARN
  `arn:aws:cloudformation:us-east-1:<acct>:stack/QRateCicd…/<uuid>` with its `UPDATE_COMPLETE` time, or the
  `qrate-cicd-infra execution <id>`) or says in plain words that the step is NOT live until that deploy. The
  builder's final report gives the id once the deploy has run. No named deployer, no not-live statement without an
  id, or a "CI runs it" / "now live" claim without an id ⇒ **P2**. Extends B11's "names the cicd deploy" paragraph
  (which accepts a mention of a deploy) to every repo and every CI/CD stack change. **Trigger** (bash, from core's
  root; `M` is the message with line breaks turned into spaces, `n` counts added code lines):
  `n=$(git diff <base>..HEAD -- infrastructure-cdk-cicd/lib '*buildspec*.yml' | grep -E '^\+[^+]' | grep -cvE '^\+[[:space:]]*(//|/?\*|#|$)')`;
  `M=$(git log --format=%B <base>..HEAD | tr '\n' ' ')`;
  id `=$(printf '%s' "$M" | grep -oiE 'arn:aws:cloudformation:[a-z0-9-]+:[0-9]{12}:stack/QRateCicd[A-Za-z]*/[0-9a-f-]{36}|qrate-cicd-infra( pipeline)? execution:? *[0-9a-f]{8}' | wc -l)`;
  unnamed `=$(printf '%s' "$M" | grep -oiE '(whoever|whichever [a-z]+|someone|anyone|the next [a-z]+)[^.]{0,40}deploy|deploy[^.]{0,40}(whoever|someone|anyone|tbd)' | wc -l)`;
  named `=$(printf '%s' "$M" | grep -oE '\b[A-Z][a-z]+ (will )?(re)?deploys?\b|[Dd]eploy(ed|s)? by [A-Z][a-z]+|this session (will )?(re)?deploys?' | wc -l)`;
  notlive `=$(printf '%s' "$M" | grep -oiE 'not (yet )?(live|in the deployed)|not (yet )?(run|running) in CI|NOT (yet )?(deployed|done)|takes effect (only )?(on|after|when|once)|live once' | wc -l)`;
  claim `=$(printf '%s' "$M" | grep -oiE '(CI|pipeline)( stage)? runs|CI runs it|(is|now) live' | wc -l)`
  — the finding is `n ≥ 1` AND `id = 0` AND (`unnamed ≥ 1` OR `named = 0` OR `notlive = 0` OR `claim ≥ 1`); the
  reviewer then reads that the named deployer is a real person or session. With `id ≥ 1` the reviewer checks the id
  is real (`aws cloudformation describe-stacks --stack-name <name> --profile qrate` shows that stack id and an
  `UPDATE_COMPLETE` no older than the change, or `aws codepipeline get-pipeline-execution --pipeline-name
  qrate-cicd-infra --pipeline-execution-id <id>` is `Succeeded`). *Why: 3c8ca723 wired
  `test_payout_profiles_db.py` into the core CI step and said "owner: Avi / whoever next deploys the cicd app";
  its `qrate-cicd-infra` run 40304e45 queued behind an unapproved 12-13 run at `Approve-Infra`, so the step was not
  live until a manual `cdk deploy` of QRateCicdCorePipeline on 2026-12-17 (stack
  `…:stack/QRateCicdCorePipeline/7a17df70-7a60-11f1-9ca1-0affc0ecee47`, `UPDATE_COMPLETE` 02:18:45Z). Dry-run in
  the 2026-12-17.3 gate commit message.*
- **B22 One logical change written to a secret store AND the database cannot leave the secret newer than the row**
  (2026-12-17, Avi; `secret-store-db-write-skew`; from core 3c8ca723). When code writes AWS Secrets Manager (or
  any secret store) and a database row for the same logical change — payout bank details, POS / Plaid / Clover
  tokens, API keys — a failed or rolled-back database commit must not leave the secret holding details the row
  does not describe (a bank account the masks, the audit trail and the admin review never saw). Order or version
  the writes: write the new secret VERSION first and point the row at it only in the committing transaction (pin
  `VersionId` in the row and read with it, or stage it under a label such as `AWSPENDING` and move `AWSCURRENT`
  only after the commit). A compensating "put the previous secret back" after a DB error does not count: it does
  not run when the COMMIT itself fails (it runs as the `with` block exits, after the restore's `try`), it can fail, and
  it races a concurrent writer. A secret write that is not versioned or staged, with the database write after it
  ⇒ **P1** (data integrity on a money or credential path). **Trigger:**
  `git diff <base>..HEAD -- . ':!*/tests/*' ':!*test_*' ':!*.test.*' ':!*.spec.*' | grep -nE '^\+.*(\.(put_secret_value|create_secret|update_secret)\(|(PutSecretValue|CreateSecret|UpdateSecret)Command)'`
  — any hit, and the same diff also writes the database
  (`… | grep -cE '^\+.*(INSERT INTO|UPDATE [a-z_]+ SET|\.commit\(\)|ON CONFLICT)'` ≥ 1), then
  `… | grep -cE '^\+.*(VersionId|version_id|VersionStages|AWSPENDING|AWSCURRENT|ClientRequestToken)'` — 0 is the
  finding; a non-zero count is read: the row must take the version id inside the transaction that commits, and
  every reader must ask for that version (or for `AWSCURRENT` set only after the commit). *Why: 3c8ca723's
  `routes/_payout_custody.py:83,92` (`create_secret` / `put_secret_value`, no version) is called by
  `payout_profiles.py` `_write_secret` before `store.update` inside `get_db_cursor()`; on a DB error it writes the
  previous secret back (`_restore_secret`), but a failed COMMIT at the end of the `with` skips that, so the secret
  can hold a new bank account while the row, masks and audit say the old one. Dry-run in the 2026-12-17.3 gate
  commit message.*
- **B23 A batch job that selects with `LIMIT n` moves a failing row behind the others and caps its retries**
  (2026-12-18, Avi YES 2026-12-18; `sweep-head-of-line-starvation`, recurring; from qrate-core c4d1c215, fixed in
  9aed6ff1). A sweep, release, re-alert or retry job that reads `ORDER BY <key> LIMIT n` serves the same n rows
  every run unless each one it could not finish changes its sort key. So on EVERY failure path — an exception
  before the attempt counter moves, a `continue`, an early `return 'retry'`, a context / credentials load that
  raises — the row (a) gets its sort key bumped (`updated_at = NOW()`, `next_attempt_at = NOW() + backoff`) and (b)
  is counted against a cap that ends in a terminal state a person sees (failed + alert). The diff names, for each
  such query, its ORDER BY and the counter. n permanently failing rows that block every other row ⇒ **P2**
  (**P1** when the starved rows are money or order releases). **Trigger** (bash; SQL `LIMIT` in any form —
  `LIMIT 10`, `%s`, `%(name)s`, `$1`, `:n`, `{CONST}` — and ORM `.limit(`):
  `git diff -U0 <base>..HEAD -- . ':!*test*' ':!*__tests__*' ':!*.spec.*' ':!e2e/*' ':!*.md' | awk '/^\+\+\+ /{f=substr($0,7)} /^@@/{split($3,a,","); n=substr(a[1],2)+0; next} /^\+/{ if (($0 ~ /[Ll][Ii][Mm][Ii][Tt][ \t]+([0-9]+|%s|%\(|\$[0-9]+|:[a-z_]+|\?|\{)/ || $0 ~ /\.limit\(/) && $0 !~ /^\+[ \t]*(#|\/\/|\*)/) print f":"n": "$0; n++ }'`
  — it lists every `LIMIT` line the diff adds, with file:line. Each listed query whose job can leave a failed row
  with its sort key unchanged or uncounted is the finding; read every failure path of the loop that consumes it.
  *Why: c4d1c215's `_due` (`online_ordering/deferred.py:231`, `ORDER BY c.updated_at LIMIT %s`) fed release_one;
  `load_context` raising before the attempts cap left those rows retrying forever and starved every other
  restaurant's releases (reviewer P2, 2026-12-18). 9aed6ff1 counts the run in `release_context_attempts` and moves
  the row behind. The same review of 9aed6ff1 found `realert_failed` (`LIMIT 10` by `updated_at`, added in
  c4d1c215) not moving an un-alerted row back (P3). Dry-run in the 2026-12-18.4 gate commit message.*
- **B24 A CHECK-constrained literal or a new state-machine module is tested against a real database, not only
  mocks** (2026-12-18, Avi YES 2026-12-18; `missing-real-db-test`, recurring; from the reviewer-blocked draft of
  qrate-core c4d1c215, which shipped the fix). A mock of `get_db_cursor` accepts any SQL, so a literal the column's
  `CHECK (… IN (…))` refuses, or a compare-and-set transition that matches no row, passes every unit test and fails
  only on a live write. So: (a) every literal the diff writes into a CHECK-constrained column is in that CHECK's
  list in `SCHEMA_SQL` / `E2E_SEED_SQL` at HEAD (widening the list follows B3 and the "Widening a CHECK" trap); and
  (b) a diff that adds such writes, or a new state-machine module (status / state moved by compare-and-set
  `UPDATE … WHERE state = %s`), carries a real-Postgres test of those writes and transitions, wired into a
  `*_DB_REQUIRED` CI step (B11, B17). A literal outside its CHECK ⇒ **P1**; no real-DB test for the writes or the
  transitions ⇒ **P2**. **Trigger** (python; qrate-core; `UPDATE … SET col = 'literal'` only — parameterised
  writes, INSERT literals and kwargs helpers such as `_set(id, status='failed')` are read by hand):
  `python3 - <base> HEAD <<'EOF'`
  `import re,subprocess as s,sys`
  `b,h=sys.argv[1:3]; g=lambda *a: s.run(['git',*a],capture_output=True,text=True,errors='replace').stdout`
  `sc=g('show',f'{h}:backend/lambdas/database-init/src/handler.py'); chk={}`
  `heads=[(m.start(),m[1].lower()) for m in re.finditer(r"(?:CREATE TABLE(?: IF NOT EXISTS)?|ALTER TABLE(?: IF EXISTS)?(?: ONLY)?)\s+(\w+)",sc)]`
  `for m in re.finditer(r"CHECK\s*\(\s*(?:\(?\w+\)? IS NULL OR\s+)?\(?(\w+)\)?(?:::text)?\s+IN\s*\(([^)]*)\)",sc,re.S):`
  `  t=[n for p,n in heads if p<m.start()]`
  `  if t: chk.setdefault((t[-1],m[1]),set()).update(re.findall(r"'([^']*)'",m[2]))`
  `ws=set()`
  `for f in g('diff','--name-only','--diff-filter=AM',f'{b}..{h}','--','backend/*.py',':!*tests/*',':!*/database-init/*').split():`
  `  add=set(); n=0`
  `  for l in g('diff','-U0',f'{b}..{h}','--',f).splitlines():`
  `    m=re.match(r'@@ -\S+ \+(\d+)',l)`
  `    if m: n=int(m[1]); continue`
  `    if l.startswith('+') and not l.startswith('+++'): add.add(n); n+=1`
  `  src=g('show',f'{h}:{f}')`
  `  for m in re.finditer(r"UPDATE\s+(\w+)(?:\s+\w+)?\s+SET\s+(.*?)(?=\bWHERE\b|\bRETURNING\b|\"\"\"|'''|;)",src,re.S):`
  `    a=src[:m.start()].count('\n')+1; z=a+m[0].count('\n')`
  `    if not add & set(range(a,z+1)): continue`
  `    for col,lit in re.findall(r"\b(\w+)\s*=\s*'([A-Za-z0-9_]+)'",m[2]):`
  `      if (m[1].lower(),col) in chk: ws.add((f,a,m[1].lower(),col,lit))`
  `for f,a,t,col,lit in sorted(ws):`
  `  if lit not in chk[(t,col)]: print(f'NOT-ALLOWED {f}:{a}: {t}.{col} = {lit!r} is outside its CHECK list')`
  `dbt=[x for x in g('diff','--name-only','--diff-filter=AM',f'{b}..{h}','--','*test*.py').split() if re.search(r'_DB_REQUIRED|TEST_DATABASE_URL',g('show',f'{h}:{x}'))]`
  `if ws and not dbt: print(f'NO-REAL-DB-TEST: the diff writes literals into CHECKed columns ({", ".join(sorted({t+"."+c for _,_,t,c,_ in ws}))}) and no added/edited test file reads TEST_DATABASE_URL / *_DB_REQUIRED')`
  `EOF`
  — each NOT-ALLOWED line is a P1 finding; NO-REAL-DB-TEST is the P2. A state-machine module with no literal
  `UPDATE` is read by hand for (b). *Why: c4d1c215's blocked draft wrote `orders.cancel_reason = 'card_declined'`,
  which `orders_cancel_reason_check` refuses, and tested the release only through mocks (reviewer P1 + P2,
  2026-12-18). c4d1c215 moved the reason to `cancellation_reason_code` (no CHECK list) and added 7 real-Postgres
  tests in `tests/test_owner_cancel_online_db.py`, run by the COMMISSION_DB_REQUIRED step. Dry-run in the
  2026-12-18.4 gate commit message.*
- **B25 Core CI plus the tests a diff adds stays under the CodeBuild timeout, with headroom** (2026-12-19, Avi YES
  2026-12-19; `ci-duration-over-timeout`; from the 2026-12-19 core dev CI at 0c296b03, which hit the old 45 min limit
  (BUILD TIMED_OUT) while the backend suite plus the real-Postgres block took 39-41 min). A CodeBuild project that
  runs past its `timeout` is killed, so the stage goes red with no test failing, and every later push queues behind a
  red CI. A diff that adds tests, a real-DB step (B11, B17) or a CI step to qrate-core, or that edits
  `infrastructure-cdk-cicd/lib/cicd-core-pipeline-stack.ts`, therefore (a) states in the commit message or the brief
  the SLOWEST of the last five Succeeded core CI runs, in minutes, and the minutes the added tests take locally, and
  (b) keeps that slowest run (plus the added minutes) at or under 80% of the CI project's `timeout`. Over 80%
  ⇒ **P2**; at or over 100% of the timeout ⇒ **P1**; raising the timeout is a CI/CD stack change and follows B21
  (named deployer, deploy id). A diff that only RAISES the timeout does not need its own added-minutes figure.
  **Trigger** (bash; run in qrate-core's root after `git fetch`; `f` is the stack file at the ref under review, `p` the
  dev pipeline; `AdminUser` cannot read CodeBuild, so the durations come from CodePipeline):
  `f=infrastructure-cdk-cicd/lib/cicd-core-pipeline-stack.ts; p=qrate-cicd-qrate-core-dev`
  `t=$(awk "/new codebuild.PipelineProject\(this, 'CiProject'/{a=1} a&&/timeout: cdk.Duration.minutes\(/{match(\$0,/minutes\([0-9]+\)/); print substr(\$0,RSTART+8,RLENGTH-9); exit}" "$f")`
  `aws codepipeline list-action-executions --pipeline-name "$p" --profile qrate --max-items 60 --output json --query 'actionExecutionDetails[?stageName==`CI`].[status,startTime,lastUpdateTime,output.executionResult.externalExecutionSummary]' | python3 -c 'import json,sys,datetime as D;r=json.load(sys.stdin);t=sys.argv[1];f=D.datetime.fromisoformat;s=[x for x in r if x[0]=="Succeeded"][:5];[print("CI-HEADROOM: TIMED_OUT run started",x[1],"(P1: that CI run was killed by the CodeBuild timeout)") for x in r[:5] if "TIMED_OUT" in (x[3] or "")];d=max([round((f(b)-f(a)).total_seconds()/60) for _,a,b,_ in s] or [0]);print("CI-HEADROOM: unreadable (timeout not found in the stack file)") if not t.isdigit() else print("CI-HEADROOM: unreadable (%d rows)"%len(s)) if len(s)<5 else print("CI-HEADROOM: slowest recent CI run %d min is over 80%% of the %s min CodeBuild timeout"%(d,t)) if d>int(t)*8//10 else None' "$t" || echo "CI-HEADROOM: unreadable (0 rows)"`
  — a printed CI-HEADROOM line is the finding: "slowest recent CI run" is P2 (P1 when it is at or over the timeout),
  "TIMED_OUT run" is P1 (a CodePipeline CI row with status Failed whose summary says BUILD_TIMED_OUT, among the last
  five CI executions of any status), "unreadable" means fewer than five Succeeded CI rows were read (or the aws call
  or the timeout lookup failed), so the headroom is unknown, not fine: read the pipeline by hand and say so in the
  review. The reviewer then reads that the message gives the added-test minutes. Not pinned to a diff: it measures the pipeline as it stands, so run it on
  EVERY diff that matches the paths above. *Why: 0c296b03's CI ran 45+ min against the 45 min limit; the limit was
  raised to 60 (core cicd stack, 2026-12-19) and the last eight Succeeded runs took 42-47 min, so 47 min sits one
  minute under the 48 min line, and the next heavy DB test crosses it. Dry-run in the 2026-12-19.5 gate commit
  message. 2026-12-19.6 (reviewer P3s of that round): the first trigger printed nothing when fewer than five Succeeded
  rows were read and ignored a timed-out run, which CodePipeline reports as status Failed with
  `BUILD_TIMED_OUT` in `externalExecutionSummary`; both now print a CI-HEADROOM line. Dry-run in the 2026-12-19.6
  gate commit message.*

## C. Webapps (owner / admin / patron / waiter / wine / landing)

- **C1 Shared types from `@qrate/shared`**, never local `@/types` for shared models (owner).
- **C2 `data-testid` on new interactive elements**; E2E selectors use testids/roles, never text/CSS.
- **C3 E2E specs follow the 10 rules** in `deployment-traps.md` (trailing-slash URL regex, no CSS
  `[value=]` on controlled inputs, no `**/` in JSDoc, unconditional sync-points, guard optional data).
- **C4 E2E tables ≥ 9900**; owner E2E pinned to Farm+Oak; cleanup restores shared state AND reads it
  back (see E4).
- **C5 Fonts self-hosted** — no `next/font/google` or Google `/l/font?kit=` (CodeBuild flake).
- **C6 Submodule pointer.** `packages/shared` bump is intentional and the turbo input override still exists.
  The pointed-to submodule commit must already be on the SUBMODULE's own remote. Check that remote directly,
  never via `git -C packages/shared ...` (in a fresh worktree the submodule is not initialised and git
  silently runs in the SUPERPROJECT): take the url from `.gitmodules`
  (`git config -f .gitmodules submodule.packages/shared.url`) and check it READ-ONLY in a throwaway bare repo
  under the scratchpad: `git init --bare <tmp>`, `git -C <tmp> fetch --no-tags <url> main`, then
  `git -C <tmp> merge-base --is-ancestor <pointer> FETCH_HEAD` (exit 0 = on the remote). Never run
  `submodule update --init` in a review checkout; an unfetched sha errors, which is not a "no".
  A pointer to a local-only or soon-to-be-rebased commit is **P1**: the pre-push rebase gives it a new SHA
  and the superproject's dev CI submodule fetch fails ("not our ref"). Push the submodule FIRST, then point
  the superproject at the pushed SHA (see G14).
- **C7 A control that changes what it does or what it covers ⇒ every E2E that drives it moves in the same
  commit** (2026-11-12, Avi; `stale-e2e-assert-after-ui-change`, recurring). When a shared control changes
  behaviour, renders something new on top (a dropdown, an overlay), or loses/renames a testid, grep `e2e/`
  (and the canary repo) for every spec and helper that drives it and confirm each later click/assert still
  works — e.g. a header search that now opens a results list over the page needs every "type, then click a
  row" spec to close the list first. A spec that switches editor sections must re-select the section before
  using a field that lives in another one.
- **C8 Rendered TEXT changes ⇒ grep the canary for that text before PASS** (2026-11-15, Avi;
  `stale-e2e-assert-after-ui-change`, recurring). When an element keeps its testid but what it RENDERS
  changes (a label dropped for an icon, a value reformatted), run
  `git -C qrate-canary grep -n '<testid>' origin/main` and check every `toContainText` / `toHaveText` on it
  (and the same in `e2e/`). Each one is fixed in the same release (with the canary proven on demand), or the
  diff keeps the old text reachable (e.g. screen-reader text beside the icon). *Why: the owner wine price
  became icon + amount and canary owner-menu-bulk-actions still read "Glass $11.00".*
- **C9 Shared menu-manager changes made for the owner workspace stay workspace-only** (2026-11-15, Avi;
  `ungated-classic-change`, recurring). A `packages/shared` menu-manager change written for the owner Menus
  workspace is guarded by `useBuilderWorkspace()` / `workspaceMode` / `rowChrome` unless the brief says the
  classic builder (admin, waiter) changes too. Check the classic `MenuManagerClient` props still reach the
  old path. *Why: grip-only sub-category drag first landed ungated and would have changed admin and waiter
  on their next submodule bump.*
- **C10 A testid that is new, renamed or newly rendered somewhere ⇒ grep `e2e/` (and the canary) for ABSENCE
  asserts and wide selectors on it** (2026-11-21, Avi; `stale-e2e-assert-after-ui-change`,
  `e2e-contradictory-assertion-after-ui-change`, recurring). **Trigger:** any `+`/`-` line that carries a test
  id in ANY spelling — `data-testid`, a `testId=` / `dataTestId=` / `*TestId=` prop handed to a shared component,
  `accessibilityIdentifier` — or any changed line that alters WHEN or WHERE an element carrying one renders
  (its `&&` / ternary / `if … return null` / `hidden` condition, or mounting it in a new window or state).
  Run `git diff <base>..HEAD | grep -nE '^[+-].*([dD]ata-?[tT]est-?[iI]d|[tT]est[iI]d=|accessibilityIdentifier)'`,
  then read the diff for condition-only changes. A pre-existing id rendered somewhere new counts: in 8491275a
  `testId="mw-groups-modal-required"` (a prop, not `data-testid`) was newly shown in the Custom group window,
  and an owner E2E asserted it absent. A templated id (`` data-testid={`mw-item-groups-row-${tk}`} ``) creates a
  family, so treat it as a prefix.
  **Data-only family members** (2026-11-22, Avi; deferred P3 from the 21.1 review): a family also gains a
  member when a diff only adds an entry (or renames a key) in an array, map, object, enum or union that
  feeds a templated id — adding `['notes', 'Notes']` to the tab list in `MappingDrawer.tsx` that renders
  `` tid(`tab-${key}`) `` creates `bk-config-tab-notes` (prefix from the `PnlView` caller; `bk-mapping-` by default) with no testid on
  any changed line. So also run
  `git diff --name-only <base>..HEAD | xargs git grep -lE '(est-?[iI]d|tid\().*\$\{' HEAD --` (touched files
  that render a templated id) and read every `+`/`-` data-entry line in them; for an entry changed in a
  different file (a constants module), `git grep -n '<CONST_NAME>' HEAD` and check whether a consumer
  renders a templated id from it. The reviewer resolves the family prefix (follow helpers such as
  `tid = s => \`${testIdPrefix}-${s}\`` and the caller's `testIdPrefix`) and searches it as below.
  For every id the trigger finds, search the repo's `e2e/` specs and helpers
  (and `git -C qrate-canary grep -n … origin/main` if canary specs drive that surface) for (a) assertions that
  it is ABSENT — `toHaveCount(0)`, `not.toBeVisible()`, `not.toBeAttached()`, "no X switch" checks — that
  would now fail, and (b) prefix / attribute / regex selectors (`[data-testid^="…"]`, `[data-testid*="…"]`,
  `getByTestId(/…/)`) that would now ALSO match the new element and change a count or trip strict mode. Each
  hit is fixed in the same change, or **P1 BLOCK** (E2E-Dev goes red).
- **C11 A testid removal or rename waits for the canary's ORIGIN; a local `karTestidContract` red is judged
  against that origin** (2026-11-29, Avi; `local-sibling-canary-checkout-stale`; hold-removals clause
  2026-12-06, Avi; `testid-removed-before-canary`). **Hold removals:** a webapp diff that removes or renames a
  testid (any spelling, as in C10) ships only once `qrate-canary`'s ORIGIN default branch no longer references
  the old id. Exempt: references that only assert it ABSENT (manifest `enforcement: "absent"`,
  `toHaveCount(0)`) or that branch on its presence (a `KAR_TRANSITION_IDS` RETIRING entry). A canary origin
  that still drives or requires the old id ⇒ **P1**: land the canary change first (accepting both ids), then
  the webapp. **Trigger:** removed ids —
  `git diff <base>..HEAD -- . ':!*__tests__*' ':!*.test.*' ':!e2e/*' | grep -E '^-[^-]' | grep -iE 'test-?id|accessibilityIdentifier' | grep -oE '[a-z][a-z0-9]*(-[a-z0-9]+)+-?' | sort -u`;
  drop each id still in HEAD's source (`git grep -qF '<id>' HEAD -- . ':!*__tests__*' ':!*.test.*' ':!e2e/*'`);
  for each one left, `git -C <canary checkout> fetch origin main`, then
  `git -C <canary checkout> grep -nF '<id>' origin/main -- src` and read each hit.
  **The patron contract.** Patron `src/components/menu-layouts/kar/__tests__/karTestidContract.test.tsx`
  reads `../qrate-canary/src/contracts/kar-testids.json` from the SIBLING checkout, and the CodePipeline CI
  stage skips it (patron-only clone). It must be green against the canary ORIGIN manifest before PASS. When it
  is red in the builder's or the reviewer's full run, re-run it against
  `git -C ../qrate-canary show origin/main:src/contracts/kar-testids.json` (fast-forward the sibling, or lay
  out a scratch dir as `<dir>/qrate-patron-webapp` + `<dir>/qrate-canary/src/contracts/kar-testids.json`).
  Red against origin ⇒ a real contract break: A6 applies (**P1**). Green against origin and red only against a
  stale sibling ⇒ **P3**, not a BLOCK; the brief or review names the sibling's HEAD sha and its
  `git -C ../qrate-canary rev-list --count HEAD..origin/main`. *Why: at patron d2bff437 the contract had 5
  reds only because the local qrate-canary (4ed7be0) was 140 commits behind origin (8d63e61: 150 passed).
  Patron 8a03aead (2026-11-30 23:26) removed `kar-covered-rate` while canary origin b0e6688 still listed it in
  `kar-testids.json` (`enforcement: "source"`), so the contract was red against origin until canary 74286c5
  (00:02). Exempt case: waiter 7328fa0 (2026-12-05) removed `blue-subline` while canary da5c2f7 still named
  it, but only in a `toHaveCount(0)` and a comment.*
- **C12 Behaviour that rests on a framework integration the unit tests stub is proven against the real
  integration** (2026-12-02, Avi; `test-models-framework-assumption`, from owner f1c81f9c and b5605e74 /
  95c2248d). When a fix or feature works only because of how the framework behaves at runtime — Next's
  `useSearchParams` following `history.pushState` / `replaceState`, whether `router.push` / `router.replace`
  commits a same-page query change on the static export, router cache / prefetch, hydration — and its unit
  tests replace that integration with a harness (`vi.mock('next/navigation', …)`, a hand-rolled
  `useSearchParams` that follows the History API, a router that does or does not commit), at least one E2E
  spec or a saved live-check transcript on the DEPLOYED build (dev URL, steps, observed URL/DOM, the
  build's sha) exercises the real integration, before or with the push. Stub-only proof ⇒ **P2**; "verified
  live on dev" with no transcript is not evidence. A new or edited E2E spec still needs its own green run
  (A6(d)). **Trigger:** source lines —
  `git diff <base>..HEAD -- '*.ts' '*.tsx' ':!*__tests__*' ':!*.test.*' ':!e2e/*' | grep -nE '^[+-][^+-].*(router\.(push|replace|refresh|back)|useSearchParams|usePathname|useRouter|history\.(push|replace)State|writeQuery|navigateInApp)'`;
  on any hit, the tests the diff adds or edits that stub it —
  `git diff --name-only <base>..HEAD -- '*.test.ts' '*.test.tsx' '*__tests__*' | xargs git grep -nE "(vi|jest)\.mock\(['\"]next/(navigation|router)|useSearchParams|(push|replace)State" HEAD --`;
  on any hit, the evidence — `git diff --name-only <base>..HEAD -- e2e/` (each spec found must drive the
  changed surface and have run green) and the commit message / brief for a transcript path. Neither ⇒ the
  finding. *Why: f1c81f9c's `router.replace('…&tab=qr')` was a no-op on the static-export page hard-loaded
  with `?tab=` while unit tests that modelled the router passed; b5605e74's harness made `useSearchParams`
  follow `pushState`, an assumption only a real build can confirm.*
  **Amendment (2026-12-13, Avi; from owner 2b5f6296, the Uber Eats sign-in return page):** a page an
  EXTERNAL site redirects back to (OAuth / sign-in return, payment return, any `*oauth*`, `*callback*`,
  `*return*`, `*redirect*` route) is proven BEFORE the push by a Playwright run against a local build of the
  static export (`next build` output served locally, the partner's redirect simulated by loading the return
  URL with the query it sends, core routes stubbed with `page.route`), saved with its log path and the
  build's sha. A post-deploy live transcript is still wanted but does not by itself satisfy C12 for these
  pages. Missing ⇒ **P2**. **Trigger:**
  `git diff --name-only <base>..HEAD | grep -E '(^|/)app/.*(oauth|callback|return|redirect)[^/]*/page\.tsx$|(^|/)lib/.*(oauth|callback|connect-session|link-session|return)[^/]*\.tsx?$' | grep -vE '__tests__|\.test\.'`
  (the return page, or a helper that builds its return / back path) — on any hit, the brief must cite that
  local-build run. *Why: 2b5f6296's return page and its
  `router.replace` to Integrations were proven only with `vi.mock('next/navigation')`; two earlier rounds
  shipped a return that dropped the restaurant scope, which a real build would have shown at once.*

- **C13 A tablet write into a phone-paired slot that the server did not tap keeps the stale-pin release**
  (2026-12-03, Avi; `slot-pin-stale-consumes-phone-slot`, recurring; from waiter f6f11d5 / af57a2e). Waiter
  tablet: `planSeats` (`lib/tablet/seatSync.ts`) treats a pin as STALE only while `blankSlot` is true for that
  slot, and `slotGuests` hands a pinned slot to another phone only when it is blank. So any change that writes
  a name, `dietary`, `allergens` or a draft line into a phone-paired slot, or pins one (`seat.pins`,
  `withPins`, `nextPins`), from code the server did not trigger by tapping that slot — a `useEffect`, an
  open / mount handler, a sync from the phone or the guest's profile (pre-fill, pin-on-open) — must show, with
  a test, that when that slot's guest leaves (their `diner_id` drops out of `presentDiners`) the stale pin is
  still released: `planSeats(…, present)` no longer reserves the slot and `slotGuests` puts a new phone in it
  (or the write keeps `blankSlot` true). Otherwise the departed guest's slot consumes a phone slot forever and
  a newly joined phone shows nowhere on the panel. Missing ⇒ **P2**. **Trigger:**
  `git diff <base>..HEAD -- 'apps/waiter/src/lib/tablet/*' 'apps/waiter/src/components/tablet/*' ':!*__tests__*' ':!*.test.*' | grep -nE '^\+[^+].*(guests\[[^]]+\] *=|\b(dietary|allergens|name): |\bpins\b *[:=]|\b(withPins|nextPins)\()'`;
  for each hit, read whether the write runs from a server tap on that slot (an `onClick` / chip toggle — out
  of scope) or without one (in scope). *Why: f6f11d5 filled a signed-in guest's profile diet and allergens
  into her slot from a `useEffect` (`TakeOrder.tsx:138`), which made the slot non-blank, so once she left her
  stale pin kept the slot and the next phone at the table had nowhere to show.*
- **C14 A drawer or sheet opened from a notification takes its payload from THAT notification**
  (2026-12-03, Avi; `drawer-catalog-drops-after-dismiss`, recurring; from patron df98b76c / 88dba770 /
  bc14275d). A drawer, sheet or page opened from a bubble, toast, pill or other notification takes what it
  shows (ids, token, `via`, counts) from the notification that was tapped: carried on it, or frozen from it
  at the tap. It never re-reads live state (the current frame, the latest offer, a non-dismissed token) that
  opening it, or a later event, can clear or replace. Payload re-read from live state ⇒ **P2**, and **P1** when
  the drawer then shows fewer or none of the items the notification announced, or opens empty; correct but
  with no test in which a NEWER notification (or the dismiss that opening causes) lands before the open and
  the drawer still shows the tapped one's payload ⇒ **P3**. **Trigger:**
  `git diff <base>..HEAD -- src apps ':!*__tests__*' ':!*.test.*' | grep -nE '^\+[^+].*open[A-Z][A-Za-z]*(Ref\.current)? *=[^=].*(frame|offer|toast|bubble|notification|pill|chip|alert|banner)|^\+[^+].*(frame|offer|toast|bubble|notification|pill|chip|alert|banner)\??\.[A-Za-z]+ *=== *open[A-Z]'`;
  for each hit, read whether the open payload's ids and `via` come from the tapped notification or from live
  state. *Why: from bc14275d, tapping an older queued Sage bubble while the frame held a newer token fell to
  `{ itemIds: [], via: 'rail' }` (`KarSagePicks.tsx:409`): server-dropped picks lost, an empty drawer if the
  rec route fails, and the funnel's `via` mislabelled.*
- **C15 A guest's picture on a waiter tablet surface comes from the guest's full record, as on the Ordered
  panel** (2026-12-05, Avi; `same-guest-different-picture-across-surfaces`, recurring; from waiter
  85c688d). Any waiter tablet surface that draws a guest — a party slot (`adult-N` / `kid-N`), a `diner:<id>`
  guest, a payer — takes the picture from the same source as the Ordered panel's guest chip: `GuestAvatar`
  for a slot (the phone guest from `useSlotGuests`), else `guestPic(g)` on the table-activity guest itself, so
  its `avatar_url` photo and its own fruit name win. A record rebuilt from an id alone
  (`guestPic({ diner_id: … })`, `guestPic({ patron_id: … })`) skips both and seeds a fruit from the id, so a
  guest with a photo or a chosen fruit shows a different picture there than on the Ordered panel. Never
  initials (Avi 2026-12-04). Id-only record ⇒ **P3**; **P2** when that surface is where the server picks who
  an item or a check is for (a For / Add-for picker, a guest chip row, a payer row). **Trigger:**
  `git diff <base>..HEAD -- apps/waiter/src ':!*__tests__*' ':!*.test.*' | grep -nE '^\+[^+].*guestPic\(\{ *(diner_id|patron_id): *[^,}]+\}'`;
  for each hit, check whether the full guest (activity guest, slot phone guest) is reachable from that
  component or its parent. *Why: 85c688d's Review & send "For" picker (`ReviewSend.tsx:90`) and the
  Review & send guest headers before it (`ReviewSend.tsx:129`) seeded `guestPic({ diner_id })` only, while
  the Ordered panel chip (`OrderedPanel.tsx:304`) shows the same guest's photo.*

- **C16 A new control or fix is mounted in a component that a live route actually renders** (2026-12-13, Avi;
  `fix-wired-to-unreachable-branch`, recurring). For every component the diff adds a control or a fix to,
  `git grep` that the component is imported (and the branch it sits in is rendered) by a live route or entry at
  HEAD — follow the chain up to a `page.tsx` / `layout.tsx` / app entry. A unit test or harness that mounts the
  component directly is NOT proof that anyone can reach it; a render test of the real host (the route's tab,
  page or shell) is. Control or fix placed only in an unrendered component ⇒ **P1** (the feature ships
  unreachable while the builder reports it live). **Trigger:** for each non-test `.tsx`/`.jsx` file the diff
  touches (skip `page|layout|route|template|not-found|error|loading`), in zsh/bash:
  `n=$(basename "$f"); n=${n%.*}; git grep -qE "from ['\"][^'\"]*/${n}['\"]|import\(['\"][^'\"]*/${n}['\"]\)" HEAD -- ':!*__tests__*' ':!*.test.*' ':!*.spec.*' ":!$f" || echo "UNREACHED $f"`
  (write `${n}`, not `$n[` — zsh reads `$n[...]` as a subscript). Read each hit: a barrel re-export
  (`from './ui'`) can be a false hit; then check the barrel's importers. *Why: admin 51970ef put the Pictures
  button in `restaurants/detail/MenuTab.tsx`, which no route imports (`#menu` renders `MenuScheduleTab`); its
  tests mounted `PicturesButton` directly and passed. Fixed in f1dccfa (moved to MenuScheduleTab). Dry-run
  2026-12-13: `1d6cc494..51970ef` prints `UNREACHED apps/admin/src/app/restaurants/detail/MenuTab.tsx`;
  `1d6cc494..f1dccfa` prints nothing.*
- **C17 A screen state read once per page is re-checked before the action core can refuse** (2026-12-13, Avi;
  `client-shows-action-server-refuses`, recurring; from qrate-patron-webapp 706b2932 / e23ef65c, fixed in
  5a29eb0f). When a screen state comes from a read cached once per page (a scan, verify, eligibility or stay
  check: a hook with mount-only deps, a module-level cache, a `settled` flag), the review names WHEN it is
  re-read. If core can refuse the next action (place order, pay, join) while the cached state still says OK,
  the client either (a) re-checks right before that action, or (b) routes core's refusal code for that action
  to the screen the fresh state would have shown (a typed error that flips the cached state), with a test that
  feeds core's exact status and body and asserts that screen. A toast or inline error alone is not (b).
  Neither ⇒ **P3**; **P2** when the refusal reaches the user only as a generic error with no way forward.
  **Trigger:**
  `git diff --name-only <base>..HEAD -- . ':!*__tests__*' ':!*.test.*' ':!e2e/*' | grep -iE '(^|/)use[A-Za-z]*(verif|scan|check|eligib)[A-Za-z]*\.tsx?$'`;
  for each hit, list the refusal codes core returns on the next action's route
  (`git -C qrate-core grep -nE "'error': *'[a-z_]+'" origin/main -- <route file>`), and for each code that
  contradicts the cached state run `git grep -nE '<code>|<its typed error>' HEAD -- <the component that
  performs the action>`; no hit ⇒ the finding. *Why: `useVerifiedRoom` caches the room check per page (a
  delisted room with a held stay kept the in-room checkout; the `stay_id` poll passes the room list on
  purpose), while core refuses Place order with 404 `room_not_listed` (`diner_orders.py`). The guest built a
  cart, saw a plain error, and only a reload reached the close-out. Dry-run 2026-12-13: the trigger prints
  `src/lib/diner/useVerifiedRoom.ts` for both 706b2932 and e23ef65c; `git grep -nE
  'room_not_listed|RoomNotListed' e23ef65c -- src/components/menu-layouts/core/KarRunningOrder.tsx` prints
  nothing (hit); at 5a29eb0f it prints the `RoomNotListedError` import and the catch at line 3711 that calls
  `markRoomNotListed` (no hit).*
- **C18 A persisted client marker that replaces an implicit flag keeps every old-shape writer's data
  working** (2026-12-13, Avi YES 2026-12-11; `persisted-cart-marker-migration`, recurring; from patron
  409a1936, fixed in e43a929f). When a diff adds an explicit marker to a client shape that is PERSISTED
  (localStorage / sessionStorage / IndexedDB — the cart, a session, a draft) and stops inferring that
  meaning from older fields, rows written before the deploy carry only the old shape. The legacy fallback
  must recognise the old shape from EVERY writer of it that shipped to dev (each door: the sheet, the edit,
  Order again, the cascade…), with one test per door that loads a line exactly as that writer persisted it
  and asserts the old behaviour survives. A door without a fallback or a test ⇒ **P2** (P1 when it reprices
  or drops a line). **Trigger:** `git diff <base>..HEAD -- src apps ':!*.test.*' ':!*__tests__*' | grep -nE '^\+.*(localStorage|sessionStorage|createKey|persist|qrate_cart|CartItem)'`
  plus new optional fields on a persisted type; for each new marker field `<m>` that a read now requires,
  list the old-shape writers with `git log origin/main --format='%h %s' -S'<old field>' -- src apps ':!*.test.*'`
  (those after the old shape first shipped), and grep the diff's tests for each writer's shape. *Why:
  409a1936 made `price_pinned: 'pairing_override'` the only pin; owner-override pairing lines persisted by
  8539631c (and dcfd39f9's sheet) carried only `menu_unattributed`, so after deploy they re-priced from the
  override to the flat record (Canary Bistro House Lemonade 3.50 → 5.00); e43a929f's first fallback still
  missed lines the cascaded sheet wrote with `source 'guided_dining'` (reviewer P3, recurring). Dry-run:
  the trigger's first grep on 409a1936 → 2 hits (`CartItem.price_pinned`); `git log origin/main --format='%h %s' --since=2026-12-08 -S menu_unattributed -- src ':!*.test.*'` lists
  dcfd39f9 and 8539631c before 409a1936; `git show 409a1936:src/lib/cart/repriceCart.ts | grep -cE 'isPricePinned|legacy'`
  → 0 and its test diff `grep -cE '^\+.*(legacy|8539631c|no price_pinned)'` → 0 (hit). Control on the fix
  e43a929f: fallback grep → 3, test grep → 9 (no hit). On patron `origin/main` the first grep matches every
  persisted-state form in use: `sessionStorage` 242, `CartItem` 236, `localStorage` 163, `persist*` 142, and
  the typed key helper `createKey` (13, `src/lib/storage.ts`, where `qrate_cart` is declared); on waiter
  `origin/main`, `localStorage` 60, `persist*` 20, `sessionStorage` 13.*
- **C19 Every realtime subscriber that branches on topics handles `*` and catch-up** (2026-12-13, Avi YES
  2026-12-11; `realtime-filter-after-coalesce`, recurring; from waiter 8cba98c, fixed in c590f50). A frame
  coalesced from several writes, and a catch-up group (`topics_since` after a reconnect), carry the UNION of
  topics. So a subscriber that decides what to re-read from `topics` (a hook, a page, a tablet surface)
  must (a) treat the resync signal — `*` / `ALL_TOPICS` from its realtime client, or a `resync` body it
  reads itself — as "re-read everything this surface shows", and (b) treat a `catchup` group as always
  relevant, never filter it per frame (an own-table or table-less test applied to a union skips real
  changes). Each such surface has a unit test with a resync frame and one with a catch-up group. No resync
  handling ⇒ **P2**. (b) is reviewer judgement, not a count: a subscriber whose topic test already accepts
  any union it can receive passes it. **Trigger:** `git diff <base>..HEAD -- src apps ':!*.test.*' ':!*__tests__*' | grep -nE "^\+.*(topics\.(includes|some|filter|every)|topic ===|startsWith\(['\"]table:)"`;
  for each file it names, and every other file on HEAD that branches on topics
  (`git grep -lE "topics\.(includes|some|filter|every)" HEAD -- src apps ':!*.test.*' ':!*__tests__*'`),
  `grep -cE "['\"]\*['\"]|ALL_TOPICS|\.resync"` — 0 is the finding — then read its catch-up path for (b)
  and grep its tests for both cases. *Why: in 8cba98c the waiter's own-table skip ran on the coalesced union, so
  a `tables` assignment merged with another server's `table:N` never re-read myTables, and Carry Out's
  "orders with no table:" test skipped a table-less MK/online change merged with any dine-in write
  (reviewer P2 + P3). Dry-run on 8cba98c: `apps/waiter/src/lib/tablet/useCarryOut.ts` and
  `apps/waiter/src/lib/tablet/useHostFloor.ts` branch on topics with a resync count of 0 (hit). Control on
  the fix c590f50: both → 2 (`ALL_TOPICS`), no file at 0 (no hit). On `origin/main` every topic-branching
  file matches one of the three forms — waiter (`useOrderPolling`, `realtime/client`, `useCarryOut`,
  `useHostFloor`, `useWaitlist`), owner (`menuChangedElsewhere`, `owner-api/src/realtime/client`) and
  patron `patronFeed.ts` (it reads `body.resync` itself; core sends no `*` topic) — so none hits.*
- **C20 An E2E spec's fixture table differs between CI and local runs** (2026-12-13, Avi YES 2026-12-11;
  `e2e-shared-fixture-cross-spec-race`, recurring — fifth time; from patron 086e5b41, fixed in 18fb8646).
  A spec whose table (or other mutable fixture) defaults to the number the pipeline's E2E-Dev uses must
  default to a DIFFERENT one outside CI (`process.env.CI || process.env.CODEBUILD_BUILD_ID`), keeping the
  env override. And a builder's local E2E against dev never uses a pipeline spec's fixture table while that
  repo's E2E-Dev is `InProgress` (check `list-action-executions` for the E2E stage first); the brief says
  which table the local run used. A shared default ⇒ **P2**; a local run cited as evidence that overlapped
  an in-flight E2E-Dev on the same table ⇒ the evidence does not count. **Trigger:** for each spec or fixture the diff adds or edits
  (`git diff --name-only <base>..HEAD -- e2e`), `git show HEAD:<f> | grep -nE "process\.env\.[A-Z0-9_]*TABLE[A-Z0-9_]*\)? *(\?\?|\|\|) *\(?['\"]?[0-9]{3,}" | grep -vE 'CI|CODEBUILD'`
  — any output is the finding. *Why: 086e5b41's realtime spec
  defaulted to table 9971 for both, so a local run without `E2E_RT_TABLE_NUMBER` collided with the
  pipeline's E2E-Dev on the same table (reviewer P2, 2026-12-13); four earlier hits in owner, canary and
  patron. Dry-run: the trigger over 086e5b41's edited specs prints
  `e2e/scenarios/realtime/realtime-feed.spec.ts:54:const TABLE = Number(process.env.E2E_RT_TABLE_NUMBER ?? 9971);`
  (hit). Control on the fix 18fb8646: no output (no hit). On `origin/main` the pattern matches every
  existing default form: owner `Number(process.env.E2E_TEST_TABLE_NUMBER) || 9950` (2 lines), patron
  `process.env.E2E_TEST_TABLE_ID_SOLO ?? '9901'` (50 lines), waiter
  `Number(process.env.E2E_TEST_TABLE_NUMBER ?? "9903")` (2 lines). None carries a CI branch, so each is
  a finding the next time its spec is edited.*
- **C21 An error is shown to the user ONCE — never as a wrapper toast AND the caller's own message for the same
  failure** (2026-12-15, Avi; `double-toast-inline-error`, recurring — fifth time; from qrate-owner-webapp
  90453d51). An HTTP wrapper that raises its own toast for a status — today only qrate-owner-webapp's:
  `ownerClient`, `ownerApiClient`, `recommendationClient` and `recommendationApiClient` toast 401 / 403 / 429 /
  5xx, `ownerClientInlineErrors` toasts 401 / 403, `paymentsClient` toasts 401 / 5xx (read the wrapper at HEAD;
  the list moves) — must not ALSO have its caller show an inline, page or own-toast message for that status, and
  must stay quiet where the screen is designed to show nothing (a card hidden on 403, a background poll). For every
  call the diff adds or changes that answers such a status with its own message or with a designed silence, the
  call either (a) goes through a client or option that does not toast that status (`ownerClientInlineErrors` for
  429 / 5xx; an axios `validateStatus` that resolves it, as `owner-pos-auth-service.ts` `allow403` does; a plain
  `fetch`, as `scheduleReplies.ts` does since 5d22e4ff), or (b) drops its own message so the wrapper's toast is the
  one. A unit test feeds that status through the REAL wrapper (not a mock of it) and asserts exactly one message.
  Double message ⇒ **P3**; **P2** when it fires with no user action (page load, a background poll) or where the
  design shows nothing. **Trigger** (bash):
  `for f in $(git diff --name-only <base>..HEAD -- apps packages src ':!*.test.*' ':!*__tests__*' ':!e2e/*' ':!*client.ts' | grep -E '\.tsx?$'); do i=$(git show "HEAD:$f" 2>/dev/null | perl -0ne 'while(/import\s+(?:type\s+)?\{([^}]*)\}\s*from/g){$x=$1;$x=~s/\s+as\s+\w+//g;print "$x\n"}' | tr ',' '\n' | tr -d ' \t' | sort -u); c=''; echo "$i" | grep -qxE 'ownerClient|ownerApiClient|recommendationClient|recommendationApiClient' && c='401|403|429|5[0-9]{2}'; echo "$i" | grep -qx ownerClientInlineErrors && c="${c:+$c|}401|403"; echo "$i" | grep -qx paymentsClient && c="${c:+$c|}401|5[0-9]{2}"; [ -n "$c" ] && git show "HEAD:$f" | grep -nE "[Ss]tatus[A-Za-z]*(\([^)]*\))?\)? *(===|==|>=) *($c)([^0-9]|$)|case ($c):" | sed "s|^|$f:|"; done`
  — it reads each touched file's imported client (aliases resolved: `ownerClientInlineErrors as ownerClient`
  counts as the inline-errors client) and prints every branch on a status THAT client toasts. Each printed line is
  the finding unless the call it serves opts the status out as in (a). It does not see a component that branches on
  a status or code carried by a service's error, nor a blanket `.catch` silence: read those by hand for every
  component the diff touches that calls a service built on one of these clients. *Why: in 90453d51 the Floor
  layout service reads through `ownerClientInlineErrors as ownerClient`, which still toasts "You don’t have
  permission to perform this action." on a 403, while `floorLayoutErrorMessage` turns the same 403 into "Only the
  restaurant owner or a manager can change the floor layout." on the page (reviewer P3, 2026-12-15). Earlier hits:
  bank feed f5373739 / 39bc5d60 (403 hidden card and 429 / 5xx shown on the card, toasted too), Staff schedule
  replies 84d65de6 (a background poll toasting 403 on every page, P2; fixed in 5d22e4ff with a plain `fetch`),
  Book-keeping 503 `file_store_unavailable` (moved to the inline-errors client in 71f9ac33), Online Orders v6
  4e414f18 (alerts test 503). Dry-run: the trigger on 90453d51 (`<base>` 90453d51^) prints
  `apps/owner/src/lib/api/owner-floor-layout-service.ts:41` (hit) and not line 42 (`status === 429`, which the
  inline-errors client does not toast); on 4e414f18 it prints `owner-online-ordering-service.ts:142`
  (`r?.status === 503`, `ownerApiClient`). Control: a scratch commit on 90453d51 that drops the 403 sentence
  prints nothing (no hit). On owner `origin/main` (90453d51, whole tree) it prints 27 lines in 16 files;
  they are each a finding the next time that file is edited, unless an opt-out as in (a) covers the call.*
- **C22 A control made swipe-only (gesture-only) keeps a clickable path for keyboard and screen-reader users, and an
  E2E test drives that path** (2026-12-18, Avi YES 2026-12-18; `gesture-only-control-no-a11y-path`; from the round-1
  review of qrate-online-webapp 839f092, the mobile welcome's frosted "Swipe up to start your order" button). When a
  diff makes a swipe, drag or flick the advertised way to act — a swipe-up start, a swipe-to-dismiss sheet, a
  drag-to-reorder list, a swipe carousel, a tap that now only nudges — every action that gesture performs still has a
  focusable, clickable control that does the same thing: a real `<button>` (or `role="button"` with Enter and Space),
  not `aria-hidden`, not `tabindex="-1"`, reachable by Tab and by a screen reader (VoiceOver / TalkBack take over
  swipes and send a click on double-tap). A visually hidden button counts; arrows, dots, tabs or a keyboard shortcut
  count when they do the same thing. And an E2E spec activates THAT path — `.click()`, `dispatchEvent('click')`,
  `.press('Enter')` / `.press(' ')`, or `focus()` then `keyboard.press` — and asserts the outcome (the next screen,
  the reordered row). A spec that drives only `page.mouse`, `page.touchscreen` or synthetic touch events proves the
  gesture, not the path. No clickable path, or one that is `aria-hidden` / out of the tab order ⇒ **P1** (keyboard and
  screen-reader users cannot get past it); a path with no E2E that activates it ⇒ **P2**. Applies to every webapp
  (C), guest-facing or not; owner drag-to-reorder lists too. **Trigger** (bash), files whose added lines carry a
  gesture handler or a swipe:
  `for f in $(git diff --name-only <base>..HEAD -- src apps packages ':!*.test.*' ':!*__tests__*' ':!e2e/*' | grep -E '\.[jt]sx?$'); do n=$(git diff <base>..HEAD -- "$f" | grep -cE "^\+.*(onTouch(Start|Move|End)|onPointer(Down|Move|Up)|addEventListener\(.(touch|pointer)(start|move|end|down|up)|onDrag[A-Za-z]*(Start|Move|End)|useDrag|[Ss]wipe)"); [ "$n" -gt 0 ] && echo "$f $n"; done`
  — for each printed file name every action a gesture performs there and its clickable control (none ⇒ P1), then
  `git grep -nE "<that control's testid or accessible name>" HEAD -- e2e` and read each hit for one of the
  activations above plus an assertion on the outcome; no such hit ⇒ the P2. The trigger lists candidates (a wheel or
  pointer handler that only tracks a drag in progress is read and passed). Related: C2 (testids on the new control),
  C7 (E2E moves with a control), D32 (canaries that drove the old tap). *Why: 839f092's round 1 turned the welcome's
  `<button data-testid="welcome-start" onClick>` into an `aria-hidden` span that starts only on a swipe up, so a
  screen-reader user could not get past the welcome (reviewer, round 1). The pushed 839f092 adds a visually hidden
  real "Start your order" button (`welcome-start-sr`, first in tab order) plus ArrowUp / PageDown / Escape, and
  e2e/v8.spec.ts:51 (focus + Enter) and e2e/v9.spec.ts:165 (`getByRole('button', { name: 'Start your order' })`)
  drive it. The same day patron a013f807 kept `m2-welcome-start` a real button whose keyboard / programmatic click
  (detail 0) still starts, and five E2E call sites press Enter on it. Dry-run in the 2026-12-18.3 gate commit message:
  on 839f092 the trigger also lists `KarHero.tsx`, whose slide dots (`m-hero-dot-<n>`) no E2E clicks.*
- **C23 An E2E that asserts "today", "tomorrow" or another relative date fixes the clock** (2026-12-18, Avi YES
  2026-12-18; `e2e-wall-clock-date-word`, recurring; from the reviewer-blocked draft of qrate-online-webapp 15da08b,
  which shipped the fix; v7.spec.ts open). A date word computed from the real clock changes at midnight in the
  app's time zone and near closing time, so the spec goes red at a predictable hour (the online v8 draft was red at
  23:05 EST). Every E2E assertion on a date word ("today", "tomorrow", "tonight", "yesterday", a weekday name "Monday" … "Sunday") pins the
  clock first (`page.clock.setFixedTime(...)` / `page.clock.install(...)`, `vi.setSystemTime`), or accepts every
  word the clock can produce. Mocked API data does not pin the browser's clock. An unpinned date-word assertion ⇒
  **P2** (flaky E2E); **P1** if it is red in the run the brief cites. **Trigger** (bash; Playwright specs):
  `for f in $(git diff --name-only --diff-filter=AM <base>..HEAD -- '*.spec.ts'); do s=$(git show "HEAD:$f"); printf '%s' "$s" | grep -qE 'clock\.(setFixedTime|install|setSystemTime)|useFakeTimers|setSystemTime\(' && continue; printf '%s\n' "$s" | grep -nE "(toHaveText|toContainText|toMatch|getByText|toHaveValue|toBe|toEqual)\(.*\b([Tt]oday|[Tt]omorrow|[Tt]onight|[Yy]esterday|TODAY|TOMORROW|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b" | sed "s|^|$f:|"; done`
  — each printed line is READ: a date word the app computes from the clock (a slot label, "Tomorrow, 12:30 pm" for
  a fixture whose day comes from the browser clock) is the finding; fixed UI copy that merely contains the word
  ("No pickup times left today") is not, and the reviewer says which it is per line (round 2: the first wording
  made every printed line a finding). It reads the whole spec the diff touches; a spec that pins the clock anywhere
  is skipped, so read a multi-test spec by hand for tests the pin does not cover. A date word held in a variable
  first (`const short = 'Today, ' + label`) and a weekday abbreviation ("Mon", "Tue") are read by hand; weekday
  names joined the pattern in 2026-12-18.6 (they were listed but not matched). *Why: the v8 draft asserted "today at" on a slot picked
  from the real clock; at 23:05 EST the fourth chip was tomorrow 12:00 am (reviewer P1, 2026-12-18). 15da08b pins
  `page.clock.setFixedTime(new Date('2026-12-17T18:00:00Z'))`; `e2e/v7.spec.ts` (Today, <2nd slot>) still reads the
  real clock (P3, deferred). Dry-run in the 2026-12-18.4 gate commit message.*
- **C24 A whole-replace save is never built from a list that failed to load** (2026-12-18, Avi YES 2026-12-18;
  `fail-open-default-on-read-error`, recurring; from the reviewer-blocked draft of qrate-owner-webapp 90453d51, which
  shipped the fix). A save that PUTs a full list (the server replaces what it holds with the body) deletes every
  entry missing from the body. If the body is computed from, or filtered by, a list whose read failed and fell back
  to `[]` (or went stale), Save deletes real data. So a read that a whole-replace body depends on sets a failed
  state on error, Save is blocked (disabled, or returns early with a message) until every such read has succeeded,
  and a unit test makes that read fail and asserts no PUT is sent. A whole-replace body that can be built from a
  failed or defaulted list ⇒ **P1** (data loss). **Trigger** (python; TypeScript):
  `python3 - <base> HEAD <<'EOF'`
  `import re,subprocess as s,sys`
  `b,h=sys.argv[1:3]; g=lambda *a: s.run(['git',*a],capture_output=True,text=True,errors='replace').stdout`
  `code=['--','*.ts','*.tsx',':!*.test.*',':!*__tests__*',':!*.spec.*',':!e2e/*',':!*.d.ts']`
  `add='\n'.join(l[1:] for l in g('diff',f'{b}..{h}',*code).splitlines() if l.startswith('+') and not l.startswith('+++'))`
  `if not re.search(r"method:\s*['\"]PUT['\"]|\.(put|PUT)\(|\bput[A-Z]\w*\(|\breplace[A-Z]\w*\(",add): sys.exit()`
  `for f in g('diff','--name-only',f'{b}..{h}',*code).split():`
  `  src=g('show',f'{h}:{f}')`
  `  Q=chr(96); fadd=re.sub(r"'[^'\n]*'|\"[^\"\n]*\"|"+Q+"[^"+Q+"]*"+Q,'',''.join(l[1:]+'\n' for l in g('diff',f'{b}..{h}','--',f).splitlines() if l.startswith('+') and not l.startswith('+++')))`
  `  for m in re.finditer(r"catch\s*(\([^)]*\))?\s*\{(?P<b>[^{}]*)\}|\.catch\(\s*\([^)]*\)\s*=>\s*(?:\{(?P<e2>[^{}]*)\}|(?P<e>[^\n;]*))",src):`
  `    blk=m.group('b') or m.group('e2') or m.group('e') or ''`
  `    for st in re.findall(r"set([A-Z]\w*)\(\s*(?:\[\]|\(?(\w+)\)?\s*=>\s*\w+\s*\?\?\s*\[\])",blk):`
  `      name=st[0][0].lower()+st[0][1:]`
  `      if re.search(r"set\w*(Fail|Error|Err)\w*\(\s*(true|e|err|error)\b|\bthrow\b",blk): continue`
  `      if re.search(rf"\b{name}\b",fadd):`
  `        print(f'{f}:{src[:m.start()].count(chr(10))+1}: {name} falls back to [] on a failed read with no failed flag (the diff adds a whole-replace write: is its body built from this list?)')`
  `EOF`
  — it runs only when the diff adds a whole-replace call (`.PUT(`, `.put(`, `method: 'PUT'`, `putX(` / `replaceX(`)
  and lists every state in a touched file that a `catch` resets to `[]` without setting a failed / error flag. Each
  listed state that the PUT body is built from or filtered by is the finding; read the others and say why they do
  not feed it. *Why: the owner Floor layout draft filtered the PUT's placements by the workspace tables list; a
  failed `getTables` (`setTables(prev => prev ?? [])`) or a stale list made Save delete every (or every newer) table
  placement (reviewer P1, 2026-12-15). 90453d51 sets `tablesFailed` in that catch and `onFloorSave` returns while it
  is set. Dry-run in the 2026-12-18.4 gate commit message.*
## D. Cross-repo contracts

- **D1 Serve/status state machine** (core + waiter + canary) changes together — `groupKeyForItem`,
  "Enter in POS"/"Mark Served", serve testids. Canary follow-up required (in the same release: D10).
- **D2 Deploy order** stated: core `[DEPLOY FIRST]` → webapps `[DEPLOY SECOND]`. A webapp change that
  calls a new core route must not ship before core reaches the env.
  **A `[DEPLOY SECOND]` diff waits until its `[DEPLOY FIRST]` sha is in a `Succeeded` dev run** (2026-12-13,
  Avi; `deploy-second-behind-blocked-core`, recurring). When a webapp diff depends on an upstream sha (its
  commit says `[DEPLOY SECOND]`, or names the `core <sha>` it needs), the brief cites the upstream's dev
  execution: id, `Succeeded`, and a `GitHub-Source` revision that contains the dependency
  (`git -C <upstream> merge-base --is-ancestor <dep sha> <run source sha>`, exit 0). A dependency that is
  still in review, BLOCKed, only in a local checkout, or only in a run that is not `Succeeded` ⇒ the webapp
  verdict is **BLOCK (P1)**, even when the webapp diff itself is clean; re-review once that run is cited
  (run id + a source sha containing the dependency). Ahead of core, the webapp calls a route that does not
  exist yet or, worse, the OLD contract, which does something else. A rebased upstream sha counts only through
  its rebased commit, and the message is corrected to name it (D20). **Trigger:**
  `git log --format=%B <base>..HEAD | tr '\n' ' ' | grep -oE '\[DEPLOY SECOND\]|(qrate-)?core [0-9a-f]{7,40}'`
  (the `tr` joins a name and sha that a wrapped line split); apply D20's exemptions to the shas it prints (a G16
  "→ not an ancestor" citation, a token followed by a run status, a token that prefixes one of the upstream's dev pipeline
  execution ids); a dependency sha `cat-file -e` rejects is BLOCK, not exempt (it cannot be shown on dev,
  and a fresh clone rejects a local-only sha the same way); and scope it
  to the dependency the diff itself relies on, not every sha the message quotes; for each named
  sha, `git -C qrate-core fetch origin && git -C qrate-core merge-base --is-ancestor <sha> origin/main`, then
  `aws codepipeline list-pipeline-executions --pipeline-name qrate-cicd-qrate-core-dev --profile qrate-breakglass`
  for a `Succeeded` execution whose `GitHub-Source` revision contains it. *Why: the waiter (2026-12-05,
  `useSendOrder.ts`) started sending guest/seat on Whole Table lines behind core 3ae052d6 while that core
  change was BLOCKed; on old core those lines bill to the guest's share. The patron guest abandon-cancel
  (2026-12-11, reviewer P1, recurring) needed core bd035efe (guest-aware `POST /cancel`), BLOCKed and not on
  origin, so on dev the patron got a 401 and resumed a stale attempt. Dry-run 2026-12-13: patron a95e77f6
  (on origin, `[DEPLOY SECOND]`) names `core 01706c05`; `git -C qrate-core merge-base --is-ancestor 01706c05
  origin/main` → not an ancestor (core landed it as a7e25161, committed 2026-12-12 01:45 −05:00, after
  a95e77f6's 2026-12-11 21:29 commit) (hit).*
  **A core response-shape change that an ALREADY-DEPLOYED consumer misreads names that consumer's fix and
  its finished run** (2026-12-13, Avi; `deploy-order-unstated`, recurring; from core 0e795054). The reverse
  of the rule above: when a core diff adds, removes or changes the meaning of a response field, and the
  consumer build already on dev reads it wrongly (re-applies it, drops lines on it, treats it as another
  field), core is the one that must wait. The core commit message names the consumer commit that handles the
  new shape (`<repo> <sha>`, on the consumer's origin per D20) AND cites that consumer's FINISHED dev
  execution: id, `Succeeded`, and a `GitHub-Source` revision containing the sha. Missing either ⇒ **P2**
  (P1 when the deployed consumer loses or misprices data with it). **Trigger:** for each response key the
  core diff adds or changes (D7's key list), grep each consumer's `origin/main` for it
  (`git -C <consumer> grep -n '<key>' origin/main -- src apps`); any hit in code that already ships ⇒ read
  `git log --format=%B <base>..HEAD | tr '\n' ' ' | grep -oiE '(qrate-)?(patron|waiter|owner|admin|online|pos)[a-z-]* [0-9a-f]{7,40}'`
  and `grep -c Succeeded` on the same message. *Why: 0e795054 added `taken_line_quantities` to the
  catch-up; the deployed patron 5569c58a subtracted it on EVERY catch-up (the field is cumulative), so core
  had to wait for patron 9086f5c7's dev run; the message said neither (reviewer P2, 2026-12-13). Dry-run:
  `git log -1 --format=%B 0e795054 | tr '\n' ' ' | grep -oiE '(qrate-)?(patron|waiter|owner|admin|online|pos)[a-z-]* [0-9a-f]{7,40}'`
  → no output; `grep -c Succeeded` → 0 (hit). 0e795054 was pushed as is, so the control is a scratch commit
  (G16) with its tree and a message naming "patron 9086f5c7 …, dev run f208205d Succeeded" (both real):
  the grep prints `patron 9086f5c7`, Succeeded → 1 (no hit). Over the last 300 core `origin/main` messages
  the grep matches every consumer-name form used (`patron`, `waiter`, `owner`, `admin`, `pos`, `online`,
  and the `qrate-<repo>-webapp` long names).*
- **D3 WS `ServerMessage` union is closed** — a new message type needs both ends.
- **D4 Optional request fields that change server behaviour** (2026-11-16, Avi; trap
  `optional-param-silent-fallback`). When a diff adds an optional request field or query param whose
  ABSENCE changes the server's result — OR adds/changes a CALLER of an endpoint that has one — it does
  one of: (a) shows EVERY caller sending it — file:line in
  each caller repo — plus a contract test in the caller asserting the field is in the real request body;
  or (b) makes the server's fallback correct for the business, never the Lambda clock or locale (time
  falls back to the restaurant's timezone, not UTC; and where that timezone can be NULL — it is NULL for
  existing restaurants — the server must not guess: it returns an explicit not-ready/required error,
  e.g. core's `timezone_required`, so the caller is forced onto (a)). Either way, the fixture proving the path exercises
  the dimension the field controls: a time-dependent field is proven against a timed menu, at a moment
  where local and UTC dates differ — not only against an all-day fixture. The reviewer greps the callers.
  *(Suggestions API took optional `local_time`/`day_of_week`, fell back to UTC; the patron never sent
  them; dev Anant evening orders got no suggestions.)*
- **D5 A new enum value on an existing response field ⇒ every deployed consumer handles it before or with
  core** (2026-11-29, Avi; `owner-ui-misreads-new-status`, recurring). **Trigger:** a core diff that writes or
  returns a new string value for an existing response field (`status`, `kind`, `type`, `state`, …): run
  `git diff <base>..HEAD -- backend layers | grep -nE "^\+.*'[a-z_]+'"` and read the hits for values that
  reach an existing field. For each new value, grep every consumer repo's origin default branch for that
  field's switch / ternary / union type (`git -C <repo> grep -nE "<field> ===|<field>: '|case '" origin/main`).
  Each consumer must handle the value in a commit already on its origin or in the same review batch;
  otherwise the core change is held (**P1**). An unhandled value usually falls into the `else` branch and
  says the opposite. *Why: core d1e19bed returned replies with status `'off'`; owner
  `scheduleReplies.ts:49` (`r.status === 'proposed' ? … : '… accepted …'`) read a day off as "X accepted
  Dinner on Thu" until 7c9e98fa.*
- **D6 A core change that bundles a sibling repo names the sibling commit, already on the sibling's default
  branch** (2026-12-02, Avi; from core 7798c5f1 / f602161e). When a core diff builds, copies or deploys code
  from a sibling repo (e.g. the ranker-retrain image staged by `scripts/bundle-recommender.sh` from
  qrate-recommender), the bundle takes whatever is on the sibling's default branch at deploy time. So the
  commit message names the sibling commit the deploy needs (`<sibling> <sha>`), and that sha is already on
  the sibling's origin default branch before the core deploy. Missing name, or a sha not yet on the sibling's
  origin ⇒ **P2**. **Trigger:**
  `git diff <base>..HEAD -- scripts/ infrastructure-cdk/ '*Dockerfile*' | grep -nE '^\+.*(qrate-recommender|bundle-[a-z-]+\.sh)'`
  (build and bundle paths only, so prose that names the sibling does not fire it) plus
  `git diff --name-only <base>..HEAD | grep -E '^scripts/bundle-|^backend/lambdas/ranker-retrain/'`; on any
  hit, `git log --format=%B <base>..HEAD | grep -noE '<sibling, e.g. recommender> [0-9a-f]{7,40}'`, and for
  each sha `git -C <sibling checkout> fetch origin <default>` then
  `git -C <sibling checkout> merge-base --is-ancestor <sha> origin/<default>` (exit 0 = on the remote;
  qrate-recommender's default is `master`).
- **D7 A contract change rewrites every doc that describes the old contract, in the same change**
  (2026-12-02, Avi; `stale-doc-after-contract-change`, recurring — E7 is its canary case; from core a45295da
  / 87cff6d1). When a diff changes an API response, request or DB contract — a field's name, its NESTING,
  a status code, or what a value means — every docstring, code comment, OpenAPI description, README,
  `.claude/rules/` doc and App-Doc line that describes the OLD shape is updated in the same change (or the
  same review batch, for a doc in another repo). A leftover ⇒ **P2**: agents and client repos build
  consumers from these docs. **Trigger:** the keys the diff writes or moves —
  `git diff <base>..HEAD -- . ':!*/tests/*' ':!tests/*' ':!*.test.*' ':!*.md' ':!docs/*' | grep -E '^[+-][^+-]' | grep -oE "\[['\"][a-z_]+['\"]\] *=|['\"][a-z_]+['\"]: |ADD COLUMN IF NOT EXISTS [a-z_]+" | grep -oE '[a-z_]{3,}' | sort -u`
  (plus any status-code literal on a changed line); for each key `<f>` whose name, nesting or meaning
  changed, every dotted-path mention —
  `git grep -nE "[]A-Za-z_]\.<f>([^A-Za-z0-9_]|$)" HEAD -- . ':!*/tests/*' ':!tests/*'` — and every
  OpenAPI description of it (`git grep -n '<f>' HEAD -- docs/openapi/`), each read against the shape the
  code builds at HEAD. *Why: a45295da documented table-activity as `tables[].seated.slot_pins` in the
  `table_seats.py` docstring while `owner_waiter.py` set `t['slot_pins']` and stripped `slot_pins` out of
  `seated`; the follow-up OpenAPI commit 87cff6d1 still carried it.*
- **D8 A person's name spoken or shown for an order line comes from that LINE's owner** (2026-12-03, Avi;
  `named-line-ignores-unattributed-orderers`, recurring in four reviews; from core 56a7d77f → 55352d01). Any
  name spoken (puck, Sage) or shown for an order or order line is taken from a server-verified identity at
  the level of that line, never from `orders.diner_id`: a multi-patron (table-session) order stores the PLACER
  there, not whose each line is. Until a server-verified link from a line to a signed-in diner exists (none
  does today; Avi's 11-28 ruling), a table-session line is NOT named at all.
  Guest table aliases are never used as names. The DB-backed test fixture includes a whole-table order whose
  lines are only a companion's and asserts the placer's name is not used. Missing ⇒ **P2**. **Trigger:**
  `git diff <base>..HEAD -- . ':!*/tests/*' ':!tests/*' ':!*.test.*' | grep -nE '^\+[^+].*diner_profiles[^;]*diner_id|^\+[^+].*diner_id[^;]*diner_profiles'`;
  for each hit, read whether the name reaches a spoken or shown line about an order. *Why: 56a7d77f named the
  refill drinker through `LEFT JOIN diner_profiles dp ON dp.id = l.diner_id` (from `orders.diner_id`), so a
  whole-table order of only a companion's drinks was spoken with the placer's name until 55352d01 stopped
  naming any table-session line.*
  **Per-guest groupings and amounts too** (2026-12-08, Avi; `named-line-ignores-unattributed-orderers`,
  recurring; from core c87d0d25 → b58850c5). The same rule covers any per-guest GROUPING or AMOUNT (Check "By
  guest" rows, split shares, per-guest totals), not only a spoken or shown name. A phone's row is keyed by the
  line's OWN patron id (`patron_session_id`) and is never mapped to a diner through `orders.diner_id`: a
  multi-patron `scope:'table'` or first-order checkpoint order stores the PLACER there, with each line stamped
  by its own patron. The fixture (unit AND DB-backed when one exists) includes a whole-table order whose lines
  are only a companion's and asserts the companion keeps their own row and amount. Missing ⇒ **P1** (money
  shown under the wrong guest). **Trigger:**
  `git diff <base>..HEAD -- . ':!*/tests/*' ':!tests/*' ':!*.test.*' | grep -nE '^\+[^+].*(patron_session_id|patron_id)[^;]*diner_id|^\+[^+].*diner_id[^;]*(patron_session_id|patron_id)'`;
  for each hit, read whether a patron id is mapped to a diner from the order. *Why: c87d0d25's
  `_patron_diners` mapped Riya's patron id to Atanu's `orders.diner_id` when Atanu ordered her Dosa for the
  table, so "Atanu Saha $27" showed and Riya had no row until b58850c5 keyed phones by patron id.*
- **D9 A changed outcome of a cross-component contract rewrites the comments and copy that describe the old
  outcome** (2026-12-05, Avi; `stale-comment-after-contract-change`, recurring; from patron 210eac14). The
  in-app twin of D7: when a diff changes what an event, callback or shared signal LEADS TO (e.g. which
  screen a `window` CustomEvent ends on, what a handler does with an error code), every code comment and
  every piece of user-facing copy (error text, toasts, labels) in the emitters and listeners that still
  describes the OLD outcome is updated in the same change. A leftover ⇒ **P3**. **Trigger:** event and
  signal names on changed lines —
  `git diff <base>..HEAD | grep -E '^[+-][^+-]' | grep -oE "[a-z]+:[a-z][a-z0-9_-]+|(CustomEvent|addEventListener|removeEventListener|dispatchEvent)\(['\"][A-Za-z0-9:_.-]+" | sort -u`;
  for each name `<e>`, list every file that emits or handles it —
  `git grep -lF '<e>' HEAD -- . ':!*.test.*' ':!*__tests__*' ':!e2e/*'` — and grep those files for the
  outcome word(s) the diff's `-` lines name (e.g. `rescan`, `scan screen`):
  `git grep -niE '<old outcome>' HEAD -- <those files>`. Every hit that still states the old outcome is the
  finding. *Why: 210eac14 changed the `qrate:session-ended-409` outcome from the scan screen to the Kar
  farewell in `menu/page.tsx`, while the emitters kept the old story —
  `KarServiceBubble.tsx:509,657` ("rescan prompt"), `karServiceRequest.ts:8` ("routes to the rescan"),
  `PayYourCheck.tsx:265` ("the same rescan signal") and its error text at `:268` ("Please rescan the QR
  code").*
  **Widening (2026-12-07, Avi; from core 4f841a84):** a removed or reworded LOG line is an outcome too —
  comments, tests and runbooks that quote it describe what the logs used to say. For each removed log
  call, grep its literal text (up to the first `{`) —
  `git diff <base>..HEAD -- . ':!*/tests/*' | grep -E '^-[^-].*(print|logger\.[a-z]+|log\.[a-z]+|console\.(log|warn|error))\(' | sed -E "s/.*\(f?[\"'\`]([^\"'\`{]{6,}).*/\1/" | sort -u`
  then `git grep -nF '<text>' HEAD -- .` — and every hit that still says the old line is printed is the
  finding (P3, as above). *Why: 4f841a84 replaced `print(f"REQUEST: {http_method} {path}")` with one
  structured request-log line, while `routes/diner_orders.py:2171` and
  `tests/test_diner_order_status_messaging.py:153` still said handler.py prints only `REQUEST: {method} {path}`.*
  **Widening (2026-12-13, Avi; `app-doc-claim-contradicts-code`, recurring; from owner be1be56e → fixed in
  30382644, and core 6e08542a):** a change to what a MONEY figure means (net vs placed, tax share, what a total
  includes) is an outcome too. Every App-Doc sentence and code comment that says the changed figure matches,
  equals, or "already works the same way as" another screen, view or component is re-checked against the new
  arithmetic in the same change, in this repo and in the sibling that renders the other screen; a claim that
  is no longer true ⇒ **P3**. **Trigger** (a) claims the diff adds:
  `git diff <base>..HEAD -- . ':!*test*' ':!*__tests__*' ':!e2e/*' ':!*.json' | grep -nE '^\+[^+]' | grep -iE "already (work|did)[a-z]* (this|the same) way|(matches|equals|is the same as|in step with|same (number|figure|total|amount|tax) as) (the |what the )?[A-Za-z-]+ ?(screen|view|tab|page|report|tablet|receipt|check)s?([^a-z=]|\$)"`;
  (b) standing claims in the files it touches (also read two-line comments):
  `git grep -niE "the [a-z]+-[a-z-]+( \`?[a-z_]+\`?)? (arithmetic|math|totals?)|same (number|figure|total|amount|tax) as (the )?[a-z]+-[a-z-]+" HEAD -- $(git diff --name-only <base>..HEAD -- . ':!*test*' ':!*__tests__*' ':!e2e/*' ':!*.json') '*app-doc*' ':!*.json' ':!*test*'`.
  Read each hit against the new arithmetic. *Why: be1be56e's App-Doc `k.order-money-removed-lines`
  (`manifest.ts:472`) said "The table tablet and Tables views already worked this way" — true for the dishes,
  not for the tax that 6e08542a then prorated; 30382644 rewrote it ("…but they keep the tax as placed"). Core
  6e08542a changed the net money to take the removed lines' tax share while `owner_insights.py:34` and
  `owner_orders.py:22-23` still called it "the table-activity arithmetic" (reviewer P3).*
- **D10 A webapp change to a control or flow a deployed canary drives ships with the canary change in the
  SAME release, and its commit names that canary commit and the push order** (2026-12-06, Avi;
  `canary-not-moved-with-webapp`; generalises D1, from STR-900). When a webapp diff changes what a
  canary-driven control does or which step a flow shows (a step skipped or added, a sheet that now opens
  elsewhere, a tap that no longer advances state), the matching `qrate-canary` change lands in the same
  release, and the webapp commit message names it (`canary <sha>`) and the push order: `push order: canary
  then <app>` when the canary already accepts both flows, else `push order: <app> then canary`, with the canary
  pushed in the same session. Canary would go red on the new flow and no canary commit exists ⇒ **P1**; canary
  moved but the message does not name the commit and the order ⇒ **P2**. **Trigger:** for each changed source
  file (`git diff --name-only <base>..HEAD -- src apps ':!*__tests__*' ':!*.test.*' ':!e2e/*'`), the testids it
  renders at HEAD —
  `git grep -ohE 'data-testid=[^a-z]{1,2}[a-z][a-z0-9]*-[a-z0-9-]*' HEAD -- <file> | sed -E 's/^data-testid=[^a-z]{1,2}//' | sort -u`
  — and for each id `git -C <canary checkout> grep -lF '<id>' origin/main -- 'src/*.spec.ts' src/helpers/`.
  Any hit means the diff touches a canary-driven surface: read whether it changes that control's effect or the
  flow around it, and on yes check
  `git log --format=%B <base>..HEAD | grep -nE 'canary [0-9a-f]{7,40}|push order'`. *Why: STR-900 (waiter
  e3026b4) made "Enter in POS" a bookkeeping flag with no canary change and every serve canary went red for
  ~17 h; patron 3fba687c (solo check skips "Settle the check") was committed 6 minutes after canary 74fc069, which
  accepts both flows, but its message names neither the canary commit nor the order, so nothing tied the two
  together for review or rollback.*

- **D11 A line is put on a seat only while it still has that seat's `seat_key`** (2026-12-06, Avi;
  `whole-table-seat-name-diverges-from-check`, recurring; from owner 1c088a50 → c90191f6). Any surface
  that names, groups or bills an order line by `order_items.seat_label` also requires the line's
  `seat_key` (or reads the seat's current label / taker from `table_seats`). When a phone takes a
  placeholder seat, core (`table_claims.py`, the `to_table` step) moves that seat's other unclaimed lines
  to the table by clearing `seat_key` and KEEPS the `seat_label` they were rung with; a rename through
  `PUT /table-seats` likewise leaves old labels on lines. The waiter tablet keys seats by `seat_key`, so a
  label-only reader draws a ghost "Adult 2" guest the waiter does not have. Missing ⇒ **P2**.
  **Trigger:** `git diff <base>..HEAD -- . ':!*__tests__*' ':!*.test.*' ':!tests/*' ':!e2e/*' | grep -niE '^\+[^+].*seat_?label'`
  (also catches a camel-cased `seatLabel` mapper); for each hit, read whether the same decision also tests
  `seat_key` / `seatKey`. *Why: owner-mobile `attributeTable`
  (1c088a50) claimed a seat card by `clean(it.seat_label)` alone and owner web `lineGuestName` (a96f00eb)
  fell back to `item.seat_label` alone; both now require `seat_key` (c90191f6).*
- **D12 A client that predicts whether core will gate an action uses core's own predicate (or asks core),
  and never asks the user for less than core requires** (2026-12-07, Avi; `client-gate-prediction-drift`;
  from core ed49268c ↔ owner aa570cfc). When core refuses an action unless a condition holds (a 4xx such as
  `reason_required`, `approval_required`, `*_required`, `not_allowed`), every client that calls that route
  either (a) decides the same condition with core's predicate — the same inputs and the same rule, e.g. a
  shared helper or a field core returns (`can_void`, `needs_reason`) — or (b) lets core decide and handles
  the refusal by asking for what is missing; and no client path sends the request without a field core
  requires. A client with its own approximation of core's predicate, or a call site that omits a field core
  now requires ⇒ **P1** when users hit the refusal on a live path, else **P2**. **Trigger (core side):**
  new gate codes — `git diff <base>..HEAD -- backend layers ':!*/tests/*' | grep -noE "^\+[^+].*'(([a-z_]+_required)|approval_required|not_allowed)'"`;
  for each, name the route it guards and grep every client checkout for its path —
  `git -C <client> grep -nE '<route path fragment>' origin/main -- apps src packages ':!*.test.*' ':!*__tests__*'` —
  and read each call: does it send the field, and is any local "will core refuse?" boolean the same rule
  as core's? **Trigger (client side):** a client diff that adds a boolean deciding whether to ask the user
  for something before a core call — `git diff <base>..HEAD -- apps src packages ':!*.test.*' ':!*__tests__*' | grep -nE '^\+[^+].*(function|const) [a-z][A-Za-z]*(Started|Reason|Approval|Void|Manager)\b'` —
  find core's predicate for the same gate and compare inputs. *Why: core ed49268c (live at e7bf79b0)
  made cancelling a started line a void — 400 `reason_required` without `{reason}` when
  `item_display_status(item_status, prep_status, order_status, …) != 'ordered'`. Owner-mobile's
  `ownerOrderService.cancelOrderItem` (`packages/owner-api/src/services/orders.ts`) PATCHed with no body and
  `useDineInActions.cancelItem` asked for nothing, so every In-Kitchen/Ready cancel would 400; the fix
  aa570cfc then predicted "started" with its own `lineIsStarted` (`line.group in in_kitchen|ready`), not
  core's `item_display_status`.*
- **D13 Safety-filter tests use fixtures shaped like the REAL menu payload** (2026-12-08, Avi;
  `choices-dish-allergen-fail-open` / `choices-dish-skips-base-allergens`; from patron 5a9fb08b and core
  b04a9f68). A diff that changes diet or allergen filtering — patron `mosaicDiet.ts` / Kar filters
  (`karFilters.ts`) and the vocab they import (`mosaicCanonicalVocab.ts`,
  `lib/preferences/dietary-implied-allergens.ts`), core `routes/_choices_diet.py`, `routes/diner_menu.py`,
  `routes/public.py`, `routes/dietary_constants.py` and the shared verdict they call
  (`qrate_shared/dietary.py` `evaluate()`), recommender `filters/stage0.py` (Sage picks) — is
  proven by fixtures shaped like what core actually serves, never a hand-simplified shape. At least:
  (a) an add-ons group as the payload has it — `kind` null, `display_kind: 'addons'` (a fixture that sets
  `kind: 'addons'` / `'modifier'` tests a shape that never arrives); (b) a choices / BYO / price-varies
  dish carrying a BASE-RECIPE allergen on its own tags that NO option carries (the dish's tags are not the
  union of its options); (c) options with empty or missing `dietary` / `allergens`. A missing shape, or a
  fixture or comment that asserts a premise about real data ("the dish's tags are the union of its
  options") with no evidence from real data ⇒ **P1**. **Trigger:**
  `git diff --name-only <base>..HEAD | grep -E '(mosaicDiet|karFilters|mosaicCanonicalVocab|dietary-implied-allergens)\.ts$|routes/(_choices_diet|diner_menu|public|dietary_constants)\.py$|qrate_shared/dietary\.py$|filters/stage0\.py$'`,
  then `git diff <base>..HEAD -- <those files> | grep -niE '^[+-][^+-].*(allergen|dietary|diet)'` (a
  hit = the filter changed); then the hand-simplified markers in the tests of the same diff —
  `git diff <base>..HEAD -- '*__tests__*' '*.test.*' '*/tests/*' 'tests/*' | grep -nE "^\+[^+].*([^_[:alnum:]'\"]['\"]?kind['\"]?[[:space:]]*[:=][[:space:]]*['\"][a-z_]+['\"]|[Uu]nion of)"` —
  and read the fixtures at HEAD for (a), (b) and (c). *Why: 5a9fb08b exempted choices dishes from
  dish-level allergen checks because its fixture's dish tags were "the union of its options" and its
  add-ons groups set `kind: 'addons'`; on dev Anant, Chili-Garlic is tagged sesame + soy and Tikka
  Masala dairy while their options carry no allergens, so an allergic diner saw them with no warning
  (fixed in patron 660c4d92; core b04a9f68, whose fixture groups were all `'kind': 'modifier'`, had the
  same leak, fixed in a725c544).*
- **D14 A safety-filter change replays dev Anant's full menu at base and at HEAD** (2026-12-08, Avi;
  same traps and commits as D13). Whenever D13's first two trigger steps hit, the commit message records
  a replay of dev Anant's full menu (every dish, option and add-on, as `/diner/menu` and the public menu
  serve it) through the filter at `<base>` and at HEAD, for each diet class and dietary token the
  filter knows, and each allergen alone, and in diet + allergen pairs. It reports, per
  combination, the dishes that became visible or hidden between base and HEAD. Any dish (or option) that
  carries an allergen the diner holds — on its own tags or on an option the diner can still pick — and
  is hidden at base but visible at HEAD ⇒ **P1**. A missing replay ⇒ **P1**, because the change is not
  proven against real data. The reviewer re-runs at least one combination that holds an allergen.
  **Trigger:** D13's first two steps; then `git log --format=%B <base>..HEAD | grep -niE 'replay'` — no
  hit means no replay was recorded. *Why: none of patron 5a9fb08b / d69e3108 / 660c4d92 / 884e9d21 or core
  b04a9f68 / a725c544 / 095b4c54 / 83830512 recorded a replay, so the leak was found only by a reviewer
  reading dev data by hand. On 5a9fb08b, a replay for a sesame, soy or dairy diner would have listed
  Chili-Garlic and Tikka Masala as newly visible: their allergens are on the dish's own tags and on none
  of their options.* D30 (2026-12-18) extends this replay to every entry point the diff touches, with counts per
  entry point, and D31 puts it in the review brief.

- **D15 Every canary spec that reaches a changed control moves with the release, not only the one you
  thought of** (2026-12-08, Avi; `canary-not-moved-with-webapp`, recurring; extends D10; from patron
  e7d92eaf + c391d723 → canary 12b54d2). When D10's read says a webapp diff alters what a control does, list
  EVERY canary spec on the canary's ORIGIN default branch (or the named canary commit's tree when it is not
  yet pushed) that reaches that control's testid(s), directly or through a helper it imports, and keep the
  specs that have an `"env": "dev"` row in `infrastructure/canary-schedule-map.json` (map each row's
  `project` to its `testMatch` file in `playwright.config.ts`). Each kept spec is either changed in the named
  canary commit(s), or named in the release's commit trail as run green on demand against the new app rev
  (E6 evidence; one sweep line listing the specs and "all green" is enough). One canary commit that moves
  the spec you had in mind is not the release's canary change if other kept specs were never run.
  Unaccounted kept spec ⇒ **P2**; one that reds on the new flow ⇒ **P1** (D10). **Trigger** (run in
  `bash`: zsh does not word-split `$hits`), with `<ids>` = the testids of the controls whose effect changed
  (D10's read) and `<C>` = the canary rev:
  `hits=$(for id in <ids>; do git -C <canary> grep -lF -- "$id" <C> -- 'src/*.spec.ts' src/helpers/; done | sed "s|^<C>:||" | sort -u)`
  then grow the helper set to a fixed point (helpers import helpers, e.g. `patron-actions-interface` →
  `./patron-actions-kar`):
  `hs=$(echo "$hits" | grep '^src/helpers/'); while :; do n=$( { echo "$hs"; for h in $hs; do git -C <canary> grep -lE "\./$(basename "$h" .ts)['\"]" <C> -- src/helpers/ | sed "s|^<C>:||"; done; } | grep . | sort -u); [ "$n" = "$hs" ] && break; hs=$n; done`
  and list the specs:
  `{ echo "$hits" | grep '\.spec\.ts$'; for h in $hs; do git -C <canary> grep -lE "helpers/$(basename "$h" .ts)['\"]" <C> -- 'src/*.spec.ts' | sed "s|^<C>:||"; done; } | sort -u`
  and compare the kept list with `git -C <canary> diff --name-only <canary base>..<named canary sha(s)>` plus
  the on-demand runs the trail names. *Why: patron e7d92eaf (one-screen order flow) named canary c60b6ad,
  which moved only kar-table-share; the same grep for its changed controls (`order-now-btn`,
  `m2-review-my-order`, `m2-view-table-cart`, `m2-dock-cart`) lists 81 specs, 53 with a dev row, among them
  kar-multi (karmu-06), kar-cart-lines (karcl-07) and kar-cover-someone, which stayed red on dev until the
  55-canary sweep in 12b54d2 found them (kar-dining and kar-hero reach `m2-dock-cart` only two helpers deep).*

- **D16 A webapp call to a core route matches that route's auth AND its error body, for every actor the
  flow allows** (2026-12-11, Avi; `cross-repo-handler-contract`, recurring; from patron in-room abandon →
  core 01706c05). For every core route a webapp diff adds a call to, changes the call of, or starts
  branching on: (a) read the route's auth predicate in `handler.py` (`verify_diner_request` = Cognito
  only; `guest_auth.verify_diner_or_guest_request` = guest cookie too; owner / staff checks) and confirm it
  admits EVERY actor type that reaches that call in the flow (guest, signed-in diner, staff). A guest-first
  flow needs a core route test driving the route with a guest identity. (b) A client branch on
  `err.code === '<x>'` (or any body field) needs the route to emit exactly that field on that status
  (grep the route's handler and its error helper), and the client's test must feed the exact body core
  returns through the real fetch wrapper, not a mock of the wrapper. A flow actor the route rejects, or a
  branch on a field core never sends ⇒ **P1** when the flow is the default path for that actor (it fails
  silently), else **P2**. *Why: in-room guests check out with only the `qrate_guest` cookie (in_room.py
  B3), but the abandon cancel called `POST /diner/orders/{id}/cancel`, which was Cognito-only — a silent
  401, so the next checkout resumed the OLD order and amount; and the "call the front desk" notice keyed on
  `code: 'in_room_prepaid'`, which that route never sent. Every test mocked `cancelOrder` itself, so both
  passed review once.*

- **D17 An "undoable" claim and its per-plan cap count the undo ops of EVERY step** (2026-12-10, Avi;
  `undoable-claim-exceeds-restore-cap`; from qrate-copilot 7f3e05b, fixed in 1c75595, test
  `test_restore_cap_counts_every_step`). Any preview, confirm text or flag that tells the owner a plan can be
  undone, and any per-plan cap that protects that promise, counts the undo ops of EVERY step in the plan —
  every tool's items, plus one op per single-value step (`settings.set_tax_rate`, …) — against
  `MAX_RESTORE_OPS` (qrate-copilot `src/deny_list.py`), not just one tool's items. A cap that filters on one
  `tool_id`, or a preview that says "undoable" while the total can exceed the restore limit ⇒ **P2**, with a
  test that builds a mixed plan of exactly `MAX_RESTORE_OPS` + 1 ops across two tools and asserts it is
  refused (or not called undoable). **Trigger:**
  `git diff <base>..HEAD -- . ':!tests/*' | grep -nE '^\+.*(MAX_RESTORE_OPS|_PER_PLAN|undoable|[Uu]ndo)'`,
  then read each cap's sum: does it iterate every step, or only steps of one `tool_id`? *Why: 7f3e05b capped
  only `menu.adjust_prices` items (`owner_ops_executor.py:1577-1580`); 100 repriced dishes plus
  `settings.set_tax_rate` = 101 ops, so the preview said undoable and Restore then failed
  `snapshot_size_exceeded`.*

- **D18 An external id is normalised by the SAME function on both sides of a lookup** (2026-12-12, Avi;
  `id-normalisation-mismatch`; from qrate-core 29cebd8a, fixed in f535004b, test
  `test_option_rows_carry_the_restaurants_own_grouping_id`). When code builds a set, dict, SQL `ANY(...)`
  list or cache key from a normalised form of an id that comes from outside (Uber, Clover, DoorDash,
  Stripe, a webhook, a device, a URL) — `.lower()`, `.upper()`, `.strip()`, `str(uuid.UUID(...))`,
  `toLowerCase()`, `trim()` — the id it later looks up goes through the SAME named normaliser (one helper,
  called on both sides), not an inline copy and not the raw value. A raw or differently normalised lookup
  key ⇒ **P2** (**P1** when a miss silently drops money, an order, an allergy or a POS link), with a test
  that feeds the external id in a non-canonical form the partner can send (upper-case, braced, no
  hyphens, padded) and asserts the lookup still hits. Use a test value that the normaliser actually
  changes (a uuid of only digits survives `.upper()`/`.lower()` unchanged, so the test proves nothing).
  **Trigger:**
  `git diff <base>..HEAD -- . ':!**/tests/*' ':!**/__tests__/*' ':!**/*.test.*' | grep -nE '^\+.*(\.lower\(\)|\.upper\(\)|\.strip\(\)|uuid\.UUID\(|toLowerCase\(\)|toUpperCase\(\)|\.trim\(\))'`,
  then for each hit that feeds a set/dict/query/key, find where the same id is looked up and check it
  calls the same helper. *Why: 29cebd8a built the restaurant's own-groupings set from
  `str(uuid.UUID(str(g)))` but stamped the option with `str(g_id)`, so an Uber group id echoed upper-case,
  braced or without hyphens missed the lookup and the order line lost its grouping link silently.*

- **D19 A core refusal that does not mean "your QRate session is dead" never answers 401, and 403 only
  for a role / permission refusal** (2026-12-13, Avi; `cross-repo-handler-contract`, recurring; from
  qrate-core 2881e908, fixed in 8619447f, test `test_no_merchant_refusal_uses_401_or_403`; owner caller test
  `owner-ubereats-connection-wrapper.test.ts`). The owner webapp's shared client treats ANY 401 as an
  expired QRate session (clears the token, signs the user out) and toasts every 403 as a permission error
  (`packages/owner-api/src/owner-client.ts`); read the CALLING app's own wrapper for what it does (the
  waiter tablet session, `apps/waiter/src/lib/auth/tablet-session.ts`, locks only on its
  `SESSION_END_CODES`, so a bare 401 does not sign a tablet out). So a core route that
  refuses for a reason of its OWN — a partner token expired or was refused (Uber, Clover, Stripe, Plaid), a
  signed state is stale or for someone else, a resource is not the caller's to act on at the partner — uses
  400 / 404 / 409 / 422 / 502 with a stable `error` code, never 401; and 403 only when the QRate caller lacks
  the role or permission. A non-session refusal on 401 ⇒ **P1** when a webapp whose wrapper signs out on 401 calls the
  route (the user is signed out of QRate instead of seeing the message), else **P2**; a non-permission refusal on 403 ⇒ **P3**
  (a misleading permission toast). The webapp caller test feeds core's exact body and status through the
  REAL fetch wrapper (D16(b)) and asserts no sign-out. **Trigger (core diff):**
  `git diff <base>..HEAD -- backend ':!**/tests/*' | grep -nE '^\+.*[^0-9](401|403)([^0-9]|$)' | grep -vE 'insufficient_role|status(_code)? *== *40[13]'`
  — for each hit, read why the route refuses: QRate auth / role ⇒ fine; anything else ⇒ the finding.
  *Why: 2881e908 answered `reauth_required` (the stored Uber merchant token expired) with 401, so an owner
  pressing Disconnect a token-lifetime after connecting would have been signed out of QRate instead of
  shown "Sign in with Uber"; `state_mismatch` / `store_not_yours` on 403 double-messaged with the
  permission toast. Every unit test mocked the service, so it passed two reviews.*

- **D20 Every sibling-repo sha a commit message names is on that sibling's origin default branch**
  (2026-12-13, Avi; `stale-commit-message-after-rebase`, recurring; from qrate-owner-webapp bb8de558,
  corrected before push in 2b5f6296). A commit message that names another repo's commit — a `[DEPLOY FIRST]`
  / "needs core <sha> on dev" dependency, "types regenerated from <repo> <sha>", "canary <sha> covers this",
  "admin <sha> syncs the steps" — names a sha that `git -C <sibling> merge-base --is-ancestor <sha>
  origin/<default>` confirms, after `git -C <sibling> fetch origin`. A sha that only exists in a local
  checkout (left behind by a rebase or an amend) ⇒ **P2** when it is the deploy-order dependency (whoever
  checks the order or rolls back looks for a commit that is not on main), else **P3**. Also check the
  message's own numbers against the diff (versions, test counts, "regenerated from"). **Trigger:**
  `git log -1 --format=%B HEAD | tr '\n' ' ' | grep -oiE '\b(qrate-)?(core|owner|admin|patron|waiter|canary|recommender|copilot|payments?|shared|shared-design|wine|landing|pos|online|drinks|delivery|table-device|fw|sim|brain|customer-service|engineering-team)[a-z-]* [0-9a-f]{7,40}( (Succeeded|Failed|InProgress|Stopped|Stopping|Superseded|Cancelled))?' | grep -viE ' (Succeeded|Failed|InProgress|Stopped|Stopping|Superseded|Cancelled)$'`
  — for each hit, map the name to its checkout and run the `merge-base --is-ancestor` check; not an
  ancestor ⇒ the finding. Exempt: a sha the message itself cites as evidence that it is NOT on origin
  (a G16 dry-run naming the stale sha that motivated a rule, "… → not an ancestor"), and a pipeline
  execution id in a health list (2026-12-13 fix): a token followed by a run status (`admin 180e8b8c
  Succeeded …`), which the trigger drops, or one that is the prefix of an execution id of that repo's
  dev pipeline (`aws codepipeline list-pipeline-executions --pipeline-name qrate-cicd-<repo>-dev`). A
  token that `cat-file -e <sha>^{commit}` merely rejects is NOT exempt: a fresh clone rejects a
  local-only sha too, which is exactly the finding. The `tr` joins a name and sha that a
  wrapped line split ("Pairs with core\n01706c05"). *Why: bb8de558's message named core 7370fdb0 as the deploy-order dependency and
  type source; 7370fdb0 had been rebased to 8619447f on core main and existed only in a local checkout
  (dry-run: `merge-base --is-ancestor 7370fdb0 origin/main` → not an ancestor).*
- **D21 A diff that changes what a stored value means keeps that meaning through every read-and-write-back**
  (2026-12-13, Avi YES 2026-12-11; `legacy-projection-null-to-zero-roundtrip`, from core d8e19246 + the
  owner menu editors, fixed in core 5694f103). When a diff gives two stored values different meanings that
  used to be treated alike (NULL vs 0, `''` vs NULL, absent vs false — e.g. add-on `price_override` NULL =
  "item price", 0 = free), grep (a) every READ serializer that coerces the value (`else 0.0`, `or 0`,
  `?? 0`, `COALESCE(x, 0)`, `Number(x) || 0`) and (b) every editor that PUTs the read value back (owner /
  admin forms that send the whole list). Each round trip — serializer → editor → write route — must keep
  the distinction, with a test that reads a NULL row, saves it unchanged through the editor's real payload
  and asserts it is still NULL. A coercing serializer or write-back left in place ⇒ **P1** (a save silently
  changes prices). **Trigger:** the column(s) whose meaning the diff changes (its message, or
  `git diff <base>..HEAD | grep -nE '^\+.*(IS NULL|is None|=== null|== null|\?\? )'` near the column), then
  `git grep -nE "'<col>'.{0,60}(else 0|or 0[^.0-9])|<col>.{0,40}(\?\? 0|\|\| 0)|COALESCE\([a-z_.]*<col>, *0" HEAD -- backend layers ':!*/tests/*'`
  in core and `git -C <owner|admin> grep -nE '<col>.{0,40}(\?\? 0|\|\| 0)' origin/main -- apps packages` in
  each editor repo. *Why: d8e19246 made add-on `price_override` NULL mean "own price" and 0 mean free, but
  `_groupings_helpers._to_addon_entry` still served NULL as 0.0 and the owner InlineItemEditor / EditModal /
  MenuManagerClient PUT the whole add-ons list back, so any inline add-on edit turned every "Item price"
  member free (reviewer P1 in core and owner). Dry-run:
  the trigger with `<col>` = `price_override` on d8e19246 prints
  `backend/lambdas/api/src/routes/_groupings_helpers.py:502:        'price_override': float(price) if price is not None else 0.0,`
  plus the sides `COALESCE(mims.price_override, 0)`
  in `diner_orders.py:1226` (correct there: sides NULL = free) — the reviewer reads each hit (hit). Control
  on the fix 5694f103: the `_groupings_helpers.py:502` coercion is gone (no hit on the motivating case);
  the hits left there and on `origin/main` are the sides `COALESCE` (correct) and
  `diner_recommendations.py:4136`, a diner-only add-on serializer whose served `price` carries the rule and
  that no editor writes back (read, not a finding). On owner `origin/main` the editor grep matches the
  `?? 0` form at `InlineItemEditor.tsx:301` and `libraryWrites.ts:111` (both read and judged per the rule).*
- **D22 A generated `.d.ts` in a batch with a core spec change equals a fresh generation at push time**
  (2026-12-13, Avi YES 2026-12-11; `generated-types-stale-after-spec-change`, recurring; from patron
  c59dc3f0, fixed in fb2b976a). When a patron / admin / owner diff edits a generated API types file
  (`src/lib/api/generated/*.d.ts`, `**/generated/*-api.d.ts`), the committed file must be byte-equal to
  `openapi-typescript` run (the version pinned in the repo's `package-lock.json`) on the source spec's
  `origin/main` — core's `docs/openapi/*.yaml`, or qrate-payments for `payments-api.d.ts` — PLUS the
  batch's diff to that spec, checked right before the push — not on the core sha the builder started from. Core
  main moves (a description edit is enough), and the webapp CI stale-types gate then reds the build, or a
  rebase conflicts and "ours" keeps the stale file. Any differing line ⇒ **P1** when the webapp's CI runs
  the stale-types gate, else **P2**. **Trigger:** `git diff --name-only <base>..HEAD | grep -E 'generated/[a-z-]+\.d\.ts$'`;
  for each, `git -C <core> fetch origin`, write the spec from `origin/main` (with the batch's core commits
  applied when core is in the batch) to a temp file, run `npx openapi-typescript <tmp spec> -o <tmp d.ts>`
  from the webapp checkout, and `diff <(git show HEAD:<d.ts>) <tmp d.ts> | grep -c '^[<>]'` — non-zero is
  the finding. *Why: patron c59dc3f0 committed types "from core main" that matched neither core main nor
  the batch; fb2b976a regenerated from core 7628d2e5; a later patron batch (2026-12-12) was generated from
  core a3ae43ef while main was 7628d2e5 (reviewer P1, recurring; first P2 on 2026-12-11). Dry-run with
  patron's pinned `openapi-typescript@7.13.0` (`npx -y openapi-typescript@7.13.0`; lockfile 7.13.0 at
  c59dc3f0, fb2b976a and `origin/main`): c59dc3f0 against core 7628d2e5 → 203 differing lines, against
  a3ae43ef → 201 (hit); control on the fix fb2b976a against 7628d2e5 → 0 (no hit). The path grep matches
  every generated file on `origin/main`: patron `diner-api.d.ts` + `payments-api.d.ts`, owner
  `apps/owner/…/owner-api.d.ts` + `payments-api.d.ts` + `packages/owner-api/src/generated/owner-api.d.ts`,
  admin `admin-api.d.ts` (waiter and online have none).*
- **D23 Cumulative server state applied as a client delta is idempotent** (2026-12-13, Avi YES 2026-12-11;
  `catch-up-drops-merged-quantity`, recurring; from patron 43a5126d / cc47483f, fixed in 9086f5c7). When a
  client applies a server field that is CUMULATIVE (a catch-up's `taken_line_ids` /
  `taken_line_quantities`, a running total, a "since" set) by subtracting, dropping or adding locally, it
  must key what it already applied (by line id + version, or by recomputing from the absolute value) so
  that applying the SAME body twice changes nothing. Require a test that applies one body twice and asserts
  the second apply is a no-op. And when a client keeps PART of a line the server claimed (the guest's units
  left after a waiter took some), the kept part gets a FRESH id (`generateItemId()`), because the server
  keeps dropping the claimed id from every later write and from Place. Missing double-apply test ⇒ **P2**;
  a kept remainder under the claimed id ⇒ **P1** (the units never reach the kitchen). **Trigger:**
  `git diff <base>..HEAD -- src apps ':!*.test.*' ':!*__tests__*' | grep -cE '^\+.*(taken_line_quantities|taken_line_ids|applyCatchUp|catchUp|topics_since|released_lines)'`
  non-zero ⇒ `git diff <base>..HEAD -- '*.test.*' '*__tests__*' | grep -ciE '^\+.*(twice|idempot|same body)'`
  (0 = no double-apply test) and read the remainder path for the id it keeps. *Why: 43a5126d dropped a
  taken line id whole, losing units a later same-dish add had merged into it; cc47483f subtracted
  `taken_line_quantities` on EVERY catch-up although core's value is cumulative, so a grown line kept its
  extra units once and was dropped on the next catch-up; its leftover also kept the taken id, which core's
  `drop_taken_lines` removes at Place (reviewer P2 ×3, recurring). Dry-run on cc47483f: first grep → 4,
  double-apply test grep → 0 (hit); control on the fix 9086f5c7: 1 and 1 (no hit). On patron
  `origin/main` the test grep matches each existing form: "the same body" (`TableSessionContext.realtimeFeed.test.tsx:334`),
  "never twice" (`…realtimeFollowups.test.tsx:16`), "is idempotent" (`TableSessionContext.test.tsx:972`).*
- **D24 A webapp client for a new core route treats the old core's 404 as "feature off"** (2026-12-13, Avi
  YES 2026-12-11; `deploy-second-before-core-deployed`, recurring; from waiter b9fff82, fixed in 9a0976c).
  A `[DEPLOY SECOND]` client can still run against an older core: prod and staging until the core release,
  dev during a rollback. When the route is absent there, that core answers its GENERIC 404 (a body with no
  feature code, e.g. `{"message": "Not found"}`), not the new route's own "disabled" code. The client must
  treat ANY 404 (and 501) from that route as "feature off" and stop — never a retry, poll or reconnect loop
  — with a unit test that feeds the old core's literal 404 body. A client that turns off only on the new
  route's own code ⇒ **P1** when the code path runs in prod builds (it hammers prod forever), else **P2**.
  **Trigger:** `git diff <base>..HEAD -- src apps packages ':!*.test.*' ':!*__tests__*' | grep -E '^\+' | grep -nE '(^|[^0-9])404([^0-9]|$)'`
  — the reviewer reads EVERY hit (a 404 can be tested as `=== 404`, `[404, 501].includes`, a `case 404`, a
  helper). The mechanical finding form is a hit that also matches `grep -E '404.*\.(error|code) *===|\.(error|code) *===.*404'`
  (a 404 that also requires a body code); it is the finding when the route is new to an older core, and
  the tests must feed the generic 404 body.
  *Why: in b9fff82 only `404 {"error":"realtime_disabled"}` turned the waiter's realtime feed off; prod core
  5690fcb had no realtime route (generic 404) and the prod build sets `NEXT_PUBLIC_WS_URL`, so every prod
  waiter screen would have sent a ticket every 10 s and a version GET every 5 s, forever (reviewer P1). An
  earlier waiter batch called seats/billing routes before core's dev run finished (P2). Dry-run: over that
  batch (`git diff eae3cc4^..b9fff82`) the trigger prints 4 hits and the finding form 1, `realtime-service.ts`
  `if (e?.response?.status === 404 && e.response.data?.error === 'realtime_disabled')` (hit). Control on
  the fix 9a0976c: 4 hits, finding form 0 (`return status === 404 || status === 501;`, no hit). On
  `origin/main` the trigger matches 25 waiter / 79 patron / 95 owner / 20 admin lines; the finding form
  matches 3, none a new-route feature-off check: patron `placeOrder.ts:586` (`room_not_listed`, a domain
  refusal on an existing route), owner `customersErrors.ts:13` (`code === 'not_found' || status === 404`,
  either one) and owner `support.ts:64` (treats the absent route as unavailable).*

- **D25 A safety verdict that cannot read its data hides at least as much as one that can** (2026-12-15, Avi;
  `fail-open-default-on-read-error`; from patron af06a4e2, fixed in 70519e6e — local shas of the patron D&A
  batch, not yet on patron main on 2026-12-15; af06a4e2 was later rebased as 6252060d, same patch-id). When a diet, allergen or other
  safety/filter verdict has a FAILURE path — the data it judges by (the owner's dietary vocab, the catalog,
  the diner's profile, a member's tags) failed to load (429 / 5xx / offline), is still loading, or came back
  empty — that path is replayed against the success path for EVERY option the verdict knows (each diet class,
  each dietary token, each allergen alone) on real menus (dev Anant at least, as in D14), and for every option
  the set it hides on failure CONTAINS the set it hides on success ("visible on failure but hidden on success"
  = 0). The proof is a unit test that loops over every option, or a replay recorded in the commit message
  with the per-option counts. A safety check that cannot load its data refuses; it never passes, and it
  never falls back to a narrower mapping (e.g. gluten-free mapped only to wheat when the vocab is null).
  A failure path that hides less for some option ⇒ **P2**; **P1** when that option is an allergen the diner
  holds (a dish carrying it becomes visible or addable). No replay or loop test ⇒ **P2**.
  **Trigger** (`<code>` = `-- . ':!*.test.*' ':!*__tests__*' ':!*/tests/*' ':!*.spec.*'`):
  scope, every hit read: `git diff <base>..HEAD <code> | grep -E '^\+' | grep -niE '(vocab|catalog|profile|allerg|diet|halal|filter|menu)[A-Za-z]*(Failed|Loading|Error)\b|(vocab|catalog|profile|allerg|diet|halal|filter|menu)[A-Za-z]* *\?\? *null'`
  — each hit is a failure or loading branch of a verdict's input; name the replay or loop test for it.
  Mechanical finding form (a verdict handed a null input with no failure flag, so it runs its success
  logic on nothing):
  `git diff <base>..HEAD <code> | grep -E '^\+' | grep -nE '(^|[^.A-Za-z_])([a-z][A-Za-z]*(Seed|Filters?|Clash|Verdict|Passes|Allowed|Safe|Guard)[A-Za-z]*|[a-z_]+_(seed|filters?|clash|verdict|passes|allowed|safe|guard)[a-z_]*)\(.*(\?\? *null *[,)]|[(,] *(null|None) *[,)])' | grep -viE 'fail|error|loading'`
  — each hit is the finding unless the callee is shown to treat that null as "refuse" for every option.
  *Why: af06a4e2 seeded the Kar filters with `vocab = null` when `/diner/dietary-options` failed
  (`resolveKarProfileSeed(profileDiet, filterOptions, ownerVocab ?? null, …)` in KarMenu and
  `resolveKarProfileSeed(profile, NO_OPTIONS, null, tags)` in karDietClash), which ran the success mapping
  with no owner rows, so a gluten-free diner was mapped only to the wheat allergen and saw dishes the
  success seed hid (reviewer P2). 70519e6e passes `{ vocabFailed }` and seeds the UNION of every success
  path; its replay on dev Anant (191 dishes) and Farm + Oak (284), all 15 options, found 0 dishes visible
  on failure but hidden on success. Dry-run: on af06a4e2 the scope trigger prints 3 lines and the finding
  form 2 (KarMenu.tsx and karDietClash.tsx, the two calls above) (hit); on the fix 70519e6e the scope trigger
  prints 6 and the finding form 0 (both calls now carry `vocabFailed`). On `origin/main` (`git grep` of the
  same patterns over the tree, minus tests, `.d.ts`, `.json`, `.md`) the scope pattern matches 17 patron /
  5 owner / 2 waiter / 0 online / 0 core lines, and the finding form matches 1: owner `LiveOrders.tsx:113`
  `setFilter(f); setRejecting(null);` (a state setter, not a verdict). Array `.filter(` and `?? []` are
  excluded on purpose: they matched 18 non-verdict lines across the repos.*

- **D26 A client verdict on REPLAYED members judges each member with the dish sheet's member rules** (2026-12-15,
  Avi; `reorder-replays-unjudged-members`; from patron af06a4e2, fixed in 70519e6e, as in D25). Order again, reorder,
  past-visit "Again", "Add one for me" and any other door that re-adds a recorded line replays that line's
  members (sides, add-ons, a choices dish's picks and included items). Its verdict judges each member exactly
  as the dish sheet would when the diner picks it there: in patron, `useKarCompositionOptions` —
  `CHOICES_MEMBER` (`untaggedFailsHalal`) for a CHOICES dish's picks, `PLAIN_MEMBER` for add-ons and a plain
  dish's groups, a spice level never diet-judged, and a member id the payload does not carry fails closed. A
  replay verdict with its own member rules (plain rules for a choices pick, or skipping members) ⇒ **P2**;
  **P1** when the difference lets a member carrying an allergen the diner holds be added. The diff carries a
  unit test per member kind (choices pick, add-on, spice) that the replay verdict and the dish sheet agree.
  **Trigger** (`<code>` as in D25): scope, every hit read:
  `git diff <base>..HEAD <code> | grep -E '^\+' | grep -niE 'reorder|order.?again|past.?visit|replay|memberIds'`
  — for each hit that decides whether a replayed line may be added, name the dish sheet's rules it uses.
  Mechanical finding form (the member predicate called with its default, plain options):
  `git diff <base>..HEAD <code> | grep -E '^\+' | grep -nE 'memberPassesFilters\(([^,()]+,){4}[^,()]+\)'`
  — each hit is the finding when the member can be a choices pick; read wrapped calls
  (`grep -nE 'memberPassesFilters\([^)]*$'`) by hand.
  *Why: af06a4e2 added the replay verdict to karDietClash with
  `!memberPassesFilters(id, members, a.diet, a.dietary, a.allergens)`, so an untagged pick of a choices dish
  passed Halal on Order again while the dish sheet hid it (reviewer P2). 70519e6e sorts the grouping's
  members into picks / add-ons / spice and passes `choices && picks.has(id) ? CHOICES_MEMBER : PLAIN_MEMBER`.
  Dry-run: on af06a4e2 the scope trigger prints 30 lines and the finding form 1, karDietClash.tsx
  `!members.has(id) || !memberPassesFilters(id, members, a.diet, a.dietary, a.allergens));` (hit); on the fix
  70519e6e the scope trigger prints 5 and the finding form 0 (the call wraps onto the options line). On
  patron `origin/main` the finding form matches 1, `lib/preferences/memberDietaryFilter.ts:65` (`memberAllowed`,
  the legacy CompositionPage's ADD-ON filter: plain rules are the dish sheet's rules for add-ons, so not a
  finding); waiter, owner, online and core have no `memberPassesFilters`.*
- **D27 Every patron / admin / owner push re-checks its generated core types against core `origin/main`, even
  when the diff does not touch them** (2026-12-16, Avi YES 2026-12-16; `generated-types-stale-after-spec-change`,
  recurring; from patron e596e7c2, the tip-presets commit the reviewer blocked, pushed as 533280c0). The dev
  deploy of qrate-patron-webapp and qrate-admin-webapp runs the OpenAPI stale-types gate (qrate-core
  `infrastructure-cdk-cicd/lib/cicd-openapi-types-gate.ts`): it regenerates the types from core `main`'s
  `docs/openapi/` at deploy time and fails Deploy-Dev on any difference. Core main moves under a webapp diff
  that never edits the types, so D22 (which fires only on an edited `.d.ts`) does not see it. On EVERY push to
  those two repos, regenerate from core `origin/main` (plus the batch's core commits when core is in the batch,
  as in D22) and diff the committed file. Any differing line ⇒ **P1**: the builder runs
  `npm run generate:types` against a freshly fetched core main and commits the result. **Trigger:** the repo
  is qrate-patron-webapp (`F=src/lib/api/generated/diner-api.d.ts Y=diner-api.yaml`) or qrate-admin-webapp
  (`F=apps/admin/src/lib/api/generated/admin-api.d.ts Y=admin-api.yaml`); then, with the
  `openapi-typescript` version pinned in the repo's `package-lock.json` (7.13.0 in both today):
  `git -C <core> fetch -q origin main && T=$(mktemp -d) && git -C <core> archive origin/main docs/openapi | tar -x -C "$T" && npx -y openapi-typescript@7.13.0 "$T/docs/openapi/$Y" -o "$T/gen.d.ts" >/dev/null && diff <(git show HEAD:"$F") "$T/gen.d.ts" | grep -c '^[<>]'`
  — non-zero is the finding. **Owner too** (2026-12-17, Avi YES 2026-12-17): qrate-owner-webapp has no
  Deploy-Dev types gate, but every owner service call is typed from `packages/owner-api`, so a stale file hides a
  changed core field until the next regen. Run the same trigger with
  `F=packages/owner-api/src/generated/owner-api.d.ts Y=owner-api.yaml` (openapi-typescript 7.13.0 in owner's lockfile
  too); non-zero ⇒ **P2**: the builder runs `npm run generate:types` in `apps/owner` against freshly fetched core
  main and commits the result. (`apps/owner/src/lib/api/generated/owner-api.d.ts` is a re-export shim,
  `export * from '@qrate/owner-api/generated/owner-api'`: never regenerate it or diff it against core.) Owner dry-run: owner 5d3a2d5e (the
  parent of e0083264, the "regenerate types for Server + Host fields" fix) against core f7dc412d → 79 (hit);
  e0083264 → 0 and owner `origin/main` 970be68f → 0. *Why: patron e596e7c2 (tip presets) touched no generated file, but its
  `diner-api.d.ts` was generated from core 2e874054 while core `origin/main` was 233a4a75 (3513b26d and
  233a4a75 had changed `diner-api.yaml`): 353 differing lines, reviewer P1 on 2026-12-16; the builder rebased
  onto patron 0286bf3f ("types from core main") and pushed 533280c0. Dry-run in the G16 commit message.*
- **D28 An owner setting that reaches guests at payment time works on EVERY guest payment method, or the owner
  page says where it does not** (2026-12-16, Avi YES 2026-12-16; `owner-setting-ignored-by-patron`,
  recurring; from core ee79d65a / owner e981446a / patron 533280c0). A setting the owner makes that changes
  what a guest is asked or charged when paying (tip presets and tipping on/off, gratuity, surcharges, service
  charges, ...) takes effect on every guest payment method — today Stripe (`PayYourCheck`), Clover pay
  (`CloverPayYourCheck`) and QRate card / Dejavoo (`DejavooPayYourCheck`, and the `/pay` page
  `PayTicketPage`) — or the owner page hides the control, or labels it, for each method it does not reach. A
  method that silently ignores the setting ⇒ **P1** (the owner is shown a choice guests on that method never
  see). **Trigger**, in a patron diff: (1)
  `git diff <base>..HEAD -- src ':!*.test.*' | grep -nE '^\+.*(tip_settings|[Tt]ipPresets|gratuity|surcharge|service_?charge|serviceCharge)'`
  — any hit; take R = the reader of that setting the diff adds to a pay sheet (e.g. `useTipPresets`); (2)
  `for f in $(git ls-files src | grep -E '/(PayYourCheck|CloverPayYourCheck|DejavooPayYourCheck|PayTicketPage)\.tsx$'); do git grep -qE "$R" HEAD -- "$f" || echo "$f"; done`
  — each printed sheet is the finding, unless that sheet charges an amount core already computed with the
  setting in it, or the owner page on qrate-owner-webapp `origin/main` hides or labels the control for that
  method (both read by hand). A core or owner diff that adds such a setting names, in its message, the
  patron sheets that will apply it and the owner-page label for the rest. *Why: the tipping presets
  reached the Stripe and Clover pay sheets but not Dejavoo, which took the tip on iPOSpays' page with its own
  amounts, while the owner page (TippingPresetsCard) offered the presets for every method. Dry-run in the
  G16 commit message.*
- **D29 A client never sends an empty filter set until the inputs that decide it have loaded** (2026-12-17, Avi YES
  2026-12-17; `fail-open-default-on-read-error`, recurring; from patron 9dd5da65, fixed in fca4da09). D25's
  request-side twin. A server route can read a MISSING filter param as "use this guest's own saved filters" and an
  EMPTY one as "this guest has no filters" (core's Sage routes `GET /diner/rec/{token}`, `GET /diner/sage-orders` and
  `POST /diner/sage-order/{token}/claim` fall back to the signed-in profile only when `dietary` / `allergens` are
  absent). A client that sends `""` or `[]` before it knows the real set switches that protection off. So every
  client request that carries a diet, allergen or other safety filter set (`dietary`, `allergens`, `diet`, `filters`,
  `excludes`) goes out only once EVERY input that decides the set has loaded: the signed-in profile (a profile read
  that failed, or came back token-only without the diet fields, is NOT loaded), the owner's diet vocabulary, saved
  prefs and this visit's opt-outs. Until then the client sends no filter param at all, so the server's own fallback
  stands. The diff carries a unit test for the loading state and for a failed profile read, each asserting that no
  filter param is sent. A request that can go out with an empty set while an input is loading or failed ⇒ **P1**
  when the set guards allergens or a diet (a dish the guest's saved filters hide can be offered or added), else
  **P2**; no loading-state test ⇒ **P2**. A server route whose missing and empty params mean different things says
  so in its OpenAPI description (D7 covers that doc). **Trigger** (`<code>` = `-- . ':!*.test.*' ':!*__tests__*'
  ':!*.spec.*' ':!e2e/*' ':!*.d.ts' ':!*Tests.swift'`): scope, every hit read:
  `git diff <base>..HEAD <code> | grep -E '^\+[^+]' | grep -niE "(dietary|allergens?|diet|filters?|excludes?|exclusions?)['\"]?[[:space:]]*:[^,;]*(\.join\(|\?\?|\|\||\? *\{|diet\.|filters?\.)|(searchParams|params|query|qs)\.(set|append)\(['\"](dietary|allergens?|diet|filters?)|[?&](dietary|allergens?|diet|filters?)=|URLQueryItem\(name: *\"(dietary|allergens?|diet|filters?)"`
  — for each hit that reaches a server request, name every input that decides the set and the condition the send
  waits on; mechanical finding form: the scope prints at least one line and
  `git diff <base>..HEAD -- '*.test.*' '*__tests__*' '*Tests.swift' | grep -E '^\+[^+]' | grep -ciE "loading|not (yet )?loaded|before[^.]{0,30}load|token-only|isLoading|hydrat|profile (is )?(still )?(pending|unknown)"`
  is 0. *Why: 9dd5da65 sent the guest's active Kar diet to the Sage routes as comma lists, always, "empty = no
  filters" (`karDietClash.tsx` `karSageDietQuery`, `lib/sage/dietQuery.ts:22`), so while a signed-in diner's profile
  was still loading, or after `/diner/profile` failed, the phone sent empty lists, core skipped its profile fallback
  and a peanut dish could be claimed into the cart (reviewer P1, 2026-12-17). fca4da09 sends the diet only when it is
  the whole diet (`sageDietKnown`: a guest, or a signed-in diner whose profile prefs are loaded;
  `KarDietFilterProvider sendToServer`) and tests the loading, token-only and loaded profiles. Dry-run in the
  2026-12-17.4 gate commit message. iOS XCTest files (`*Tests.swift`) count as tests (2026-12-18.1): before, a
  qrate-patron-ios diff with its loading-state test was still a finding.*

- **D30 A diet / allergen filter change is compared on REAL dev menus at every entry point it touches, with newly
  hidden / newly shown counts per entry point** (2026-12-18, Avi YES 2026-12-18; `safety-filter-no-real-menu-replay`,
  recurring; from core 9505bc99 / patron be7f5446 / recommender 038a2c3). Extends D14 (which asks for one dev Anant
  replay) to every door a diner reaches the verdict through. For any diff that changes diet or allergen filtering, the
  builder runs a before/after comparison over REAL dev menus (dev Anant at least, plus any other dev restaurant the
  change targets; fixtures do not count, D13 covers those) at `<base>` and at HEAD, through EVERY entry point the diff
  touches, and records per entry point the dishes / drinks / options newly hidden and newly shown. Entry points (a
  diff that changes a SHARED module reaches every entry point of its repo): core `/diner/menu`
  (`routes/diner_menu.py` `_filter_menu_safe`), public `?dietary=` (`routes/public.py`), the Sage routes
  (`routes/sage_diet.py`, `diner_rec.py`, `table_device_order.py`: rec, sage-orders, claim), top picks
  (`routes/diner_recommendations.py`, `diner_dislike.py`), Bartender (`routes/diner_cocktail_recommendations.py`),
  Sommelier (`routes/diner_wine_diet.py`), pairings (`qrate_shared/pairing_conflicts.py`), waiter seat diet
  (`routes/table_guest_dietary.py`), shared: `qrate_shared/dietary.py`, `routes/dietary_constants.py`,
  `_choices_diet.py`, `dietary_applicability.py`; recommender stage0 (`filters/stage0.py`; shared
  `constants/dietary.py`); patron Kar filters (`karFilters.ts`), `karDietClash.tsx` (For You, quick order, Order
  again, Add one for me), the vocab-failed fallback (any changed `vocabFailed` line), Sommelier (`KarSommelier.tsx`,
  `useWineDietFacts.ts`), Bartender (`KarBartender.tsx`, `useCocktailCatalog.ts`), Sage (`lib/sage/*.ts`,
  `KarSage*.tsx`), shared: `mosaicDiet.ts`, `mosaicCanonicalVocab.ts`, `addGuard.ts`, `karAllergenGuard.ts`,
  `dietary-implied-allergens.ts`, `memberDietaryFilter.ts`; waiter seat warnings (`lib/tablet/menuModel.ts`
  `guestFit`, `profilePrefs.ts`, `seating.ts`); qrate-online-webapp guest diet filters (`lib/menu/filters.ts`,
  `sheetFilters.ts`, `m8/DietTray.tsx`); qrate-drinks-webapp filters (`lib/drinks/filters.ts`). A diet / allergen
  filter outside these files (any other repo, e.g. qrate-patron-ios, or a new door) is silent in the trigger: the
  reviewer applies D30 and D31 by hand there, and the diff that adds such a door adds its row to `E`. An entry point the change cannot move may be recorded as
  `0 / 0` only after it was run. The record is in the commit message (as D14). A touched entry point the comparison
  does not name, no newly hidden / newly shown counts, or a comparison over fixtures only ⇒ **P1**; any dish carrying
  an allergen the diner holds that is newly shown at any entry point is D14's P1. The reviewer re-runs at least one
  entry point. **Trigger** (python, from the repo root; prints `MISSING <entry point> <- <file>` for each touched
  entry point the comparison paragraphs (those that say replay, before/after, base vs HEAD or comparison) do not
  name, `NO-COMPARISON`, `NO-REAL-MENU` or `NO-COUNTS`; nothing when the diff changes no diet line in a mapped file;
  with a third argument it reads that file instead of the commit messages, for D31):
  `python3 - <base> HEAD [<brief-file>] <<'EOF'`
  `import re,subprocess as s,sys`
  `b,h=sys.argv[1:3]; g=lambda *a: s.run(['git',*a],capture_output=True,text=True).stdout`
  `E=[('core','/diner/menu',r'routes/diner_menu\.py$',r'/diner/menu|diner_menu|_filter_menu_safe'),`
  ` ('core','public ?dietary=',r'routes/public\.py$',r'\?dietary=|routes/public|public\.py|public\.get_restaurant_menu'),`
  ` ('core','Sage routes',r'routes/(sage_diet|diner_rec|table_device_order)\.py$',r'(?-i:(?<![a-z])|(?=[A-Z]))sage'),`
  ` ('core','recommendations / top picks',r'routes/(diner_recommendations|diner_dislike)\.py$',r'diner_recommendations|\btop.?picks'),`
  ` ('core','Bartender',r'routes/diner_cocktail_recommendations\.py$',r'(?-i:(?<![a-z])|(?=[A-Z]))bar ?tender|(?-i:(?<![a-z])|(?=[A-Z]))cocktail'),`
  ` ('core','Sommelier',r'routes/diner_wine_diet\.py$',r'(?-i:(?<![a-z])|(?=[A-Z]))sommelier|(?-i:(?<![a-z])|(?=[A-Z]))wine.?diet'),`
  ` ('core','pairings',r'qrate_shared/pairing_conflicts\.py$',r'(?-i:(?<![a-z])|(?=[A-Z]))pairing'),`
  ` ('core','waiter seat diet',r'routes/table_guest_dietary\.py$',r'(?-i:(?<![a-z])|(?=[A-Z]))seat|(?-i:(?<![a-z])|(?=[A-Z]))table.?guest'),`
  ` ('rec','stage0',r'filters/stage0\.py$',r'(?-i:(?<![a-z])|(?=[A-Z]))stage.?0'),`
  ` ('patron','Kar filters',r'kar/karFilters\.ts$',r'(?-i:(?<![a-z])|(?=[A-Z]))kar ?filter'),`
  ` ('patron','karDietClash',r'kar/karDietClash\.tsx$',r'(?-i:(?<![a-z])|(?=[A-Z]))kar ?diet.?clash|(?-i:(?<![a-z])|(?=[A-Z]))diet.?clash'),`
  ` ('patron','vocab-failed fallback',r'^$',r'(?-i:(?<![a-z])|(?=[A-Z]))vocab.?fail'),`
  ` ('patron','Sommelier',r'kar/KarSommelier\.tsx$|useWineDietFacts\.ts$',r'(?-i:(?<![a-z])|(?=[A-Z]))sommelier'),`
  ` ('patron','Bartender',r'kar/KarBartender\.tsx$|useCocktailCatalog\.ts$',r'(?-i:(?<![a-z])|(?=[A-Z]))bar ?tender'),`
  ` ('patron','Sage',r'lib/sage/[^/]+\.ts$|kar/KarSage[A-Za-z]*\.tsx$',r'(?-i:(?<![a-z])|(?=[A-Z]))sage'),`
  ` ('waiter','seat warnings',r'lib/tablet/(menuModel|profilePrefs|seating)\.ts$',r'(?-i:(?<![a-z])|(?=[A-Z]))guest.?fit|(?-i:(?<![a-z])|(?=[A-Z]))seat'),`
  ` ('online','online ordering diet filters',r'lib/menu/(filters|sheetFilters)\.ts$|m8/DietTray\.tsx$',r'(?<![\w-])online(?![\w-])|(?-i:(?<![a-z])|(?=[A-Z]))diet ?tray|(?-i:(?<![a-z])|(?=[A-Z]))sheet.?filters'),`
  ` ('drinks','drinks app filters',r'lib/drinks/filters\.ts$',r'(?<![\w-])drinks?.?(app|filters?)|lib/drinks')]`
  `SH={'core':r'qrate_shared/dietary\.py$|routes/(dietary_constants|_choices_diet|dietary_applicability)\.py$',`
  ` 'rec':r'qrate_recommender/constants/dietary\.py$',`
  ` 'patron':r'core/(mosaicDiet|mosaicCanonicalVocab|addGuard)\.ts$|kar/karAllergenGuard\.ts$|dietary-implied-allergens\.ts$|memberDietaryFilter\.ts$'}`
  `D=r'^[+-](?![+-]).*(allerg|diet|vegan|vegetarian|halal|kosher|gluten|dairy|vocab)'`
  `F={f:g('diff',f'{b}..{h}','--',f) for f in g('diff','--name-only',f'{b}..{h}').split() if not re.search(r'__tests__|/tests?/|\.test\.|\.spec\.|(^|/)test_|\.d\.ts$',f)}`
  `F={f:d for f,d in F.items() if re.search(D,d,re.I|re.M)}`
  `need={}`
  `for grp,ep,fr,_ in E:`
  `  for f,d in F.items():`
  `    if re.search(fr,f) or re.search(SH.get(grp,'^$'),f) or (ep.startswith('vocab') and re.search(r'^[+-](?![+-]).*vocab.?failed',d,re.I|re.M)): need.setdefault(ep+' ('+grp+')',(f,_))`
  `if need:`
  `  t=open(sys.argv[3]).read() if len(sys.argv)>3 else g('log','--format=%B',f'{b}..{h}')`
  `  c='\n'.join(p for p in re.split(r'\n\s*\n',t) if re.search(r'\breplay|\bbefore.?(/|and|vs\.?)?.?after|\bbase vs\.? ?head|\bcomparison',p,re.I))`
  `  if not c: print('NO-COMPARISON', sorted(need))`
  `  else:`
  `    for ep,(f,n) in sorted(need.items()):`
  `      if not re.search(n,c,re.I): print('MISSING',ep,'<-',f)`
  `    if not re.search(r'(?-i:\bdev (?!(Code)?Pipeline\b|Deploy|E2E|CI\b)[A-Z][a-z])|/restaurants/[0-9a-f]|\banant\b|\bfarm ?\+ ?oak|\bpipeline cafe',c,re.I): print('NO-REAL-MENU')`
  `    if not re.search(r'\bnewly (hidden|visible|shown)',c,re.I): print('NO-COUNTS')`
  `EOF`
  — every printed line is the finding. A new diet entry point (a route or a door that calls the verdict) is added to
  `E` in the same diff that adds it. *Why: 9505bc99 changed `qrate_shared/dietary.py`, `public.py`, `sage_diet.py`
  and the cocktail route, but its replay ran only `diner_menu._filter_menu_safe` (core), `applyKarFilters` (patron)
  and `stage0.hard_filter` (recommender); the reviewer found the public `?dietary=` branch unreplayed (P3,
  2026-12-18) and a Bartender / core divergence on be7f5446 (P3), and the first round of the same batch carried no
  comparison at all (P1 ×3). Dry-run in the 2026-12-18.1 gate commit message. 2026-12-19.2 anchored every name pattern
  (G16 decoy rule): `\bonline` and `drinks` had matched the repo names `qrate-online-webapp` / `qrate-drinks-webapp`.*
- **D31 The review brief of a diet / allergen filter change carries the D30 comparison, per entry point**
  (2026-12-18, Avi YES 2026-12-18; same trap and commits as D30). Whenever D30's trigger has scope (it prints
  anything when run on the commit messages, or the diff changes a mapped file's diet lines), the builder's brief
  itself states the real-menu before/after comparison for every touched entry point with its newly hidden / newly
  shown counts; a pointer such as "the replay is in the commit message" does not count. A brief that lacks the
  comparison or omits an entry point the diff touches ⇒ **P1 BLOCK**, even when the commit message has it (the brief
  is what tells the reviewer what was proven). In a batched review, run it per repo. **Trigger:** save the brief to a
  file and run D30's script with it as the third argument, `python3 - <base> HEAD <brief-file>`; every printed line
  is the finding. *Why: the first-round brief of the 9505bc99 / be7f5446 / 038a2c3 batch had no comparison and the
  re-review brief only said the replay was "recorded in both commit messages", so the missing entry points surfaced
  only when the reviewer replayed by hand. Dry-run in the 2026-12-18.1 gate commit message.*

- **D32 A guest-facing change checks every canary that drives that surface — for what each filter, choice and
  label MEANS, not only for ids that disappear; "the canary only runs on demand" is no exemption** (2026-12-18, Avi
  YES 2026-12-18; `canary-not-moved-with-webapp`, recurring — D10, D15; from qrate-online-webapp 839f092 → canary
  617876d7). Applies to a diff in a guest-facing app — qrate-online-webapp, qrate-patron-webapp, qrate-waiter-webapp
  (its tablet and host stand face guests), qrate-wine-webapp, qrate-drinks-webapp, qrate-pos-webapp — on top of D10 /
  D15. (1) **The surface's canaries:** every spec on the canary's ORIGIN default branch (or the named canary commit's
  tree) that drives the app — it names the app's base-URL variable directly or through a helper it imports
  (online `ONLINE_BASE_URL`, patron `PATRON_BASE_URL`, waiter `WAITER_BASE_URL`, wine `WINE_BASE_URL`, pos
  `POS_BASE_URL`; owner `OWNER_(MOBILE_)?BASE_URL` for D10 / D15) — whatever its schedule row says: `onDemandOnly`, no
  `"env": "dev"` row at all (which D15 drops), "not scheduled", "this task was scoped to the app repo" and "a
  follow-up will move it" are not exemptions (canary schedules stay off and canaries are run by hand, Avi
  2026-12-02).
  (2) **Meaning:** for each such spec that names a test id, option key, value or label the diff adds, removes or
  renames — or an option whose meaning changed with no rename (a diet rule, a price or time predicate, what a chip
  includes; `git -C <canary> grep -nwiF '<option label>' <C> -- <specs>`) — read the spec's ORACLE (its expected-set
  function, its journey text) against the new behaviour: a removed chip it still clicks, a filter result it still
  computes by the old rule, a label it still reads. (3) **Accounted:** each such spec is changed in a canary commit
  the release names (D10's `canary <sha>` and push order, pushed in the same session) or recorded run green on demand
  against the new app rev (E6). An oracle that contradicts the new meaning with no canary change in the release ⇒
  **P1** (it reds, or worse, stays green on a rule the app no longer has); a listed spec neither moved nor run ⇒
  **P2**. **Trigger** (bash: zsh does not word-split), `<app>` and `<canary>` checkouts, `<C>` the canary rev,
  `<V>` the base-URL variable, `<moved>` the canary shas the release names (may be empty):
  `s=$(git -C <canary> grep -lE '<V>' <C> -- src | sed "s|^<C>:||"); hs=$(echo "$s" | grep '^src/helpers/'); while :; do n=$( { echo "$hs"; for h in $hs; do git -C <canary> grep -lE "\./$(basename "$h" .ts)['\"]" <C> -- src/helpers/ | sed "s|^<C>:||"; done; } | grep . | sort -u); [ "$n" = "$hs" ] && break; hs=$n; done; specs=$( { echo "$s"; for h in $hs; do git -C <canary> grep -lE "helpers/$(basename "$h" .ts)['\"]" <C> -- 'src/*.spec.ts' | sed "s|^<C>:||"; done; } | grep -E '^src/[^/]+\.spec\.ts$' | sort -u)`
  `d=$(git -C <app> diff <base>..HEAD -- src apps ':!*.test.*' ':!*__tests__*' ':!e2e/*' | grep -E '^[-+][^-+]'); keys=$( { echo "$d" | grep -oE "[A-Za-z]*[tT]est[iI]d=(\"[^\"]*\"|'[^']*'|\{[^}]*\}?)" | grep -oE "[\"'\`][a-z][a-z0-9-]{2,}" | cut -c2-; echo "$d" | grep -oE "\b(key|value|label|id): *['\"][^'\"]{3,40}['\"]" | sed -E "s/^[a-z]+: *['\"]//; s/['\"]$//"; } | sort -u)`
  `moved=$(for c in <moved>; do git -C <canary> diff --name-only "$c^" "$c"; done | sort -u); echo "$keys" | while IFS= read -r k; do [ -n "$k" ] || continue; git -C <canary> grep -lwF -- "$k" <C> -- $specs $hs | sed "s|^<C>:||" | grep -vxF -f <(printf '%s\n' "$moved") | while IFS= read -r f; do printf '%s :: %s\n' "$k" "$f"; done; done`
  — each printed `<key> :: <file>` is a spec (or a helper: list its specs as D15 does) to read for (2) and account for
  in (3). It reads the ids and option keys on the changed lines (every quoted id in a `data-testid=` / `testId=` /
  `*TestId=` value, ternaries and `` `filter-${key}` `` prefixes included) plus quoted `key:` / `value:` / `label:` /
  `id:` literals; an id held only in a variable (`data-testid={testId}`) is read at its caller, as C10 says.
  D10's file-level id list still applies for a control whose effect changed with no line naming it. Related: C8
  (rendered text), C10 / C11 (testid removals wait for the canary origin), D30 (real-menu diet comparison), E6.
  *Why: 839f092 ported the patron Kar Filters to the online storefront: Vegetarian / Vegan / Gluten-free each
  gained 12 dishes (alcohol exempt) and the "Under $10" chip went away, while canary `online-diet-filter` still
  clicked `filter-under10` (odf-05/06) and computed odf-02..04 by the old rule. Its pre-rebase draft deferred the
  canary as "scoped to qrate-online-webapp only" with the schedule row `onDemandOnly`; the pushed 839f092 names
  canary 617876d7, which moved the spec, and canary 73e944bd records its Fargate on-demand green. Dry-run in the
  2026-12-18.3 gate commit message.*

- **D33 A profile read that came back without its diet / allergen fields is never applied client-side as "no
  preferences"** (2026-12-18, Avi YES 2026-12-18; `fail-open-default-on-read-error`, recurring; from the
  reviewer-blocked draft of qrate-online-webapp 15da08b, which shipped the fix). Extends D29 from requests to
  filters applied in the client. When a client pre-fills or applies a diet / allergen filter from the signed-in
  profile (Kar Filters, the online diet tray, a waiter seat pre-fill), it applies it only after a profile read that
  CARRIED the diet fields; a failed read, a claims-only user (token, no `/diner/profile` body) or a read without
  `dietary_restrictions` / `allergens` is NOT "this guest has no preferences". Until then the client shows that the
  saved preferences could not load (and retries), and never marks them applied or shows an empty filter as the
  guest's own. A unit test covers the failed and claims-only reads. Applying `[]` from an unloaded profile ⇒ **P1**
  when it guards allergens or a diet, else **P2**; no failed-read test ⇒ **P2**. **Trigger** (python; TypeScript):
  `python3 - <base> HEAD <<'EOF'`
  `import re,subprocess as s,sys`
  `b,h=sys.argv[1:3]; g=lambda *a: s.run(['git',*a],capture_output=True,text=True,errors='replace').stdout`
  `code=['--','*.ts','*.tsx',':!*.test.*',':!*__tests__*',':!*.spec.*',':!e2e/*',':!*.d.ts']`
  `APPLY=re.compile(r"(?<!function )\bprofile\w*(Keys|Filters?|Prefs)\(|set\w*(Filters?|Diet\w*|Allergens?)\([^)]*\b(profile|user|me)\b|\b(profile|user|me)\??\.(dietary\w*|diet\w*|allergens?|allergies)\s*(\?\?|\|\|)\s*\[\]")`
  `GUARD=re.compile(r"\bif\s*\(.*(loaded|known|success|ready|hasDiet)",re.I)`
  `for f in g('diff','--name-only','--diff-filter=AM',f'{b}..{h}',*code).split():`
  `  add=set(); n=0`
  `  for l in g('diff','-U0',f'{b}..{h}','--',f).splitlines():`
  `    m=re.match(r'@@ -\S+ \+(\d+)',l)`
  `    if m: n=int(m[1]); continue`
  `    if l.startswith('+') and not l.startswith('+++'): add.add(n); n+=1`
  `  L=g('show',f'{h}:{f}').split('\n')`
  `  for i,t in enumerate(L,1):`
  `    if i in add and APPLY.search(t) and not re.match(r'\s*(export\s+)?(function|const \w+ = \()',t) and not any(GUARD.search(x) for x in L[max(0,i-7):i-1]):`
  `      print(f'{f}:{i}: profile diet/allergen set applied with no loaded-state guard in the 6 lines above: {t.strip()[:90]}')`
  `EOF`
  — each printed line is the finding unless a loaded-state check above it (the 6 lines it reads, or an early return
  further up) holds. It reads the line the diff adds that derives a filter from the profile (`profileFilterKeys(`,
  `setFilters(…profile…)`, `user?.dietary_restrictions ?? []`). A Swift or Kotlin client is read by hand. *Why: the v8
  draft's DietTray applied `profileFilterKeys(user)` whenever a user existed, so a failed `/diner/profile` left a
  claims-only user marked applied with 0 filters, the tray saying "Logged in", and no retry (reviewer P2,
  2026-12-18). 15da08b applies only when `profileDietState(user) === 'loaded'`. Dry-run in the 2026-12-18.4 gate
  commit message.*
- **D34 A settings page's older-core mode saves back every key the older core still stores** (2026-12-19, Avi YES
  2026-12-19; `deploy-second-before-core-deployed`, recurring; from owner 3e6cd4cb; related to D21, D24). A
  `[DEPLOY SECOND]` webapp page that detects an older core (a `serverSupports…` / `supports…` predicate, a key
  missing from the core's answer, an "older core" or "older backend" branch) and shows the new control read-only
  still SAVES the whole settings object on that core when any other field changes. That save sends back, unchanged,
  every key the older core still stores and reads: never deleted from the draft, left out of the body or pinned to a
  constant. A newer core that retired the key ignores it, so keeping it costs nothing; dropping it silently resets
  the owner's stored setting the first time they save anything else. A unit test feeds the older core's real
  settings answer, with the legacy keys set, through the page's load → save path and asserts each one comes back
  unchanged. A dropped or pinned key ⇒ **P2** (**P1** when the key decides what guests pay and the page's prod build
  can meet an older core). **Trigger** (python; TypeScript; prints only when a changed file names an older-core mode):
  `python3 - <base> HEAD <<'EOF'`
  `import re,subprocess as s,sys`
  `b,h=sys.argv[1:3]; g=lambda *a: s.run(['git',*a],capture_output=True,text=True,errors='replace').stdout`
  `O=r'\bserverSupports\w*|\bsupports[A-Z]\w*|\b[Oo]lder[ -]?([Cc]ore|[Bb]ackend|[Ss]erver|API)\b|\boldCore\b|\bcore (without|older than)\b'`
  `D=r'\bdelete +[^;]*\.[a-z_][a-z0-9_]* *;|\{ *[a-z_][\w, ]*, *\.\.\.[A-Za-z_]\w* *\} *=|\b[a-z][a-z0-9]*_[a-z0-9_]+ *: *(0|null|false|undefined|\[\]|\{\}) *[,}]'`
  `X=r'(^|/)(tests?|__tests__|e2e)/|\.(test|spec)\.|\.d\.ts$'`
  `fs=[f for f in g('diff','--name-only',f'{b}..{h}').split() if re.search(r'\.tsx?$',f) and not re.search(X,f)]`
  `if not any(re.search(O,g('show',f'{h}:{f}')) for f in fs): sys.exit()`
  `f,n='',0`
  `for l in g('diff','-U0',f'{b}..{h}','--',*fs).split('\n'):`
  `  if l.startswith('+++ '): f=l[6:]; continue`
  `  m=re.match(r'@@ -\S+ \+(\d+)',l)`
  `  if m: n=int(m[1])-1; continue`
  `  if not l.startswith('+') or l.startswith('+++'): continue`
  `  n+=1`
  `  if re.search(D,l[1:]) and not re.search(r'\bif *\(| \? |&&|\|\||^\+\s*(export\s+)?const [A-Z][A-Z0-9_]* *[:=]',l): print(f'{f}:{n}: {l[1:].strip()[:140]}')`
  `EOF`
  — each printed line (an added `delete <obj>.<key>;`, a rest-destructure that leaves keys out, or a snake_case
  settings key set to 0, null, false, undefined, [] or {} with no condition on the line) is read against the older
  core's stored keys: one the older core still stores and the save no longer returns is the finding. Uppercase
  `const` defaults and lines with their own condition are skipped. *Why: 3e6cd4cb (the per-order "Online ordering
  fee") made withDefaults delete the stored `pricing` and both withDefaults and forSave send `markup_pct: 0`, while
  its `serverSupportsFee` branch showed the fee read-only on a core older than ab68fd86; there, the first save of any
  other setting reset the restaurant's online `pricing` markup to "same as dine-in" (reviewer P2, deferred,
  2026-12-19). Dry-run in the 2026-12-19.3 gate commit message.*
- **D35 A money helper that reads a new input field with a zero default names every caller that must now supply
  it** (2026-12-19, Avi YES 2026-12-19; `owner-surface-missing-new-money-field`, recurring; from core ab68fd86 and
  9e8a2194, the per-order "Online ordering fee"; related to B8, D21). When a shared money or total helper gains an
  input it reads with a zero fallback — a dict key read as `.get('<key>') or 0`, an object field read as `?? 0` or
  `|| 0`, a new parameter defaulted to 0 or None — every caller that builds that input must now supply it. A caller
  that does not still runs and computes the OLD total (no fee, tip or tax), with no error. The builder greps every
  call site (the helper's callers, and for a private `_helper` the callers of the public function that wraps it)
  and, per caller, either supplies the field (selects the column, copies the key) or says in the message why that
  caller's input already carries it; a test feeds one such caller's real input and asserts the new total. A caller
  left on the old total ⇒ **P1** when that total is charged, sent to a POS or payment processor, or billed, else
  **P2** (an owner screen or report). **Trigger** (python; Python and TypeScript):
  `python3 - <base> HEAD <<'EOF'`
  `import re,subprocess as s,sys`
  `b,h=sys.argv[1:3]; g=lambda *a: s.run(['git',*a],capture_output=True,text=True,errors='replace').stdout`
  `M=r'(?i:[a-z_]*(?:fee|tip|tax|total|cents|minor|amount|price|discount|surcharge|gratuity|basis|charge)[a-z_]*)'`
  `R=[r"\.get\(\s*['\"]("+M+r")['\"]\s*(?:\)\s*or\s*0\b|,\s*0\b)",r"\??\.("+M+r")\s*\)?\s*(?:\?\?|\|\|)\s*0\b",r"^\s*(?:async\s+)?(?:def|function)\s+\w+\s*\(.*\b("+M+r")\??\s*(?::[^=,)]*)?=\s*(?:0|None)\b"]`
  `X=r'(^|/)(tests?|__tests__|e2e|node_modules|site-packages)/|\.(test|spec)\.|test_[^/]*\.py$|\.d\.ts$|^layers/[^/]+/python/(?!qrate_shared/)[^/]+/'`
  `F=r'^\s*(?:export\s+)?(?:async\s+)?def\s+(\w+)|\bfunction\s+(\w+)|\b(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?\(|^\s*(?:(?:public|private|protected|static|async)\s+)*(?!(?:if|for|while|switch|catch|return)\b)(\w+)\s*\([^)]*\)\s*(?::[^={]+)?\{'`
  `S=lambda p: g('show',f'{h}:{p}').split('\n')`
  `ind=lambda x: len(x)-len(x.lstrip())`
  `def fn(L,n,py=True):`
  `  bal=0`
  `  for i in range(min(n,len(L))-2,-1,-1):`
  `    bal+=L[i].count('{')-L[i].count('}')`
  `    m=re.search(F,L[i])`
  `    if m and (ind(L[i])<ind(L[n-1]) if py else bal>0): return next(x for x in m.groups() if x),i`
  `  return None,None`
  `def body(L,i):`
  `  out=[L[i]]`
  `  for x in L[i+1:]:`
  `    if x.strip() and ind(x)<=ind(L[i]) and not re.match(r'\s*[)\]}]',x): break`
  `    out.append(x)`
  `  return '\n'.join(out)`
  `def callers(func,field,home,depth,seen):`
  `  stem=re.sub(r'\.\w+$','',home.rsplit('/',1)[-1])`
  `  for c in g('grep','-nE','(^|[^A-Za-z0-9_])'+func+' *[(]|<'+func+'([^A-Za-z0-9_]|$)',h,'--','*.py','*.ts','*.tsx').split('\n'):`
  `    p=c.split(':',3)`
  `    if len(p)<4 or re.search(X,p[1]) or re.match(r'\s*(#|//|\*|/\*)',p[3]) or re.search(r'^\s*(?:export\s+)?(?:async\s+)?(?:def|function)\s+'+func+r'\b',p[3]): continue`
  `    if re.search(func+r' *[(] *[)]|<'+func+r' */?>',p[3]): continue`
  `    T=S(p[1])`
  `    if p[1]!=home and not re.search(r'\b'+re.escape(stem)+r'\b','\n'.join(T)): continue`
  `    ok=re.search(r'\b'+field+r'\b','\n'.join(T))`
  `    print(f'  {"  "*depth}caller {p[1]}:{p[2]} {"ok" if ok else "MISSING "+field}')`
  `    up,j=fn(T,int(p[2]),p[1].endswith('.py'))`
  `    if func.startswith('_') and p[1]==home and up and up not in seen and depth<1 and not re.search(r'\b'+field+r'\b',body(T,j)): seen.add(up); callers(up,field,home,depth+1,seen)`
  `f,n,done='',0,set()`
  `for l in g('diff','-U0',f'{b}..{h}','--','.').split('\n'):`
  `  if l.startswith('+++ '): f=l[6:]; continue`
  `  m=re.match(r'@@ -\S+ \+(\d+)',l)`
  `  if m: n=int(m[1])-1; continue`
  `  if not l.startswith('+') or l.startswith('+++'): continue`
  `  n+=1`
  `  if re.search(X,f) or not re.search(r'\.(py|tsx?)$',f): continue`
  `  for r in R:`
  `    for m in re.finditer(r,l[1:]):`
  `      L=S(f); fld=m[1]; func,i=fn(L,n,f.endswith('.py'))`
  `      if (fld,func) in done: continue`
  `      done.add((fld,func))`
  `      if not func: print(f'READ {fld} at module level ({f}:{n})'); continue`
  `      if re.search(r'[\x27"]'+fld+r'[\x27"]\s*:|\bAS\s+'+fld+r'\b|\b'+fld+r'\s*=[^=]',body(L,i)): print(f'READ {fld} in {func} ({f}:{n}) built inside'); continue`
  `      print(f'READ {fld} in {func} ({f}:{n})')`
  `      callers(func,fld,f,0,{func})`
  `EOF`
  — it prints, per new zero-default read, the helper and each caller; `MISSING <field>` (the caller's file never
  names the field) is the finding form, and each is read: a caller whose input arrives already carrying the field
  (a stored quote, an API body) passes, and the reviewer says so per caller. `ok` only means the file names the
  field, so that caller's data path is still read. Reads the helper builds itself (`built inside`) and
  zero-argument calls are skipped. A read the trigger cannot see (a multi-line parameter list, a SQL
  `COALESCE(col, 0)`, a bare `x or 0`) is read by hand. *Why: ab68fd86 made `clover_subtotal_cents(q)` add
  `q.get('fee_cents') or 0`, and the advance-release total check in `deferred.py` (`release_one`) calls it with no
  test that sets the fee (reviewer P2); 9e8a2194 made `_subtotal_minor` add `order.get('online_fee') or 0` and
  projected the column for the owner Orders list, but Insights builds `channel_inputs` for the same
  `annotate_orders` without it, so Insights showed the pre-fee "sent to Clover" amount (reviewer P2, 2026-12-19).
  Dry-run in the 2026-12-19.3 gate commit message.*

### Release trains

- **R1 Trains carry test de-flakes** (2026-11-16, Avi; trap `full-suite-red`). A train cut from a prod
  branch carries main's test-only de-flake commits for any test that is red in the full run (A6t
  timing-budget reds included: if main has their fix, the train carries it; if main has none yet, A6t
  applies — P3, listed and filed).
- **R2 Edited specs run against the release build** (2026-11-16, Avi; trap `new-e2e-spec-never-run`).
  Every spec edited relative to the PROD base is run against the release build: the release pipeline has
  no E2E stage, and main's E2E-Dev does not count when the release source differs from main.
- **R3 A NEW remote release branch is keyed against the default branch** (2026-11-16, Avi; trap
  `new-release-branch-review-key` — new slug, first recorded here). The push gate keys a branch that does
  not yet exist on origin against `origin/main` (`origin/master` where that is the default, e.g.
  qrate-recommender). The reviewer computes that key read-only — never by changing git config:
  `python3 -c "import sys; sys.path.insert(0,'<repo>/.claude/review'); import qrate_review as q; print(q.review_key('<repo>','HEAD','<release-branch>'))"`.
  The builder cuts the branch with `--no-track` so its local upstream cannot shift the key, and says so
  in the brief.

## E. Canaries (qrate-canary)

- **E1** Asserts the app's REAL shape (read the component/route), pinned to its OWN artifact id.
- **E2** No vacuous assertions; cleanup asserted; no retries on stateful journeys.
- **E3** Schedule rows have `extraEnv`; never armed before an on-demand green; never touches real POS.
- **E4 Shared-fixture restore is read back** (2026-11-16, Avi; traps `e2e-shared-fixture-cross-spec-race`,
  `shared-fixture-precedence-leak`, `e2e-mutates-low-numbered-table`). A canary or test (incl. E2E, C4)
  that changes shared fixture state restores it in `finally` / `afterAll` AND reads it back to prove the
  restore took — a restore call alone is not evidence.
- **E5 Fixtures must vary the tested dimension** (2026-11-16, Avi; trap `fixture-removes-tested-dimension`).
  A canary fixture that removes the dimension under test (all-day menus for time logic, single-currency for
  money, one guest for table logic) cannot be the only proof of that dimension; add a step that varies it.
- **E6 A new or edited canary spec or step has a green on-demand run before push** (2026-11-17, Avi;
  PROMOTE from the cart-suggestions canary review; `canary-authoring.md` Rules 1 + 7). The brief cites a
  saved run of THAT canary whose code includes the change: an ECS `run-task` of the deployed or a
  locally built image (schedule's own `Input` replayed; task id + `exitCode 0` + log stream), or a local
  run at the reviewed HEAD (transcript path + its `N passed` line). `--list`, `tsc`, a scheduled run, or a
  run of an image that predates the change is not evidence. Missing evidence for a qrate-canary change
  = **P1 BLOCK**. Applies to every canary-spec change, scheduled or not (E3 still governs arming).
  **A run that stopped BEFORE the changed lines is not evidence for them** (2026-12-19, Avi YES 2026-12-19;
  `canary-edit-no-on-demand-run`, recurring; from canary 6307d6c5, reviewer-blocked and never pushed, its BLOCK
  logged in `findings.jsonl` on 2026-12-19; related to D10, D32). An on-demand run blocked before it executed the
  diff's changed steps or helper lines — by IAM (an AccessDenied on a sweeper or other setup call), by fixture
  setup, or at a `-00` preflight or precondition — proves nothing about those lines. Neither does an argument that
  the changed lines are byte-identical to a sibling canary's that ran green: the sibling's fixture, data and earlier
  steps differ (read by hand). For each edited canary whose runs all stopped that way, the brief and the commit
  message name ONE of: (a) Avi's explicit waiver for that canary, quoted with its date; or (b) the authorised route
  that reached the lines, with its E6 evidence — an image built from the unpushed commit and run on the Fargate
  runner (ECS task id, `exitCode 0`, log stream), or the blocker fixed with Avi's OK (an IAM grant, a fixture change)
  and the canary then run green locally; or (c) only when every condition of the disclosed-gap exception below
  holds, its `blocked-run gap:` line. The message records it on a line that starts
  `blocked-run route: <how, and the evidence>` or `blocked-run waiver: Avi <date> "<quote>"`. Missing ⇒ **P1 BLOCK**
  (it is missing E6 evidence). **Trigger** (bash; only when
  `git diff --name-only <base>..HEAD -- 'src/*.spec.ts' src/helpers/` prints something; wrapped lines are joined):
  `git log --format=%B <base>..HEAD | tr '\n' ' ' | grep -oiE "\bnot run green\b|\bno green on-demand run\b|\b(stop|stops|stopped|die|dies|died|blocked|failed|red|aborted|halted) (at|before|by|on) (its |the )?(first step|pre-?flight|step 0|-00\b|[a-z0-9]+-00\b|[0-9]+ changed lines?|changed lines?)|\b(never reached|did not reach) (the |its |any )?([0-9]+ )?(changed|edited|new) (lines?|steps?|code)\b"`
  then `git log --format=%B <base>..HEAD | grep -ciE '^ *blocked-run (route|waiver|gap): '`
  — part 1 printing anything while part 2 counts 0 is the finding; the reviewer pipes the brief's text through both
  parts too. Each part-1 hit is read: a mutation run's red, or an earlier failure the message says was then re-run
  green past the changed lines, is not a blocked run. The causes (IAM, fixture, preflight, a rate limit) are read by
  hand: part 1 matches the stop, not its cause. *Why: 6307d6c5 changed the fee lines of online-signup-order and
  online-whatsapp-alert, but osu-00's sweep needs `lambda:InvokeFunction` on the inbox user-sweeper, which only the
  Fargate task role / breakglass holds, and owa-00 stopped on a fixture setting (dev Indian Aroma's published alerts
  were "some" orders); its message argued the lines were byte-identical to online-signed-in-order's (reviewer P1,
  twice). 00402f39 then took online-whatsapp-alert green on demand past those lines. Dry-run in the 2026-12-19.3
  gate commit message.*
  **Exception: a disclosed gap on an unscheduled, unswept canary is P2, not P1** (2026-12-19, Avi YES 2026-12-19;
  `canary-edit-no-on-demand-run`, recurring; reviewer PROMOTE from canary 59485e19; `canary-authoring.md` Rule 4).
  The paragraph above still governs every other case. An on-demand run that is green up to ONE disclosed gap is
  **P2**, with the end-to-end green owed, only when ALL of these hold: (1) the canary has no row of any kind in
  `infrastructure/canary-schedule-map.json` at HEAD (no `canaryKey` entry, enabled or not), so it is unscheduled;
  (2) it is a key of `SWEEP_EXCLUDE` in `src/__tests__/sweep-roster-guard.spec.ts` at HEAD, so no sweep runs it;
  (3) the cited E6 run of the reviewed HEAD passed every step before the gap step, and the gap step is neither a
  `-00` preflight nor the canary's first step (a run that stopped there ran none of the journey: the paragraph above
  applies; a canary with no `-00` step is read by hand); (4) the gap step failed on an error the canary throws itself,
  whose message starts `ENDPOINT GAP` or `FIXTURE GAP` and names the core contract or fixture that does not exist
  yet, thrown BEFORE that step's gated assertion and only on that absence (a 404/405 for a route core has not
  shipped; a 401/403/5xx or a wrong body labelled a gap is a product failure hidden as one, read by hand), and no
  later step ran; (5) every changed line the run did not execute is that step's gated assertion, which reads what the
  gap names, or a later step that depends on it. A changed line before the gap, or one that does not depend on what
  the gap names, that did not run is the P1 above (6307d6c5's owa-00 fixture stop sat before unrelated fee lines);
  (6) the commit message records the owed green on a line that starts
  `blocked-run gap: <canaryKey> <step id> <ENDPOINT GAP|FIXTURE GAP>: <what closes it>; owed: end-to-end green`
  (plus the gated steps' mutation reds, E21), due before any schedule-map row (E3, `canary-authoring.md` Rule 1).
  With (1)-(5) holding and the owed green written only in prose, it is still P2, plus **P3** for the missing line.
  Any other non-green or missing run, a scheduled or swept canary, a stop at a `-00` or first step, a second gap, or
  a stop labelled anything but those two gaps (a contract, data or infra gap) stays **P1** under the paragraph
  above. **Trigger** (bash; only when the paragraph above's diff condition holds; wrapped lines are joined):
  part 1 `git log --format=%B <base>..HEAD | tr '\n' ' ' | grep -oiE "\b(fail(s|ed|ing|ures?)?|reds?|stop(s|ped)?|die[sd]|threw|throws|blocked by|stuck at)[^[:alpha:].;][^.;]{0,59}\b(endpoint|fixture)[ -]gaps?\b"`;
  part 2 `git log --format=%B <base>..HEAD | grep -E '^ *blocked-run gap: '`; then, for each canaryKey `<k>` a
  part-2 line names (or, when part 1 prints and part 2 does not, the key the reader finds):
  `jq --arg k '<k>' '[.[] | select(.canaryKey == $k)] | length' infrastructure/canary-schedule-map.json`
  (must print 0) and `awk '/^const SWEEP_EXCLUDE/,/^};/' src/__tests__/sweep-roster-guard.spec.ts | grep -c "^ *'<k>':"`
  (must print 1), and `git log --format=%B <base>..HEAD | grep -E '^ *blocked-run gap: [^ ]+ [^ ]*-00\b'`
  (must print nothing). A part-2 line whose key fails either count, or that names a `-00` step, is the P1 above.
  Part 1 printing while part 2 prints nothing is read: a mutation red at a gap, a preflight described as failing
  with a gap, or a gap the commit removes is not a stop of the cited run; a cited run stopped at a gap with the owed
  green only in prose is the P2 + P3; any other stop is the P1 above. Conditions (3)-(5) are read by hand against
  the cited run. *Why: 59485e19 added online-whatsapp-alert with no schedule row and a `SWEEP_EXCLUDE` entry; its
  control run passed owa-00..04, owa-05 failed "ENDPOINT GAP: the Send test 202 carried no delivery_ids" (core had
  no owner read of `online_alert_deliveries` yet) and owa-06 never ran. The reviewer graded that P2 with the
  end-to-end green owed (`findings.jsonl`, 2026-12-19 03:01Z and 03:07Z), while every blocked run in the same log
  was P1; 00402f39 then took it green past the gap once core 5fc483e3 shipped the read. Dry-run in the 2026-12-19.4
  gate commit message.*
- **E7 Scheduling a canary rewrites what still says it is unscheduled, in the same commit: its spec header and
  canary doc too, wrapped lines joined** (2026-11-29, Avi; `stale-doc-after-contract-change`, recurring; widened
  2026-12-19, Avi YES 2026-12-18, from canary d2144bd / cfd4864). The canary case of A13. **Trigger:** a diff that adds
  a `"scheduleName"` to `infrastructure/canary-schedule-map.json` for a canary key that had none (a DISABLED
  `onDemandOnly` row counts: "no schedule row" is false from then on). For each such key the trigger reads the key's
  project block in `playwright.config.ts`, its `KNOWN_EXCEPTIONS` entry in
  `src/__tests__/schedule-coverage-guard.spec.ts`, its spec file (the project's `testMatch`, header included) and
  `docs/canaries/<key>.md`; it strips each line's comment marker and joins the lines, so a phrase that wraps onto the
  next comment line is still one phrase, and prints every "unscheduled", "no schedule row", "no schedule-map row",
  "not scheduled", "on-demand only" or "no cron" with its file and line ("never scheduled" is left out: next to a
  DISABLED row it means "never enabled", which stays true) (python, from the repo root):
  `python3 - <base> HEAD <<'EOF'`
  `import re,json,subprocess as s,sys`
  `b,h=sys.argv[1:]; g=lambda *a: s.run(['git',*a],capture_output=True).stdout.decode('utf-8','replace')`
  `R=lambda r: {(x['canaryKey'],x.get('project',x['canaryKey'])) for x in json.loads(g('show',f'{r}:infrastructure/canary-schedule-map.json') or '[]') if x.get('scheduleName')}`
  `P=re.compile(r'\bunschedul|no schedule(-map)? row|not scheduled|on-demand only|no cron',re.I)`
  `def hits(f,keys=()):`
  `  t,o='',[]`
  `  for i,l in enumerate(g('show',f'{h}:{f}').split('\n'),1): c=re.sub(r'^\s*(/\*+|\*+/?|//+|#+|>)?\s*','',l); o+=[i]*(len(c)+1); t+=c+' '`
  `  B=[0]+[m.start() for m in re.finditer(r"\},|'[a-z0-9_.-]+':\s",t)]+[len(t)]`
  `  for m in P.finditer(t):`
  `    a=max(x for x in B if x<=m.start()); z=min(x for x in B if x>m.start())`
  `    if not keys or any(f"'{k}'" in t[a:z] for k in keys): print(f'{f}:{o[m.start()]}: ...{t[max(0,m.start()-60):m.end()+30]}...')`
  `for k,p in sorted(R(h)-R(b)):`
  `  m=re.search(r"name: '%s',\s*testMatch: '([^']+)'"%re.escape(p),g('show',f'{h}:playwright.config.ts'))`
  `  for f in ('playwright.config.ts','src/__tests__/schedule-coverage-guard.spec.ts'): hits(f,(k,p))`
  `  for f in ('src/'+(m[1] if m else k+'-pipeline.spec.ts'),f'docs/canaries/{k}.md'): hits(f)`
  `EOF`
  — each printed line is removed or rewritten in the same commit to say what the row is (e.g. "a DISABLED
  onDemandOnly dev row, never enabled"); a leftover is **P3**. Any other doc that names the key, such as a README or a
  `docs/` page other than `docs/canaries/<key>.md`, is read by hand. *Why: the first tablet-take-order schedule
  commit left its KNOWN_EXCEPTIONS entry and the `playwright.config.ts` project comment saying "unscheduled";
  5a47491 rewrote both. d2144bd gave seven on-demand canaries a DISABLED onDemandOnly dev row and left "on demand only
  (no schedule row)" in six spec headers; cfd4864 rewrote five and missed `kar-alcohol-diet-exempt-pipeline.spec.ts:38`,
  where "(no schedule" ends line 38 and "row)" opens line 39. The old trigger read only `playwright.config.ts` and
  the guard, one line at a time, so it printed none of the six; e384b70 fixed the last one. Dry-run in the
  2026-12-19.2 gate commit message.*
- **E8 A canary edited ahead of the app keeps its non-dev rows code-OFF, with a note naming the unblocking
  release** (2026-12-03, Avi; `canary-env-skew-v-next-assertions`, recurring). A canary edited to assert a
  patron or waiter behaviour that is not yet on staging/prod keeps every non-dev schedule row OFF IN CODE,
  and a comment where the row is held back (`canary-scheduler-stack.ts` or the key's `KNOWN_EXCEPTIONS`
  entry) names the release that unblocks it. A live `DISABLED` from the fleet switch is NOT off: a Canary
  Hub Resume re-arms every code-ON row. **Trigger:** a diff that changes a canary spec or helper
  (`git diff --name-only <base>..HEAD -- 'src/*.spec.ts' 'src/helpers/' ':!src/__tests__/'`) whose message
  names an app commit (`git log --format=%B <base>..HEAD | grep -oE '(patron|waiter) [0-9a-f]{7,40}'`).
  For each named sha, read the rev on prod: `get-pipeline-state` of `qrate-cicd-qrate-<app>-release`
  (`--profile qrate`) → the `Deploy-Prod` execution id → `get-pipeline-execution … --query
  'pipelineExecution.artifactRevisions[0].revisionId'`, then
  `git -C <app checkout> merge-base --is-ancestor <sha> <prod rev>` (exit 1 = not on prod). For each
  changed spec, take its project key from `playwright.config.ts` (`testMatch`) and run
  `git grep -nE "^[[:space:]]*'<key>',?[[:space:]]*$|'<key>':" HEAD -- infrastructure/lib/canary-scheduler-stack.ts src/__tests__/schedule-coverage-guard.spec.ts`;
  a hit inside `PROD_PROVEN` (= `PROD_ENABLED`), or `'staging'` in `ENABLED_ENVS` while the key has a
  staging row, means the row is code-ON. Code-ON non-dev row for behaviour not on that env ⇒ **P1** (a
  fleet Resume re-arms it and it runs red against that env; for a gate-critical key such as `kar-split`
  the per-canary prod alarm pages). Code-OFF but no comment naming the
  unblocking release ⇒ **P2** (nobody knows when to re-arm it, so it stays off after the release ships).
  *Why: 1c6653a ported kar-split to patron d3d7128d's v9 split (dev only); the prod row was paused live
  but `kar-split` stayed in `PROD_PROVEN` (code-ON) with no note there, and its `KNOWN_EXCEPTIONS` entry
  said the prod row "stays".*
- **E9 Code that only a staging or prod row can reach is run there before the push, or that row is held**
  (2026-12-06, Avi; `unrun-off-dev-branch-code-on-prod-row`, recurring; from kar-session-lifecycle
  466504f..7a42e00). A canary diff that adds or changes a branch only a non-dev row executes (an
  `ENVIRONMENT !== 'dev'` test, a flag derived from one such as `KSL_STRICT_CLOSE = ENVIRONMENT === 'dev'`, a
  prod-only fixture path, a per-row switch set in a staging or prod row's `extraEnv` (below)) needs one of:
  (a) one on-demand run IN that env of code containing the change (E6 evidence, with
  `CANARY_ENVIRONMENT=staging|prod`); or (b) that env's row held code-OFF (E8) or disabled —
  and the commit message says which (`off-dev run: <task id>` or `<env> row held: <how>`). Forcing the dev
  flag on dev is not evidence: the off-dev app differs. A live `DISABLED` alone is re-armed by a fleet
  Resume (E8), so it counts only with the note. Missing ⇒ **P2**. **Trigger:**
  `git diff <base>..HEAD -- 'src/*.spec.ts' src/helpers/ | grep -nE '^\+[^+].*((CANARY_)?ENVIRONMENT|[eE]nv(ironment)?) *[!=]==? *.(dev|staging|prod)[^a-z]'`;
  follow any flag a hit defines to its uses; for each changed spec, run E8's `PROD_PROVEN` / `ENABLED_ENVS`
  grep for its key, and `git log --format=%B <base>..HEAD | grep -niE 'off-dev run|row held|code-OFF'`.
  *Why: 466504f..7a42e00 made the strict J1 close-out dev-only and gave staging/prod a new tolerant branch
  (two extra phones, no socket cut, one-reload allowance) that never ran there, while `kar-session-lifecycle`
  stayed code-ON in `PROD_PROVEN`; three review rounds found it only by reading.*
  **Per-row switches are environment checks too** (2026-12-19, Avi; same slug, recurring; reviewer PROMOTE
  from canary 69a62067). A name/value set in a staging or prod row's `extraEnv` in
  `infrastructure/canary-schedule-map.json` that differs from what the dev run gets (the dev row's value for
  the same canary, else the entrypoint `${NAME:-…}` default, else `optional('NAME', …)` in `src/config.ts`;
  the trigger prints the dev row's value, the two defaults are read by hand) selects a branch only that row
  reaches, exactly like an `ENVIRONMENT !== 'dev'` test. A diff that adds or changes such an entry, or adds or
  changes code that reads one (`CONFIG.NAME`, `process.env.NAME`, a bare NAME, the `if` it decides and both of
  its arms), the trigger matching the name and the arms read by hand, needs (a) or (b) above for each env whose
  row carries it, with the same message note. The (a) run replays that row's schedule `Input` (canary-authoring Rule 1): a bare `run-task`
  gets no `extraEnv` and so runs the dev arm. Setting the switch on dev, or running dev with it forced, is not
  evidence. Missing ⇒ **P2**, as above. **Trigger** (bash with jq; substitute `<base>`):
  `f() { git show "$1":infrastructure/canary-schedule-map.json | jq -r '(map(select(.env == "dev") | {key: .canaryKey, value: ((.extraEnv // []) | map({key: .name, value: .value}) | from_entries)}) | from_entries) as $d | .[] | select(.env != "dev") | . as $r | (.extraEnv // [])[] | select(.value | test("^([A-Za-z_,]+|[01])$")) | select(.value != ($d[$r.canaryKey][.name] // "")) | "\(.name)=\(.value) \($r.scheduleName) dev=\($d[$r.canaryKey][.name] // "unset")"' | sort; }`
  then `diff <(f <base>) <(f HEAD) | grep '^>'` (the switch entries the diff adds or changes on a non-dev
  row, each with the dev row's value), then
  `s=$(f HEAD | sed 's/=.*//' | sort -u | paste -sd'|' -); git diff <base>..HEAD -- src/ playwright.config.ts | grep -nE "^[+-][^+-].*\b($s)\b"`
  (code that reads a non-dev switch), and the message grep above. A `dev=unset` line is a branch only when the
  entrypoint or `src/config.ts` default differs from its value; one equal to it (`CANARY_LAYOUT=kar` against
  `${CANARY_LAYOUT:-kar}`) adds no branch: pass it, and pass a part-2 hit on such a name. The value filter
  keeps bare words, word lists and `0` / `1` (switches and modes); ids, emails, URLs, numbers and names with
  spaces are fixture data and are left out. *Why: 69a62067 added `WAITER_VOID_REASON_SHIPPED` (entrypoint
  `${WAITER_VOID_REASON_SHIPPED:-true}`, `false` on the cross-journey-ledger staging and prod rows): off, cjl-09
  skips the void-gate checks and closes the sheet with Keep, an arm that had never run against the real
  staging or prod waiter, and nothing in the message said so. E9's first trigger reads only `ENVIRONMENT ==`
  tests in spec and helper diffs and printed nothing there; dry-run in the 2026-12-19.1 gate commit.*

- **E10 A rewritten canary proven green on demand rewrites its own "red / unproven" notes in the same
  commit** (2026-12-08, Avi; `stale-doc-after-contract-change`, recurring; E7's sibling for rewrites; from
  canary c7c4d34 → ba9fa22). When a canary diff rewrites or ports a spec and the brief or message cites an
  on-demand green run of it (E6), its `KNOWN_EXCEPTIONS` entry in `src/__tests__/schedule-coverage-guard.spec.ts`
  and the spec's header comment are rewritten in the same commit to say what is now proven, when, and
  against which app rev. A leftover "red on dev by design" / "written before it deployed" / "not yet proven"
  line ⇒ **P2**: it tells the next reader to ignore that canary's real reds. **Trigger:** for each
  `f` in `git diff --name-only <base>..HEAD -- 'src/*.spec.ts' ':!src/__tests__/'`, with
  `k=$(basename "$f" | sed -E 's/(-pipeline)?\.spec\.ts$//')` (or the project key from `playwright.config.ts`
  when they differ), run
  `git grep -nE "^[[:space:]]*'$k':" HEAD -- src/__tests__/schedule-coverage-guard.spec.ts | grep -iE 'red on dev|by design|before (it|they) (deployed|shipped)|until then|not yet (proven|green|run)|never (passed|green|run)|unproven'`
  and `git show HEAD:"$f" | sed -n '1,60p' | grep -niE` with the same pattern. Read each hit: a line that
  records history ("was red from 11-30 until this port") is fine; one that states the spec is red or unproven
  NOW is the finding. *Why: c7c4d34 rewrote kar-covered-dialog (kcd-11 leave detaches only that phone) and
  ran it green on dev, but left both its `KNOWN_EXCEPTIONS` entry (guard :101) and its header (spec :37)
  saying "written BEFORE they deployed: red on dev by design until then"; ba9fa22 fixed the entry a review
  later, and the header still said it on origin at 12b54d2.*
- **E11 A step-manifest change regenerates `build/pipeline-steps.json` and names the admin hand-sync
  commit** (2026-12-08, Avi; `stale-step-manifest`, recurring; rubric S11). A canary diff that adds,
  removes, renumbers or relabels a step in a `*_STEPS` manifest in `src/config.ts` (a) regenerates
  `build/pipeline-steps.json` in the same commit (`npm run generate:pipeline-steps`; at HEAD that command
  leaves `git diff --exit-code -- build/pipeline-steps.json` clean), and (b) names the qrate-admin-webapp
  commit that copies that file byte-for-byte to `apps/admin/src/lib/canary/pipeline-steps.json`
  (`admin <sha>` in the message, or in the brief when a rebase will re-sha it; that admin commit names the
  canary commit). The sync Action is retired, so nothing else moves the System Health step lists.
  **The one alternative to (b)** (2026-12-12, Avi; `stale-step-manifest`, recurring): when the canary has
  NO System Health tab yet (its pipeline id is not an `id:` in admin `origin/main`
  `apps/admin/src/app/system-health/_shared/canary-shared.tsx` `CANARIES`), the commit message may instead
  say `admin-sync deferred until tab: <reason or ticket>`. That defers the copy on the record; it is not
  allowed for a canary that HAS a tab (its list would render stale). Either (a) or (b)-or-deferral missing ⇒
  **P2**. **Trigger:**
  `git diff <base>..HEAD -- src/config.ts | grep -nE "^[+-][[:space:]]*\{ *id: *'[a-z0-9_-]+-[0-9]"` — any
  hit; then `git diff --name-only <base>..HEAD -- build/pipeline-steps.json` (empty = not regenerated) and
  `git log --format=%B <base>..HEAD | grep -nE 'admin [0-9a-f]{7,40}|admin-sync deferred until tab: [^ ]'`
  (empty = neither a hand-sync nor a deferral named). A deferral needs
  `git -C <admin> show origin/main:apps/admin/src/app/system-health/_shared/canary-shared.tsx | grep -cE "id: *'<pipeline>'"`
  to print 0; anything else ⇒ the deferral is not allowed (P2). When
  an admin sha is named,
  `diff <(git show HEAD:build/pipeline-steps.json) <(git -C <admin> show <sha>:apps/admin/src/lib/canary/pipeline-steps.json)`
  is empty. *Why: c7c4d34 renumbered kc4-05..10 and rewrote kc5-08 in `config.ts` with no regenerate and no
  admin commit; ba9fa22 regenerated a review later, and admin 7954f1a hand-synced six drifted step lists
  (kts-, ksy-, kc5-, kc4-, ksp-, kcd-) at canary 06f458a.*
- **E12 A crawler deny rule counts only if its unit test uses the app's REAL testids and labels, read from
  source** (2026-12-10, Avi; `crawler-deny-invented-ids`; from canary 31fc559 (reviewed as aee17e2) and
  2efca4e, fixed in 2efca4e / 35f9e4f). A fuzz/crawler deny-list rule the diff adds or relies on (placing,
  paying, sending, leaving, closing) has a unit test whose ids and labels are copied from the app's source
  at its origin default branch — the control's `data-testid`, its rendered label, AND every testid nested
  inside it (a click on a child span is a click on the CTA). An id or label in the test that the app does
  not render (`kar-x`, "Place order") proves nothing ⇒ **P1**: a leak lets the crawler place real dev
  orders. **Trigger:** `git diff <base>..HEAD -- fuzz/ src/__tests__/ | grep -nE "^\+.*(DENY|deny|denied\()"` —
  any hit; then, in `bash`,
  `git show HEAD:src/__tests__/fuzz-ui.spec.ts | grep -E "denied\(.*\.toBe\(true\)" | grep -oE "denied\('[^']+'" | sed "s/denied('//;s/'//" | sort -u | while read id; do git -C <patron> grep -qF -- "$id" origin/main -- src || echo "NOT IN APP: $id"; done`
  (a templated id like `kar-filter-allergen-${a}` is checked by its prefix), and for each denied control
  read its JSX for nested testids (`git -C <patron> grep -n 'data-testid' origin/main -- <component>`) and
  confirm each child is asserted denied. *Why: 31fc559's only placing assertion was
  `denied('kar-x', 'Place order')` (`fuzz-ui.spec.ts:143`) — neither exists in the patron — and the first live
  crawls placed six dev orders through `kar-comp-order-now` and `order-now-btn`; 2efca4e's test then used
  `order-now-btn` but not its child `cart-cta-amount` (`KarCartFooter.tsx:114`), and run 4 placed an order by
  clicking that "$16.00" span.*
- **E13 A cleanup or "nothing left behind" check reads state BEFORE the teardown that hides it, and an
  unreadable read fails** (2026-12-10, Avi; `cleanup-read-after-teardown`, recurring with rubric S5; from
  canary 1cc0627, reviewed in 31fc559 / aee17e2, fixed in 2efca4e). In any canary, fuzz or E2E cleanup the diff
  adds or edits, an assertion that nothing was left (no orders placed, no rows created, no session open)
  reads that state BEFORE any close, archive, delete or session end that removes it from the read path
  (closing a table archives its orders out of `table-activity`). The read's failure (non-200, throw, parse
  error) is a cleanup FAILURE, never an empty result: `.catch(() => null)` then `?? []` reports "clean" when
  nothing was read. Either ⇒ **P2**. **Trigger:**
  `git diff <base>..HEAD -- . ':!src/__tests__/*' | grep -nE "^\+.*(close[A-Z][A-Za-z]*Session\(|closeTable\(|endSession\(|archive[A-Za-z]*\()"`,
  then read the lines after each hit for a state read that comes AFTER it, and that read's error handling.
  *Why: 1cc0627's crawl cleanup called `closeTableSession` (`run.ts:150`) and then read `table-activity`
  (`:152-154`) with `.catch(() => null)` and `?? []`; the close had archived the six orders the crawl placed,
  so it printed "nothing placed" — a check that could never fail.*
- **E14 A dedup'd findings registry reopens a finding marked fixed when it recurs** (2026-12-10, Avi;
  `dedup-registry-masks-finding-class`; from canary 18d2cf3, fixed for the crawler in 50a16cb). A findings
  registry that skips a signature it already knows (fuzz `findings.jsonl` readers, any "known issues" list)
  must treat a signature whose LATEST record is closed — `fixedIn` a product commit, or triaged `harness` —
  as NOT known: a re-hit is appended as new, untriaged, with `reopens`, and logged. Skipping it as known
  hides a regression of a fixed bug ⇒ **P2**. **Trigger:** in `bash`,
  `for f in $(git grep -lE '(known|seen)\.(add|has)\([^)]*signature' HEAD -- 'fuzz/*.ts' 'src/*.ts' ':!src/__tests__/*' | sed 's|^HEAD:||'); do echo "$f fixedIn=$(git grep -c fixedIn HEAD -- "$f" | sed 's/.*://')"; done`
  — a registry reader with no `fixedIn` (empty count) is the finding; read the others for the reopen.
  *Why: 18d2cf3's readers (`fuzz/ui/findings.ts`, `fuzz/walker/findings.ts`) put every non-harness record,
  fixed ones included, into `known`, so SO-19 (fixed in patron 25f3576a) could recur unseen; 50a16cb fixed
  the crawler, and `fuzz/walker/findings.ts` still has no `fixedIn` (`:95-96`).*
- **E15 Evidence a canary doc or commit message cites is durable: a task id or a sha with its result, never a
  scratch file** (2026-12-12, Avi; `ephemeral-evidence-pointer`, recurring; from canary f8f620d and b1d04ed,
  fixed in 1aa24a8). A run, control or mutation result that a `docs/canaries/*.md` line or a commit message
  cites as evidence names something that still exists next month: an ECS task id (32 hex) with the image sha
  and its `N passed` / exit code, or a commit sha with its `N passed` line. A scratchpad, `/tmp` or
  `/private/tmp` path, or a bare `run-*.log` name, points at a file that a reboot or the hourly disk-guard
  deletes, so nobody can check it later ⇒ **P3**. (A brief may still cite a transcript path for E6; the
  committed record may not.) **Trigger:**
  `git diff <base>..HEAD -- docs/canaries/ | grep -nE '^\+.*(scratchpad|/private/tmp|/tmp/|[A-Za-z0-9_-]+\.log\b)'`
  and `git log --format=%B <base>..HEAD | grep -nE '(scratchpad|/private/tmp|/tmp/|[A-Za-z0-9_-]+\.log\b)'`;
  read each hit: one cited as evidence for a result is the finding (a line that only says where a harness
  script lived is not evidence). *Why: f8f620d cited `run-tle-7.log` (`tablet-line-edit-not-in-pos.md:68`)
  and b1d04ed cited `run-car-1.log`, `run-cbg-3.log`, `run-cirl-2.log` (`check-adjustments-roundtrip.md:29`,
  `check-by-guest-parity.md:31`, `check-includes-ready-lines.md:31`), all bare scratchpad files; 1aa24a8
  replaced them with Fargate task ids on image b1d04ed.*
- **E16 A split or share canary uses a pool that does NOT divide evenly by the number of shares, and asserts
  the parts sum to the pool** (2026-12-12, Avi; `fixture-removes-tested-dimension`, recurring — E5 applied to
  money; from canary b1d04ed, fixed in 1aa24a8). A canary that asserts money divided across guests or shares
  (a table pool, split equally, per-guest share, split by item or seat) picks a pool whose minor units leave a
  remainder over the number of shares (1100 over 3, not 1500 over 2), asserts that precondition in code
  (`expect(poolMinor % n, 'FIXTURE GAP: …').not.toBe(0)`), and asserts that the shares plus the remainder
  equal the pool, wherever the remainder goes. With an even pool every rounding rule gives the same answer,
  so a floor/ceil/lost-cent bug cannot turn it red ⇒ **P2**. **Trigger:**
  `for f in $(git diff --name-only <base>..HEAD -- 'src/*.spec.ts' ':!src/__tests__/'); do git show HEAD:"$f" | grep -qiE 'split equally|table[ _-]?share|share_minor|pool_minor|per guest|split_?(by|line)|split[ _-](line|check|even|the bill)|equal checks|[0-9N] ways' && echo "$f"; done`
  — for each file printed, `git show HEAD:"$f" | grep -nE '%[[:space:]]*[0-9A-Za-z_.]+.*(\.not\.toBe\(0\)|!==?[[:space:]]*0)'`
  (no output = no asserted uneven pool: the finding) and
  `git show HEAD:"$f" | grep -nE '(odd|remainder|leftover|the rest)'` (read for the parts-sum-to-pool
  assertion; none = the finding). *Why: b1d04ed's check-by-guest-parity split Sage Chicken Pilaf ($15 =
  1500) over 2 guests, remainder 0, so its `table - 2 * share` term was always 0 and the tablet / owner /
  phone rounding was never compared; 1aa24a8 moved to Sage Lentil Dal ($11) over 3 (1100 = 3 × 366 + 2),
  added the `% 3 … not.toBe(0)` precondition (spec :96) and the odd-cents sum (:193-194), and the new cbg-05
  went red on a real waiter rounding bug.*
- **E17 A step renumber or move updates every mention of the old step id in the same diff** (2026-12-12,
  Avi; `comment-contradicts-code`, recurring; E11's sibling for prose; from canary 1aa24a8, fixed in
  204c022). When a canary diff renumbers steps (a step inserted or removed shifts the ones after it) or moves
  an assertion to another step, every assertion message, comment, test title, `journey`, doc line
  (`docs/canaries/<key>.md`), `KNOWN_EXCEPTIONS` entry and `coverage/journeys.yaml` note that names an old
  step id or number, or a group range that the shift changed (`01-04` → `01-05`), is updated in the same
  diff. A leftover sends the person triaging a red to the wrong step ⇒ **P3**. **Trigger:** the renumbered
  steps, from the manifest diff:
  `git diff <base>..HEAD -- src/config.ts | grep -oE "^[-+][[:space:]]*\{ *id: *'[a-z0-9_]+-[0-9]{2}-[a-z0-9-]+'" | sed -E "s/^([-+]).*'([a-z0-9_]+)-([0-9]{2})-([a-z0-9-]+)'/\1 \2 \3 \4/" | awk '{k=$2" "$4; if($1=="-")o[k]=$3; else n[k]=$3} END{for(k in o) if((k in n) && o[k]!=n[k]) print k, o[k], n[k]}'`
  prints `<prefix> <slug> <old> <new>` per shifted step. For each prefix, with N = its old numbers plus the
  number just before the first shifted one (a range end), run
  `git show HEAD:<spec> | grep -nE "(^|[^0-9a-z])(<prefix>-)?(<N joined by |>)([^0-9]|$)" | grep -vE "\[<prefix>-[0-9]{2}\]|'<prefix>-[0-9]{2}-|test\('<prefix>-"`
  and the same grep on `docs/canaries/<key>.md` and the key's `KNOWN_EXCEPTIONS` entry; read each hit, and
  one that still means the old step is the finding. For a MOVED assertion (its `[<prefix>-NN]` tag changes
  in the diff), grep the old step's `id` line in `src/config.ts`, its `test(` title and its doc line for the
  moved subject (e.g. `split`). *Why: 1aa24a8 inserted kpcs-05 (05-07 → 06-08) but left
  `kar-phone-cart-send-pipeline.spec.ts:370` "01-04, before groups 05/06/07" and `:618-619` "Same worker as
  01-04 … 05 still proves core's 409", and moved the split-line assertion from cbg-03 to cbg-05 while
  cbg-03's `journey` (`config.ts:1460`) still claimed it; 204c022 fixed all three.*
- **E18 A failed teardown step or teardown check never skips the cleanup steps after it** (2026-12-13, Avi;
  `cleanup-assert-aborts-teardown`, PROMOTE from the canary 3827697 → afb77dc review; widened 2026-12-23, Avi YES,
  from a failed CHECK to a failed STEP; E2's and E13's sibling for ordering). In any canary, fuzz or E2E cleanup
  the diff adds or edits (`async function cleanup*`, `async function teardown*`, `afterAll`, `afterEach`, and a
  `test(` or `runStep(` whose title or step id says teardown, cleanup or restore), nothing that can fail may stand
  in front of a later cleanup step unguarded. That covers BOTH shapes: (a) a check on one teardown step (void,
  cancel, refund, delete) written as `expect(` or `throw`, and (b) the teardown step's own call throwing or
  rejecting — one table's, order's, restaurant's or loop iteration's teardown must not skip the next one's.
  Record the miss (`let miss = ''`, `errors[]`, `.catch((e) => { failed.push(e); })`, or a `try`/`catch` around
  that one step), run every remaining cancel / close / reset / delete and its read-back, then fail ONCE at the end
  with the recorded message, so the step still goes red. A `.catch` that drops the error is not a record (E2).
  `try { a(); b(); } catch` does not help: `b` is still skipped. Likewise a flag that tells a later teardown "X is
  already done" (`ids.refunded`, `cleaned`) is set only AFTER X is read back, never on a 200 alone. Either shape
  left in the diff ⇒ **P2**: one missed step leaves the tables open, the session live and the shared fixture dirty
  for every canary that runs next. **Trigger** (python; prints each unguarded call or check in a changed cleanup
  block that would skip a later teardown call or later loop iterations; a helper whose body cannot throw is left
  out):
  `python3 - <base> HEAD <<'EOF'`
  `import re,subprocess as s,sys`
  `b,h=sys.argv[1:3]; g=lambda *a: s.run(['git',*a],capture_output=True,text=True,errors='replace').stdout`
  `OPEN=re.compile(r"""(?:(?:async function|const) +\w*(?:[Cc]leanup|[Cc]leanUp|[Tt]eardown|[Rr]estore)\w*|\.(?:afterAll|afterEach)\(|(?:\btest|runStep)\(.*['"\x60][^'"\x60]*(?i:teardown|clean.?up|restore))""")`
  `CALL=re.compile(r"""(?<![A-Za-z])(?:(?:teardown|cleanup|cleanUp)\w*\(|(?:close|cancel|reset|delete|remove|restore|release|void|archive|ack|acknowledge|revoke|unassign)[A-Z]\w*\(|end[A-Z]\w*Session\()|\.delete\(|['"]DELETE['"]""")`
  `FAIL=re.compile(r'(?<![.\w])(?:expect(?:\.poll)?\(|throw )')`
  `def block(T,a):`
  `  d=0`
  `  for j in range(a,len(T)):`
  `    d+=(T[j]=='{')-(T[j]=='}')`
  `    if d==0: return j`
  `  return len(T)`
  `BODY=re.compile(r"""(?:=>|\)(?:\s*:\s*(?:[\w\[\] |&.]|<(?:[^<>]|<[^<>]*>)*>)+?)?)\s*\{""")`
  `def quiet(n,memo={}):`
  `  if n in ('','delete'): return False`
  `  if n in memo: return memo[n]`
  `  defs=[]`
  `  for hit in g('grep','-nE',rf'^ *(export +)?(async +)?(function +{n} *[(<]|const +{n} *=|{n} *\([^;]*\)[^;]*\{{ *$)',h,'--','src','fuzz','e2e').split('\n'):`
  `    if hit.count(':')<3: continue`
  `    _,path,no=hit.split(':',3)[:3]`
  `    D='\n'.join(x for x in g('show',f'{h}:{path}').split('\n')[int(no)-1:] )`
  `    k=BODY.search(D)`
  `    if not k or re.match(r'[^\n]*=>[ \t]*[^ \t\n{]',D): defs.append(False); continue`
  `    B=D[k.end()-1:block(D,k.end()-1)]`
  `    B=re.sub(r'(?m)^\s*//.*$','',B)`
  `    for t in reversed(list(re.finditer(r'\btry\s*\{',B))):`
  `      z=block(B,t.end()-1)`
  `      if re.match(r'\s*catch',B[z+1:]): B=B[:t.start()]+B[z+1:]`
  `    defs.append(not FAIL.search(B) and not re.search(r'\breturn +(?!await\b)[\w.]+(?:<[^\n()]*>)?\(',B) and all('.catch(' in x for x in re.findall(r'\bawait\b[^;]*;',B)))`
  `  memo[n]=bool(defs) and all(defs); return memo[n]`
  `for f in g('diff','--name-only','--diff-filter=AM',f'{b}..{h}','--','src/*.ts','fuzz/*.ts','e2e/*.ts',':!src/__tests__/*').split():`
  `  L=g('show',f'{h}:{f}').split('\n'); ch=set()`
  `  for m in re.finditer(r'^@@ -\S+ \+(\d+)(?:,(\d+))?',g('diff','-U0',f'{b}..{h}','--',f),re.M):`
  `    a,n=int(m[1]),int(m[2] or 1); ch.update(range(a,a+max(n,1)))`
  `  C=['' if l.lstrip().startswith(('//','*','/*')) else l for l in L]`
  `  T='\n'.join(C); start=[0]`
  `  for l in C: start.append(start[-1]+len(l)+1)`
  `  line=lambda p: T.count('\n',0,p)+1`
  `  close=lambda p: block(T,p)`
  `  done=0`
  `  for i,l in enumerate(C,1):`
  `    m=OPEN.search(l)`
  `    if not m or start[i-1]<done or 'describe(' in l: continue`
  `    k=BODY.search(T,start[i-1]+m.start())`
  `    if not k: continue`
  `    o=k.end()-1`
  `    e=close(o); done=e`
  `    if not ch & set(range(i,line(e)+1)): continue`
  `    B=T[o:e]; trys=[]; loops=[]`
  `    for t in re.finditer(r'\btry\s*\{',B):`
  `      a=o+t.end()-1; z=close(a); c=fin=None; p=z+1`
  `      k=re.compile(r'\s*catch\s*(?:\([^)]*\)\s*)?\{').match(T,p)`
  `      if k: c=True; p=close(k.end()-1)+1`
  `      k=re.compile(r'\s*finally\s*\{').match(T,p)`
  `      if k: fin=(k.end()-1,close(k.end()-1))`
  `      trys.append((a,z,c,fin))`
  `    for t in re.finditer(r'\b(?:for|while)\s*(?:await\s*)?\(|\.forEach\(',B):`
  `      a=o+t.start(); br=T.find('{',o+t.end()); semi=T.find(';\n',o+t.end())`
  `      loops.append((a,close(br) if 0<=br and (semi<0 or br<semi) else semi))`
  `    calls=[o+c.start() for c in CALL.finditer(B) if not re.search(r'function +\w*$',T[max(0,o+c.start()-40):o+c.start()])]`
  `    def caught(p):`
  `      semi=T.find(';\n',p); return '.catch(' in T[p:semi if semi>=0 else len(T)] or 'allSettled' in T[max(o,p-200):p]`
  `    def protected(p,q):`
  `      return any(a<p<z and ((fin and fin[0]<q<fin[1]) or (c and not a<q<z)) for a,z,c,fin in trys)`
  `    for p in sorted([(x,True) for x in calls if not caught(x) and not quiet(re.match(r'\.?(\w*)',T[x:]).group(1))]+[(o+x.start(),False) for x in FAIL.finditer(B)]):`
  `      p,isc=p`
  `      after=[q for q in calls if q>p and line(q)!=line(p) and not protected(p,q)]`
  `      inloop=isc and any(a<p<z and not any(c and a<x<p<y<=z for x,y,c,_ in trys) for a,z in loops)`
  `      if after or inloop:`
  `        print(f'{f}:{line(p)}: {L[line(p)-1].strip()[:100]}  [skips {"line "+str(line(after[0])) if after else "later loop iterations"}]')`
  `EOF`
  — each hit is READ. Fine: the helper it calls catches everything (read it), the skipped step only makes sense if
  the failed one succeeded, or a later `afterAll` of the same spec redoes it. Read by hand: a helper reached
  through a wrapper or a method the script cannot name, a `runStep(` whose teardown id is on a later line, cleanup split over several `test(` blocks of one
  `describe.serial` (an earlier red one skips the rest), and a teardown under another name. For a teardown flag,
  grep the spec for the flag's assignments (`git show HEAD:<spec> | grep -nE '<flag> *= *true'`) and confirm each
  sits after the read-back that proves it. *Why: 3827697's wv13 `cleanupAndAssert` asserted the void-open result
  (`waiter-v13-table-actions-pipeline.spec.ts:460-461`) before cancelling the order and closing tables shared with
  waiter-v14-billing, so a void miss left both tables open; and ocur-07 set `ids.refunded` (which makes `afterAll`
  confirm `refunded_elsewhere: true`) on a 200 before Clover showed no money held. afb77dc records the void miss
  and rethrows it after the read-backs, and sets the flag only after `heldCents === 0`. The waiter-v18-share
  `wvs-11-teardown` step, before canary c2f4283f was pushed, awaited `fx.teardownTable(TABLE)` then the second
  table's: a failure on the first skipped the second, and the old trigger saw neither a `test('… teardown')` block
  nor a throwing call. c2f4283f loops the tables, records each failure and throws after.*
- **E19 A deferral note that names a canary WITH a System Health tab counts as no deferral** (2026-12-13,
  Avi; `stale-step-manifest`, recurring; rubric S11; tightens E11). When a canary diff changes what a
  canary's System Health tab shows — a step id or label (E11), or the behaviour its qrate-admin-webapp
  `canary-shared.tsx` description states — and that canary has a tab (its pipeline id is an `id:` in admin
  `origin/main` `apps/admin/src/app/system-health/_shared/canary-shared.tsx` `CANARIES`), the admin
  hand-sync (`apps/admin/src/lib/canary/pipeline-steps.json` byte-for-byte, and the description) ships in the
  SAME release: the message names `admin <sha>` for it (or the brief does, when a rebase will re-sha it). A
  free-form note ("admin-sync deferred", "to be hand-synced by the coordinator", "out of this task's scope",
  "follow-up") does not satisfy E11 for a tabbed canary; only E11's exact `admin-sync deferred until tab:` is
  a deferral, and only for a canary with NO tab. A deferral for a tabbed canary ⇒ **P2** (as E11): nothing
  else moves the dashboard, so its step list and description go stale silently. **Trigger:**
  `note=$(git log --format=%B <base>..HEAD | awk -v RS= 'tolower($0) ~ /admin[- ]?sync|system health|canary-shared|pipeline-steps\.json/ && tolower($0) ~ /defer|later|follow[- ]?up|out of (this|scope)|coordinator|to be (hand-)?synced|todo/'); printf '%s\n' "$note"`
  — prints each message paragraph that defers an admin sync; a non-empty note is in scope. Then list the canaries
  it covers. (1) Every tab id the note names, in `bash`:
  `git -C <admin> show origin/main:apps/admin/src/app/system-health/_shared/canary-shared.tsx | grep -oE "^  \{ id: '[a-z0-9_-]+'" | grep -oE "'[^']+'" | tr -d "'" | while read k; do printf '%s' "$note" | grep -qE "(^|[^a-z0-9_-])$k([^a-z0-9_-]|$)" && echo "$k"; done`
  (2) the owner of every step E11's trigger hits:
  `git show HEAD:build/pipeline-steps.json | jq -r --arg s <step id> 'to_entries[] | select(any(.value[]; .id == $s)) | .key'`,
  then `git -C <admin> show origin/main:apps/admin/src/app/system-health/_shared/canary-shared.tsx | grep -cE "stepsKey: '<KEY>'"`.
  A canary from (1) or a non-zero count from (2) has a tab: the note is not a deferral for it, and
  no `admin <sha>` that syncs it, in the message or brief, is the finding. *Why: 3827697
  relabelled woi-10 and changed what wine-order-integrity asserts; afb77dc's message said "admin-sync
  deferred … woi-10 label; wine-order-integrity has a System Health tab … to be hand-synced by the
  coordinator", so the tab showed the old label until admin 1d6cc49 (an unrelated Uber Eats sync) and the old
  description ("woi-10 pins the current menu_id contract … does not stamp a source menu") until admin 55b9832
  / 0ac5b37 the next day.*
- **E20 A `canary:` flip in `coverage/journeys.yaml` matches the journey row clause by clause** (2026-12-13,
  Avi; `ledger-overclaim`, recurring — four findings on 2026-12-13: W-3 71b9658, P-AUTH-02, W-13 c39e968,
  W-9 a91eb30). When a canary diff sets a row to `canary: <key>` (from `planned:` or `upgrade:`), split the
  row's `journey` text into its clauses — each action or path separated by `/`, a comma or "and", and each
  surface named in its parentheses; when the title is cut at 80 characters, read the full text in
  the workspace root's `docs/2026-12-05_canary-coverage/` (`/Users/avi/qrate-repo/docs/`, not in qrate-canary). For each clause, either a step in the key's `*_STEPS` manifest in
  `src/config.ts` asserts it (its `journey` says so), or the row's comment note names that clause as
  uncovered. A clause that is neither ⇒ the row stays `upgrade:` (partial), not `canary:`. An overclaimed
  flip ⇒ **P3**: the ledger then says a journey is monitored when part of it is not, and nobody plans a
  canary for that part. **Trigger:**
  `git diff <base>..HEAD -- coverage/journeys.yaml | grep -nE '^\+[[:space:]]+canary: "'` — for each hit
  `<key>`: the row and its note, `git show HEAD:coverage/journeys.yaml | grep -n -B8 "^    canary: \"<key>\""`;
  the steps, `git show HEAD:src/config.ts | awk '/^export const <KEY>_STEPS/,/^\]/' | grep -oE 'journey: .*'`.
  For each clause word `<w>` (e.g. `walk`, `check`),
  `git show HEAD:src/config.ts | awk '/^export const <KEY>_STEPS/,/^\]/' | grep -oE 'journey: .*' | grep -ciE '<w>'`
  and `git show HEAD:coverage/journeys.yaml | grep -B8 "^    canary: \"<key>\"" | grep -E '^[[:space:]]*#' | grep -ciE '<w>'`
  — 0 and 0 is the finding. *Why: c39e968 flipped W-13 "Acknowledge a service request / Call Waiter / check
  request" to `canary: kar-service-call-roundtrip`; its note named only the host-stand / web-push parts as
  uncovered, and no step drives a check request. a91eb30 flipped W-9 "Seat a walk-in / set party size" to
  `canary: host-stand-seat`, which seats only a WAITLISTED party; 2ea77c2 moved it to `upgrade:`.*
- **E21 Every assertion a canary step's journey claims has been watched RED, and the record names the ones
  that have not** (2026-12-14, Avi; `canary-assertion-not-mutation-tested`, recurring — omds-11, kat-08,
  kpcs-02, tle-00..06; rubric cardinal rule + E.2; from canary f8f620d, fixed in b1d04ed). For each step a
  canary diff adds or edits (its `{ id: '<prefix>-NN-…'` manifest line in `src/config.ts`, letter-suffixed ids such as `mkor-02b` and hyphenated prefixes such as `sp-3ov-01` included, or its
  `test('<prefix>-NN` body), every assertion that the step's `journey`, the spec header or
  `docs/canaries/<key>.md` says the step checks has been seen RED at that step at least once: a mutation
  (or a real defect, as a mutation-equivalent) that failed THAT step, with the other steps green. The commit
  message, the brief or the doc (`step ids \`<prefix>-NN\`` line) records, per red: the step id, what was
  mutated, the command (local `npx playwright test --project=<key>` at a sha, or an ECS task id per E15) and
  the failing message, written `M<n> <what> → <id> "<message>"` (also `-> <id>`, `red at <id>`,
  `<id> red`). An assertion that was never seen red is named, with its step id (`cbg-00/01` lists count,
  `tle-00..06` ranges do not), AFTER the words `Not mutation-proven:` (or `not yet mutation-proven` /
  `not mutation-tested`) in the doc; only the text after them counts, so "tlds-00/01/04 green in that run"
  earlier in the bullet is not a disclosure. Disclosed there ⇒ **P3** (the reviewer lists it as deferred);
  undisclosed ⇒ **P2**, the same when a "mutation-proven" / "mutation-tested" / "mutation-checked" claim
  (doc status, `KNOWN_EXCEPTIONS`, `coverage/journeys.yaml` note, message) covers a step range or the whole
  canary while a step in it has no red of its own: a canary that cannot go red on its journey is
  decoration, and the claim tells the next reader it can. A journey clause with NO assertion
  behind it is A7's canary finding: run that too. `-teardown` steps are E13/E18's. **Trigger** (bash, in
  qrate-canary; prints each added or edited step with neither a red record nor a disclosure):
  `for id in $(git diff <base>..HEAD -- src/config.ts | grep -oE "^\+[[:space:]]*\{ *id: *'[a-z0-9_]+(-[0-9]*[a-z][a-z0-9_]*)*-[0-9]{2}[a-z]?-[a-z0-9-]+'" | grep -oE "[a-z0-9_]+(-[0-9]*[a-z][a-z0-9_]*)*-[0-9]{2}[a-z]?-[a-z0-9-]+" | grep -v -- '-teardown$' | grep -oE '^[a-z0-9_]+(-[0-9]*[a-z][a-z0-9_]*)*-[0-9]{2}[a-z]?'); do p=${id%-*}; n=${id##*-}; i="$p-([0-9]{2} ?[/,] ?)*$n"; d=$(git grep -lF "step ids \`$p-NN\`" HEAD -- docs/canaries/ | sed 's|^[^:]*:||'); t=$({ git log --format=%B <base>..HEAD; [ -n "$d" ] && git show HEAD:"$d"; } | awk 'NR>1 && /^[[:space:]]+[^-[:space:]]/ {b=b" "$0; next} NR>1 {print b} {b=$0} END {print b}'); r=$(printf '%s\n' "$t" | grep -iE "red|fail|mutat|(^|[^a-z])m[0-9]+[a-z]?([^0-9a-z]|$)" | grep -ciE "((→|->|reds? (at|in)|failed at)[[:space:]*\`]*(the )?$i|(^|[^a-z0-9_])$i[\`*]*[[:space:]]+((is|was|went|turned) )?(red|fails|failed))([^0-9]|$)"); u=$(printf '%s\n' "$t" | awk '{l=tolower($0); if (match(l, /not (yet )?mutation[- ](proven|tested)/)) print substr($0, RSTART)}' | grep -cE "(^|[^a-z0-9_])$i([^0-9]|$)"); [ "$r" -eq 0 ] && [ "$u" -eq 0 ] && echo "NO RED RECORD: $id (doc ${d:-none})"; done`
  — add the brief's records by hand, and the steps whose `test(` body changed with no manifest change (read
  the spec diff's hunks). Each printed id is the finding; for each id NOT printed, read its journey clause by
  clause against its red records and `Not mutation-proven:` line (one red does not prove a step's other
  assertions). Claims to check:
  `git diff <base>..HEAD -- docs/canaries/ src/__tests__/schedule-coverage-guard.spec.ts coverage/journeys.yaml | grep -niE '^\+.*mutation[- ](proven|tested|checked)' | grep -viE 'not (yet )?mutation[- ](proven|tested)'`
  — a claim line is the P2 only when the step range or canary it covers holds an id the loop printed.
  *Why: f8f620d's doc, `KNOWN_EXCEPTIONS` entry and journeys.yaml note said "tle-00..06 green +
  mutation-proven", but its mutations M1-M6 turned only tle-02..06 red, and in tle-03 / tle-05 only the
  phone's `/diner/check` assertion; the table-activity and owner-order assertions, and tle-00 / tle-01, were
  never seen red. b1d04ed added the `Not mutation-proven:` line naming them. Same trap: owner-mobile-dine-in
  omds-11 (2026-11-17), kat-08 and kpcs-02 (2026-12-10, kpcs's `KNOWN_EXCEPTIONS` claimed the phone group
  mutation-tested).*

- **E22 A canary precondition message that names a cause names the server's WHOLE rule** (2026-12-19, Avi YES
  2026-12-18; `canary-precondition-message-partial-rule`; from canary d2144bd, fixed in 3abd65f). When a canary step
  asserts a fixture precondition and its failure message says WHY it failed (a flag is off, the venue is not a hotel,
  a setting, a service model), the cause it names matches the server code that decides that precondition in full:
  every part of an AND that can be the false one, every arm of an OR. A message that names one part of a several-part
  rule sends triage to the wrong knob (re-provisioning a flag while the venue type is what changed). The builder opens
  the server code behind the asserted field and names it (file and function) in the commit message. A message that
  names only part of the rule ⇒ **P3**; **P2** when it also says "fixture gap, not a product fault", since
  canary-authoring Rule 4 then points triage away from a real regression. **Trigger** (python, from the repo root;
  prints each string literal on an added spec or helper line, with `expect(`, `Error(`, `fail(`, `assert` or `skip(`
  on that line or the 3 above, that names a configuration cause and whose cause clause (after the first `: `, ` — `
  or ` because `) holds no "and", "or", "nor", "either" or "both", so it names ONE condition):
  `python3 - <base> HEAD <<'EOF'`
  `import re,subprocess as s,sys`
  `b,h=sys.argv[1:3]; g=lambda *a: s.run(['git',*a],capture_output=True,text=True,errors='replace').stdout`
  `C=r'\bflag|\bis off|\bis on|\bturned (on|off)|\bnot an? |\bsetting|\benabled|\bdisabled|\bservice.?model|\bestablishment|\bconfigured|\bfixture gap'`
  `f,n,ctx='',0,[]`
  `for l in g('diff','-U3',f'{b}..{h}','--','src/*.spec.ts','src/helpers/',':!src/__tests__/').split('\n'):`
  `  if l.startswith('+++ '): f=l[6:]; continue`
  `  m=re.match(r'@@ -\S+ \+(\d+)',l)`
  `  if m: n=int(m[1])-1; ctx=[]; continue`
  `  if l[:1] not in (' ','+') or l.startswith('+++'): continue`
  `  n+=1; ctx=(ctx+[l[1:]])[-4:]`
  `  if l[0]!='+' or not re.search(r'expect\(|Error\(|fail\(|\bassert|skip\(',' '.join(ctx)): continue`
  `  for q in re.finditer(r"""'((?:[^'\\]|\\.){20,})'|"((?:[^"\\]|\\.){20,})"|`((?:[^`\\]|\\.){20,})`""",l[1:]):`
  `    t=next(x for x in q.groups() if x); c=re.split(r': | — | because ',t,maxsplit=1)[-1]`
  `    if re.search(C,t,re.I) and not re.search(r'\b(and|or|nor|either|both)\b',c,re.I): print(f'{f}:{n}: {t[:150]}')`
  `EOF`
  — each printed message is read against the server rule behind its assertion: a rule with more parts than the
  message names is the finding; a message whose one cause IS the whole rule passes, and the reviewer says so per
  message. A message that names several causes is not printed; it is read by hand when the diff changes the rule
  behind it. *Why: d2144bd's hrpd-00 asserted that `fulfilment-options` returns an `in_room` block with "the hotel has
  no in_room block: in_room_dining is off for it", but core serves that block only when `service_model` is
  `micro_kitchen` AND the venue is a hotel (`establishment_type`) OR has the `in_room_dining` flag on
  (`routes/micro_kitchen.py` `get_fulfilment_options` and `routes/in_room.py` `in_room_venue`, core dbaf964c). Once
  e384b70 moved the canary to its own "Canary Hotel (dev)", a wrong venue type or service model would have been
  reported as a flag gap (reviewer P3); 3abd65f names the hotel type and service model too. Dry-run in the
  2026-12-19.2 gate commit message.*

- **E23 The generated step lists at HEAD equal what the source manifests generate, whatever the diff touches**
  (2026-12-21, Avi YES; PROMOTE from the canary 442749da / 97139f83 review; `stale-step-manifest`, recurring;
  rubric S11; the HEAD-state companion of E11 and E19). E11 fires only on a diff that edits a `{ id: '…-NN`
  line in `src/config.ts`, so it cannot see drift a push INHERITS (an earlier commit left the file stale, or a
  manifest edit its grep misses: a spread, a helper-built step, a continuation line). **Applies to every
  qrate-canary push, and to every qrate-admin-webapp push that touches `pipeline-steps.json`,
  `scheduled-canaries.json` or `canary-shared.tsx`.** At the pushed HEAD, in a clean tree: (a) regenerating
  leaves `build/pipeline-steps.json` AND `build/scheduled-canaries.json` unchanged (`npm run
  generate:pipeline-steps`; the unit guard `pipeline-steps-drift-guard.spec.ts` must also be green, which
  the repo's full suite already shows), and (b) for every canary with a System Health tab, its step list in
  qrate-admin-webapp `origin/main` `apps/admin/src/lib/canary/pipeline-steps.json` equals the list in the
  canary's `build/pipeline-steps.json` at HEAD. (a) stale ⇒ **P2** (E11's grade: the dashboard and the
  admin repo's own CI read that file). (b) a tabbed list that differs ⇒ **P2** as E19 unless the diff under
  review is the canary change that opens the gap and the message names `admin <sha>` for its hand-sync
  (E11/E19); a list with no tab may lag (that is E11's `admin-sync deferred until tab:`), noted as P3 at
  most. **Trigger** (bash; (a) from the canary repo root, (b) with `<admin>` the admin checkout):
  `d=$(mktemp -d)/w; git worktree add -q --detach $d HEAD && cp -cR node_modules $d/node_modules && (cd $d && npm run -s generate:pipeline-steps >/dev/null && git status --porcelain -- build/ | grep -v '^??'); git worktree remove --force $d`
  — any printed line is the finding (a). (b):
  `for k in $(git -C <admin> show origin/main:apps/admin/src/app/system-health/_shared/canary-shared.tsx | grep -oE "stepsKey: '[A-Za-z0-9_]+'" | grep -oE "'[^']+'" | tr -d "'"); do cmp -s <(git show HEAD:build/pipeline-steps.json | jq -S --arg k $k '.[$k]') <(git -C <admin> show origin/main:apps/admin/src/lib/canary/pipeline-steps.json | jq -S --arg k $k '.[$k]') || echo "TAB STALE: $k"; done`
  — each printed key is a tabbed list that differs. In an admin diff, run (b) with `<canary>` `origin/main` as the
  left side and the diff's own copy on the right. *Why: 442749da added tco-11..19 to `config.ts` (E11's
  trigger hit it) and left `build/pipeline-steps.json` 45 lines short; 97139f83 regenerated it a commit
  later, so every canary push between them carried a stale file that E11 did not look at. Dry-run in the
  2026-12-21.1 gate commit message.*

## F. Firmware (qrate-table-device)

- **F1** Firmware change ⇒ owner device simulator re-synced (`ship-device-sim.sh`).

---

## Promoted from findings.jsonl

<!-- The reviewer proposes promotions in its PROMOTE section; the orchestrating agent (with the
     user's OK) appends them here as G1, G2, … with the date and the finding ids that justified it. -->

- **G1 Gate matcher changes are corpus-diffed, not spot-tested** (2026-11-09; `gate-fail-open-unresolved-push-dir`,
  `gh-api-write-detection-gaps`). Any change to how `qrate_review.py`/`machine.py` parse commands or resolve a
  repo/dir must run the OLD and NEW gate over a GENERATED corpus: every deny case with read-looking suffixes
  (`--jq GET`, `--template HEAD`, `-q GET`), quoted pure-punctuation values before the write flags (`'{}'`,
  `';'`, `'()'`, `'|'`), `$(…)`/backtick wraps, and percent-encoded and alias variants. Every
  old-DENY → new-ALLOW needs real-shell/real-gh evidence (a fake binary showing the env, pwd and args the child
  sees) or it is a P1.
- **G2 gh alias handling is tested at set AND run time** (2026-11-09; `gate-gh-alias-indirection`): `$N`
  placeholders, multi-word names, `alias set x -` (stdin), `!` and `--shell`, `alias import`.
- **G3 Fail closed on what can't be resolved** (2026-11-09; `gate-fail-open-unresolved-push-dir`): non-existent,
  empty, subshell, `cd -`/`popd`, conditional and UNRESOLVED dirs/targets count as QRate; never derive a gh
  endpoint/subcommand from a fixed argument position; keep a whole-command fail-closed fallback for anything the
  parser can't read.
- **G4 Every exit is locked while a write is in flight** (2026-11-09; `busy-flow-abort-via-ui-switch`,
  `dialog-dismissible-while-busy`). When a flow can be mid-write (claim, save, send to a device, payment),
  EVERY route that closes, unmounts or switches it — X, Esc, scrim, Done/Cancel, Back/stepper, route or tab
  pickers, links that navigate or unmount the parent — is disabled for that window, and the lock is keyed on
  the WRITE only (not on long waits the user must be able to cancel). Enumerate the exits in the review;
  one missed exit is the bug.
- **G5 Async flows re-check that they are still current after every await** (2026-11-09;
  `async-flow-missing-generation-check`, `generation-guard-self-invalidated`). A cancellable async flow
  (connect, scan, poll, upload) captures a generation/attempt id and checks it after EACH await — on the
  success path AND in every catch/finally — before touching state, opening resources or reporting an error.
  The id that answers "was I abandoned?" must not be bumped by the flow's own failure handler; who clears a
  busy flag is decided by a separate per-attempt id. Each guard needs a test that is red without it.
  **Stale-bound callbacks bail first** (2026-11-19, Avi; from the bookkeeping-entries review): a callback
  or effect bound to an older key (restaurant, document, month) must return BEFORE it takes or bumps the
  shared ticket/generation; a stale call that bumps it first invalidates the CURRENT flow's in-flight work.
- **G6 Every App-Doc selector has a unit test that renders it** (2026-11-10;
  `app-doc-selector-contract-without-unit-test`, recurring). App-Doc `execution.ts` is the SAGE-AI
  contract: any `data-testid` that a commit adds to or changes in an App-Doc procedure's `selectors` (and
  any id a canary or E2E spec asserts) must have, in the same commit, a unit test that mounts the page or
  component and finds that id — including its gated/disabled states. A manual browser run is not evidence;
  only a test keeps the contract honest when the control is later moved or renamed.
  **An id asserted only as absent is not rendered** (2026-12-02, Avi;
  `app-doc-selector-contract-without-unit-test`, recurring, from owner 59f5885e). A test that only asserts an
  id is ABSENT (`queryByTestId(…)).toBeNull()`, `.not.toBeInTheDocument()`, `toHaveCount(0)`) does not count
  as rendering it: G6 needs at least one test that FINDS it. Missing ⇒ **P3**. **Trigger:** for each
  selector id the diff adds to an App-Doc procedure,
  `git grep -nE "[\"'\`]<id>[\"'\`]" HEAD -- '*.test.tsx' '*.test.ts' | grep -vE "queryByTestId\([^)]*\)\)\.(toBeNull|not\.)|not\.toBeInTheDocument|toHaveCount\(0\)"`
  — no output means no test finds it. For a templated id (`mw-tag-sugg-row-{suggestionId}`) search the
  prefix OPEN-ENDED, with no closing quote: `"[\"'\`]mw-tag-sugg-row-"` (it matches both
  `'mw-tag-sugg-row-s1'` and `` `mw-tag-sugg-row-${id}` ``).
- **G7 A recommendation fallback applies the same eligibility as the primary path** (2026-11-11;
  `served-fallback-ranker-ignores-course`, recurring). Any fallback that answers a Sage / recommendation ask
  from a different source than the stored buckets (`rank()`/`candidates()`, a relaxed or widened query, a
  "served now" re-rank) must apply the SAME course, combo and restriction eligibility as `build_buckets`:
  protein groups are mains and starters only, a course ask answers only that course, restrictions are never
  relaxed. The diff needs a test in which an off-course dish (a protein bread, side or dessert; a main for a
  "desserts" ask) is on the menu and is never picked, and the fallback must not present a widened answer under
  the plain, un-relaxed lead.
- **G8 An E2E never passes without exercising its journey** (2026-11-11; `e2e-conditional-early-return`,
  `e2e-fixture-feature-flag-off`, recurring). A new or changed spec must not go green by annotating and
  returning, or by skipping a step, when its precondition data or flag is absent. Either seed what it needs
  (self-contained, ids recorded the moment each create returns, cleaned up in afterAll), pin a fixture that
  has it, or route-mock the reads — and then ASSERT the precondition with a message that names the fixture
  gap (`expect(count, 'no sub-categories on the seeded menu').toBeGreaterThan(0)`), after waiting for a
  terminal render state (not during a loading skeleton). Check the fixture's feature flags (e.g. Farm + Oak)
  before asserting a flag-gated surface.
  **Retargeting a spec counts as changing it** (2026-11-13, Avi): a rewrite that points an existing spec
  at a new control must not carry forward its old annotate-and-return escapes — remove them in the same
  commit or turn each into a hard `expect(..., 'fixture gap: …')`.
- **G9 App-Doc prose moves with the control** (2026-11-11; `app-doc-prose-stale-after-ui-change`,
  recurring). When a commit moves, hides or removes a visible owner-page element, grep ALL of App-Doc
  (`execution.ts`, `manifest.ts` and the `page.tsx` prose) for every phrase that described its OLD place
  and every variant of it ("title row", "beside the (page) title", "under the title", "status row",
  "toolbar") — not only its `data-testid` — and fix each one. Bump `DOC_VERSION` and add a CHANGELOG line
  in the same commit.
  **Re-read the gating when the server changes during review** (2026-12-02, Avi;
  `app-doc-prose-stale-after-ui-change`, recurring, from owner 59f5885e review round 3). When a review batch,
  or a re-review round, carries a server change (core or qrate-recommender) to a feature whose owner App-Doc
  procedure the batch adds or edits, re-read that procedure's `gating` and `success` text against the
  server behaviour at the REVIEWED heads, not as it was when the prose was written. A claim the server no
  longer honours is **P3**. **Trigger:** the procedures the batch adds or edits are the union of
  `git diff <base>..HEAD -- apps/owner/src/app/owner/app-doc/execution.ts | grep -nE "^[+-]  '[a-z0-9.-]+': \{"`
  (added or removed keys) and the procedure enclosing every changed hunk:
  `git diff -U0 <base>..HEAD -- apps/owner/src/app/owner/app-doc/execution.ts | grep -oE '^@@ [^+]*\+[0-9]+' | grep -oE '[0-9]+$' | while read n; do git show HEAD:apps/owner/src/app/owner/app-doc/execution.ts | head -n "$n" | grep -E "^  '[a-z0-9.-]+': \{" | tail -1; done | sort -u`;
  for each,
  `git show HEAD:apps/owner/src/app/owner/app-doc/execution.ts | grep -n -A12 "'<procedure>': {" | grep -E 'gating:|success:'`,
  then check each claim against the sibling repo's diff in the batch. *Why: recommender 2090de5 (round 2)
  began raising every never-raised kind on reviewed dishes while the owner gating still said only
  never-suggested allergen cautions were raised there.*
- **G10 A side-write inside an editor must rebase what Save compares against** (2026-11-12;
  `save-baseline-stale-after-side-write`, recurring). When a window writes something on the side (edit or
  delete a library entry, rename a shared resource) while still offering Save, the snapshot Save diffs
  against — in the window AND in the host that opened it — must be patched by the SAME rule the server write
  used, applied to the CURRENT state (functional `setState`), and only for writes that landed. Otherwise
  Save replays the old value and undoes the side-write. Require a test that does BOTH steps in one
  render — side-write, then Save — and asserts the side-written value is not written back (mutation-check
  it: remove the rebase, the test must go red).
- **G11 Esc / outside-click guards are tested against the REAL popovers** (2026-11-12, Avi). A window that
  closes on Esc or outside click must leave Esc to whatever inside it owns it (an open menu, listbox,
  combobox, a search box with text, a nested window) — and the test must open the REAL popover component
  (not a stub div) and press Esc / mousedown on it, asserting only the innermost layer closes.
- **G12 A restaurant-wide write is decided on the UNFILTERED list of every kind** (2026-11-12, Avi;
  `beverage-subcategory-persisted-as-food`, `filtered-view-drives-global-write`). A rename / merge / delete
  that the server applies to every matching row (e.g. the library category rename) must compute "is it
  empty", the item count, the destinations and name-uniqueness from ALL items of every kind with no search
  applied — never from the panel's current kind or search — and must never target a synthetic bucket
  (the "Other" row for uncategorised items).
- **G13 An Owner App-Doc bump is checked against upstream's `DOC_VERSION`** (2026-11-15, Avi;
  `app-doc-version-collision`). Owner App-Doc bump ⇒ compare `DOC_VERSION` with current `origin/main` before
  PASS; if upstream bumped too, the builder rebases + regenerates both `app-doc-manifest.json` before review.
  **Dry-run against the remote tip before review** (2026-12-12, Avi; `app-doc-version-collision`, recurring, from
  the P&L follow-up review). Two changes that both raise `DOC_VERSION` from the same base to the same number
  merge their identical `const DOC_VERSION` lines SILENTLY; git flags only the two CHANGELOG lines, and the
  obvious "keep both" resolution leaves two entries for one version. Before asking for review, the builder fetches,
  rebases (or dry-run merges) onto the remote tip and confirms its new `DOC_VERSION` is strictly above
  upstream's and that upstream's CHANGELOG has no line for it; on a collision it renumbers (the next free
  version, CHANGELOG line included) and regenerates the manifests. The reviewer re-runs the check. Collision
  ⇒ **P3**. **Trigger:** for a diff that changes `<dir>/app-doc/page.tsx`'s `DOC_VERSION`, after
  `git fetch origin <default>`: V = `git show HEAD:<dir>/app-doc/page.tsx | grep -oE "^const DOC_VERSION = '[0-9.]+'" | grep -oE "[0-9]+\.[0-9]+\.[0-9]+"`,
  U = the same on `origin/<default>`; a finding if V is not strictly above U (`printf '%s\n' "$U" "$V" | sort -V | tail -1` is not V, or V = U), or if
  `git show origin/<default>:<dir>/app-doc/page.tsx | grep -E '^ \*   [0-9]{4}-[0-9]{2}-[0-9]{2} · v<V> · '`
  prints a line. *Why: owner 40a17e4 and the book-keeping "In use" change both took 1.398.0 on 2026-12-12;
  the second builder (owner f5d752e, whose message still says "App-Doc 1.398.0") only caught it mid-rebase
  and renumbered to 1.399.0.*
- **G14 A submodule pointer names a commit already on the submodule's remote** (2026-11-19, Avi;
  `submodule-pointer-pushed-before-submodule`). Applies to ANY repo whose `.gitmodules` lists the moved
  submodule (owner/admin/waiter/pos `packages/shared`, owner/admin `packages/shared-design`, ...). Before
  PASSing a diff that moves a pointer, check it against the submodule's own remote as in C6. Order: rebase +
  push the submodule commits, repoint the superproject at the PUSHED SHAs, then review/push it.
- **G15 A gate change bumps `GATE_VERSION` above EVERY repo's remote copy** (2026-11-19, Avi;
  `gate-version-collision`). Parallel sessions change the gate on the same day, and two different
  `2026-11-19.1`s collided. Before PASSing a diff that bumps `GATE_VERSION`, read it on the default branch
  of EVERY repo sync_gate targets (remote matches its `QRATE_REMOTE`: QRateCore/* and qrate-builder/*):
  in each checkout `git fetch origin <default>`, confirm `git ls-remote origin refs/heads/<default>` equals
  `origin/<default>` (else the ref is stale; fetch again), then
  `git show origin/<default>:.claude/review/qrate_review.py | grep GATE_VERSION` (qrate-recommender's
  default is `master`). For a repo with no local checkout, `git clone --bare --filter=blob:none` it into the
  scratchpad and `git show` there. Never `gh api …/contents` (gate-denied). The new value must be STRICTLY
  greater than the highest found, and the change must not drop another session's checklist entry. Lower or
  equal ⇒ **P1**: the builder rebases, re-merges the other change, and bumps again.
- **G16 Every new or changed checklist rule is dry-run on the commit that motivated it** (2026-11-22, Avi;
  from the 21.1 round, where the first two C10 wordings did not fire on 8491275a). Applies to any diff that
  adds a rule to, or changes the trigger or text of a rule in, `checklist.md` (find them with
  `git diff <base>..HEAD -- .claude/review/checklist.md | grep -nE '^[+-]- \*\*[A-G][0-9]+'` plus the changed
  lines inside each rule). Before the change ships, the builder runs each such rule's EXACT trigger or grep,
  as written in the new text, against the commit that motivated it (or, when the motivating case is a
  hypothetical, a scratch commit that reproduces it), and records in the commit message, per rule: the
  command, the sha it ran on and the hit (file:line). A rule with no motivating commit names one before it
  ships. A rule that does not fire on its own motivating case cannot ship: missing or failed dry-run
  evidence ⇒ **P1**. The reviewer re-runs at least one recorded dry run.
  **Run the control too** (2026-12-13, Avi; reviewer PROMOTE of the 2026-12-13.6 round). Each new or
  changed trigger is ALSO run on the commit that fixed its motivating case; it must NOT hit there, and the
  commit message records that control (command, sha, result). When the fix was not a commit (an
  operational step, a message that was never amended), the control is a scratch commit that reproduces the
  compliant case, as for a hypothetical motivating case. A trigger that also hits its own fix will
  false-positive on correct code: no control, or a control that hits ⇒ **P2**.
  **The control covers every input the trigger reads, and sits next to its hit** (2026-12-13, Avi;
  `checklist-trigger-false-positive`; from the 2026-12-13.5 round 1). A trigger that reads something other
  than a commit — a brief line, a runner summary, a log, a commit message — is ALSO run on a known-good
  input of that kind (an honest green summary such as `1169 passed (11.5s), exit=0`, a compliant brief line,
  a compliant message), even when a fix commit exists. In the commit message every rule paragraph that
  records a motivating hit also records, right after it, at least one control per trigger, written
  `known-good: <command> on <input> -> <no hit>` (older messages say "negative control" or "-> no output";
  the trigger accepts those too, and `(no hit)` in parentheses, never a bare "no hit"). Missing ⇒ **P2**, as above. **Trigger:** per rule paragraph of the
  message (bash):
  `git log --format=%B <base>..HEAD | awk '/^- /{if(b!="")print b; b=$0; next} /^[^ ]/{if(b!="")print b; b=""; next} b!=""{b=b" "$0} END{if(b!="")print b}' | grep -E '^- [A-G][0-9]+' | while IFS= read -r b; do h=$(printf '%s' "$b" | grep -oE '\(hit[,;)]' | wc -l); k=$(printf '%s' "$b" | grep -oiE 'known-good|negative control|-> no output|\(no hit\)' | wc -l); [ "$h" -ge 1 ] && [ "$k" -eq 0 ] && printf '%s\n' "${b:0:60} hits=$h controls=$k"; done`
  — each printed paragraph is the finding; with several triggers in one paragraph, the reviewer also reads
  that each trigger has its own control (one grep cannot pair them). *Why: in 2026-12-13.5 round 1 the A6(a)
  brief trigger `grep -cE '[0-9]+ (failed|errors?)'` was recorded only with its motivating hit ("1169
  passed" -> 0); no green summary was tried, and the rule flagged every honest green brief (reviewer P3). A
  brief rule has no fix commit, so "run it on the fix" alone did not reach it; the fix (canary 098aa68)
  recorded "Known-good negative controls (must NOT fire)" next to the hit. Dry-run: a scratch message with
  only round 1's A6(a) brief-check paragraph prints it (hits=1 controls=0); canary 098aa68 prints nothing.*
  **A trigger that reads prose is mutation-tested and run against every spelling in history** (2026-12-13, Avi;
  `checklist-trigger-false-positive`, recurring; from the 2026-12-13.7 rounds). For each new or changed
  trigger that reads commit-message, doc or brief PROSE (a `git log --format=%B` pipe, a brief quote, a doc
  line), the commit message records (1) a MUTATION on the commit that records it: delete each recorded
  control, and separately each hit marker, and show the trigger's count change (a control or hit whose removal
  changes nothing is not load-bearing); and (2) a SPELLING CENSUS: every way the trigger's token is already
  written in the repos' history, `for r in <QRate checkouts>; do git -C $r log --format=%B origin/<default>; done | grep -oiE '<token and its variants>' | sort | uniq -c`,
  with the trigger shown to match each spelling that means the same thing, or a reason it need not. Missing
  either ⇒ **P2**. **Trigger:**
  `git diff <base>..HEAD -- .claude/review/checklist.md | grep -nE '^\+.*(git log --format=%B|<suite quote>|<brief|git diff [^|]*-- docs/|app-doc|comment)'`
  (it also catches triggers that read App-Doc text or code comments)
  — any hit, then `git log --format=%B <base>..HEAD | grep -ciE 'mutat'` and
  `git log --format=%B <base>..HEAD | grep -ciE 'spelling|census'`; either 0 is the finding. *Why: the first
  2026-12-13.7 G16 trigger counted only the exact tokens `known-good:` and `(hit)`, so it flagged its own fix
  canary 098aa68 (written "Known-good negative controls") and missed `(hit;` / `(hit,`; deleting one control
  line left the count unchanged because another token covered it (reviewer P2 and P3, rounds 1 and 2). Dry-run:
  on canary 098aa68 (which added the A6(a) brief and A6(c) message triggers) the mutation and census counts are
  0 and 0 (hit).*
  **Run grep triggers against `origin/main` too** (same date and source). A trigger that greps code is also
  run against the target repos' `origin/main`, and the message shows that it matches each form the
  construct takes there today (e.g. `?? '9901'`, `Number(env) || 9950` and `Number(env ?? "9903")` for a
  table default), or explains why a form it misses does not matter. A trigger written from one example
  misses the other spellings: no `origin/main` evidence ⇒ **P2**. *Why: the first 2026-12-13.6 C19 counted
  only a literal `'*'` and so hit the waiter's fixed code, which uses `ALL_TOPICS`; the first C20 missed all
  three table-default forms on owner, patron and waiter `origin/main` (reviewer P2 ×2).*
  **A trigger that picks out ids by a pattern ships with an id-format census** (2026-12-18, Avi;
  `checklist-trigger-narrower-than-rule`, recurring; reviewer PROMOTE of the 2026-12-14.1 round). When a new or
  changed trigger selects ids by a pattern — canary step ids (`{ id: '<prefix>-NN-…'`, `test('<prefix>-NN`),
  canary names, schedule keys, testids, table numbers, deploy or stack ids, migration or route names — the builder
  runs, on `origin/<default>` of each repo the rule targets, a LOOSE `grep -c` that counts every id of that kind
  whatever its format (for step ids: `grep -cE "\{ *id: *'[^']+'" src/config.ts`) and the trigger's OWN pattern
  as a `grep -c` on the same input, and records both in the commit message, written
  `id census: loose <N> / trigger <M> on <repo> <sha>` at the start of a line (one line per repo and input; only
  that line counts: a quote of an older census in prose, such as "loose count 1720 = trigger count 1720", does
  not). When the counts differ, the message lists the ids the trigger drops (`diff` of the two
  sorted `grep -o` lists) and either widens the pattern until they match or says, per dropped format, why the rule
  need not reach it. A trigger written from the ids in front of its author silently skips the formats the author
  never saw, and the rule then reports "clean" for exactly those ids. No census for such a trigger, or counts that
  differ with no list or reason ⇒ **P2**. The ids include commit shas and pipeline execution ids picked out of
  commit messages (`(core|patron) [0-9a-f]{7,40}`), testids picked out of source (`data-testid=…`, `testId=`),
  canary names and schedule keys (`cnry-<key>`, `canaryKey`) and table numbers (`TABLE_NUMBER`). **Trigger:**
  `git diff <base>..HEAD -- .claude/review/checklist.md | grep -cE "^\+.*(\[\^?[0-9A-Za-z_-]+\][*+]?\{[0-9,]+\}|\[0-9a-f|-NN|\{ *id:|id: \*|(grep|re\.[a-z]+\().*([tT]est-?[iI]d|accessibilityIdentifier|cnry-|canaryKey|TABLE_NUMBER|tableNumber))"`
  — non-zero, then
  `git log --format=%B <base>..HEAD | grep -cE '^ *id census: loose [0-9]+ */ *trigger [0-9]+ on [a-z][a-z0-9-]* [0-9a-f]{7,40}'`
  — 0 is the finding. The first count also fires on a rule that only quotes an id pattern in prose, on a
  fixed-width or name class that is not an id (a `[0-9]{4}` year, A15's `[A-Z0-9_]{2,}` code names, G20's
  file-extension class) and on a testid grep whose id is filled in by hand (`'<testid>'`, as in C8, C22, G6);
  read those and pass them. *Why: the 2026-12-14.1 E21
  loop, as first written, pulled step ids with the manifest pattern `'[a-z0-9_]+-[0-9]{2}-[a-z0-9-]+'`. On canary
  `origin/main` (8f12f12c) that pattern counts 1927 of the 1951 manifest ids: letter-suffixed `mkor-02b`,
  `ns-09a/b/c` and the hyphenated prefixes `sp-3ov-*`, `sp-aa-*`, `sp-ov-*`, `sp-tp-*` (24 ids) never print, so a
  diff touching them always passed E21 (reviewer P3, `checklist-trigger-narrower-than-rule`, recurring). Round 2
  widened the pattern and recorded "loose count 1720 = trigger count 1720" (canary 482865ae); the same pattern
  counts 1951 / 1951 on 8f12f12c. The reviewer of that sync asked for the census on every such trigger. The
  2026-12-18.2 trigger itself counted only `[0-9]{…}`, `-NN` and `id: *`: it gave 0 on D10's testid and
  canary-sha triggers (canary e788577) and missed 14 of the 24 rules in this file whose trigger picks ids, and
  its second count took quoted history ("loose count 1720 = trigger count 1720", four times in its own message)
  for a census (reviewer P3 ×2, 2026-12-18.2). Census of the widened trigger in the 2026-12-18.5 gate commit.*
  **A trigger that picks out a KIND of rule is run over the current checklist and shown to hit every rule of
  that kind** (2026-12-18, Avi; `checklist-trigger-narrower-than-rule`, recurring; reviewer PROMOTE of the
  2026-12-18.2 round). When a new or changed trigger reads `checklist.md` to find rules of a kind (rules whose
  trigger picks ids by a pattern, asks whether an object exists, reads prose, names several file formats, and so
  on), the builder runs it over the CURRENT `checklist.md` on qrate-canary's `origin/main`, with every line fed in
  as an added line and tagged with its rule id:
  `git show origin/main:.claude/review/checklist.md | awk '/^(#|- )/{id=""} match($0,/^- \*\*[A-G][0-9]+[a-z]? /){id=substr($0,5,RLENGTH-5)} id!=""{print "+" $0 "\t#" id}' | grep -E '<the trigger pattern>' | sed 's/.*#//' | sort -u`
  (it prints the ids of the rules the trigger hits). The builder also reads the checklist for every rule of that
  kind, and records in the commit message, per trigger, a line written
  `kind census: <kind> <H> / <N> on <repo> <sha>` (<N> = the rules of that kind found by reading, <H> = how many
  of them the trigger hits), then each rule of the kind it misses as `skip <id>: <why>`, and the ids it hits that
  are not of the kind. A trigger that misses an existing rule of its own kind with no named reason ⇒ **P2**: it
  reports "nothing of this kind here" for the very shapes it was written to catch. **Trigger:**
  `git diff <base>..HEAD -- .claude/review/checklist.md | grep -cE "^\+[^+].*[:/ '\"]\.claude/review/checklist\.md"`
  — non-zero, then
  `git log --format=%B <base>..HEAD | grep -cE '^ *kind census: .+ [0-9]+ */ *[0-9]+ on [a-z][a-z0-9-]* [0-9a-f]{7,40}'`
  — 0 is the finding. *Why: the 2026-12-18.2 id-census trigger (canary 6011290) was written from the step-id
  and ARN patterns in front of its author and never run over the checklist, so it missed D10 and 13 other
  id-picking rules (above). Dry-run in the 2026-12-18.5 gate commit message. Its first part then counted
  only `-- <path>` and quoted forms, so `git show HEAD:.claude/review/checklist.md` slipped past; widened
  2026-12-19.1 to any `:`, `/`, space or quote before the path, skipping the `+++ b/…` diff header
  (reviewer P3 of the 2026-12-18.5 round).*
  **A trigger that asks whether an object exists is dry-run in a FRESH clone of origin** (2026-12-17, Avi;
  `g16-dry-run-workspace-only-objects`; from the 2026-12-13.3 round 2). When a new or changed trigger relies on
  `git cat-file`, `merge-base`, `--is-ancestor`, `--contains`, `rev-parse --verify` or on whether a sha exists,
  its G16 dry-run (hit AND control) runs in a fresh clone made FROM THE GITHUB REMOTE into the scratchpad
  (`git clone --filter=blob:none git@github.com:QRateCore/<repo>.git <scratch>/<repo>`, or `--no-local` /
  `--bare` from that URL), not only in the workspace checkout or a worktree of it, and not in a `--shared` /
  `--local` clone of one. Workspace checkouts hold local-only shas left by rebases, amends and other sessions'
  worktrees, so `cat-file -e` succeeds and the check passes there when it would fail for a reviewer on a fresh
  clone (or the reverse: an exemption that fires only on a fresh clone goes unseen). The commit message
  records the clone command (with the github.com URL) and each result there; where the workspace answer
  differs, it records both. Missing ⇒ **P2**. **Trigger:**
  `git diff <base>..HEAD -- .claude/review/checklist.md | grep -cE '^\+.*(cat-file|merge-base|is-ancestor|--contains|rev-parse --verify)'`
  — non-zero, then
  `git log --format=%B <base>..HEAD | tr '\n' ' ' | grep -oiE 'git( -C [^ ]+)? clone( +-[^ ]+)* +(git@github\.com:|(https://)?github\.com/)(QRateCore|qrate-builder)/' | wc -l`
  — 0 is the finding. Prose such as "fresh clone" or "fresh blob:none SSH clones" without the command does not
  count: it says what a fresh clone would do, not that the dry-run ran in one. *Why: the 2026-12-13.3 round-1
  diff gave D2 D20's `cat-file -e` reject exemption; its dry-run ran against the workspace checkouts, where core still holds
  the local-only 01706c05 (patron a95e77f6's dependency; core landed it as a7e25161), so the exemption looked
  harmless. In a fresh clone of core origin the D2 motivating deps bd035efe, 3ae052d6 and 01706c05 are all
  rejected, so the trigger dropped exactly the local-only dependency it must BLOCK (reviewer P2,
  `checklist-rule-trigger-misses-motivating-case`, recurring). Related: `stale-commit-message-after-rebase`
  and `ephemeral-evidence-pointer` (A11), where local-only shas were cited as evidence. Dry-run on canary
  7f64cd9b (2026-12-13.2, added D20's `merge-base --is-ancestor` trigger, dry-run in the workspace): count 3,
  clone commands 0 (hit).*
  **Every term a rule's prose lists as covered is in its trigger, or the prose says "read by hand"** (2026-12-18,
  Avi YES 2026-12-18; `checklist-trigger-narrower-than-rule`, recurring; reviewer PROMOTE of the 2026-12-18.4 round).
  When a new or changed rule lists what it covers — words ("today", "tomorrow"), status codes, syntaxes, file
  formats, languages, routes — every listed term either occurs in the rule's trigger pattern or is followed in the
  prose, in the same sentence, by "read by hand". The commit message records, per listed term, a hit or a
  `known-good:` line (G16 above, G20 for formats). A listed term the trigger cannot see and the prose does not hand
  to the reader ⇒ **P3** (the rule reports clean for exactly the case it names; **P2** when the term is on a money,
  safety or allergen path). **Trigger** (python; it lists, per changed rule or bold sub-paragraph that has its own
  trigger, each item of a parenthesised list of 3+ items, 2+ of them quoted or backticked, none of whose words
  occurs in the backticked trigger code — `[Tt]`-style classes and backslashes folded; the whole rule is read, not
  only its changed lines —
  and that is not followed by "by hand" in the same sentence ("read by hand", "read those by hand" and the other
  spellings in the checklist all count); a parenthesis holding a date, the rule's header, is skipped):
  `python3 - <base> HEAD <<'EOF'`
  `import re,subprocess as s,sys`
  `b,h=sys.argv[1:3]; g=lambda *a: s.run(['git',*a],capture_output=True,text=True,errors='replace').stdout`
  `L=g('show',f'{h}:.claude/review/checklist.md').split('\n'); ch=set(); n=0`
  `for l in g('diff','-U0',f'{b}..{h}','--','.claude/review/checklist.md').split('\n'):`
  `  m=re.match(r'@@ -\S+ \+(\d+)(?:,(\d+))?',l)`
  `  if m: n=int(m[1]); ch.add(n if m[2]!='0' else n+1); continue`
  `  if l.startswith('+') and not l.startswith('+++'): ch.add(n); n+=1`
  `U=[];rid=None`
  `for i,l in enumerate(L,1):`
  `  m=re.match(r'^- \*\*([A-G][0-9]+[a-z]?) ',l)`
  `  if m: rid=m[1]; U.append([rid,i,[]])`
  `  elif re.match(r'^(#|- )',l): rid=None`
  `  elif rid and re.match(r'^  \*\*(?!Trigger)[A-Z][a-z]',l): U.append([rid,i,[]])`
  `  if rid and U: U[-1][2].append(l)`
  `for r,a,ls in U:`
  `  if not ch & set(range(a,a+len(ls))): continue`
  `  t='\n'.join(ls); k=re.search(r'\*\*Trigger',t)`
  `  if not k: continue`
  `  pro=re.sub(r'\s+',' ',t[:k.start()])`
  `  trg=re.sub(r'\[([A-Za-z])([A-Za-z])\]',r'\2',re.sub(r'\\','',' '.join(re.findall(r'`([^`]+)`',t[k.start():])))).lower()`
  `  for en in re.finditer(r'\(([^()]{3,200})\)',pro):`
  `    if re.search(r'\b20[0-9][0-9]-[0-9][0-9]-[0-9][0-9]\b',en[1]): continue`
  `    items=[x.strip() for x in re.split(r',|;| / | or ',en[1]) if x.strip()]`
  `    if len(items)<3 or sum(bool(re.match(r'^["`]',x)) for x in items)<2: continue`
  `    if re.match(r'[^.]*by hand',pro[en.end():en.end()+120]): continue`
  `    for it in items:`
  `      if 'by hand' in it: continue`
  `      W=[w.lower() for w in re.findall(r'[A-Za-z][A-Za-z0-9_]{2,}',it) if w.lower() not in ('the','and','any','all','for','with','name','names')]`
  `      if W and not any(w in trg for w in W): print(f'{r}: "{it}" (from: ({en[1][:70]})) is not in the trigger and not marked read by hand')`
  `EOF`
  — each printed item is READ: an item the rule says its trigger catches is the finding; an item that only
  describes context (example routes, commands, doc names) is not, and the reviewer says which per item. A list
  written without parentheses, or with fewer than two quoted items, is read by hand. *Why: 2026-12-18.4's C23
  listed "a weekday" among the date words it covers, but its grep matched only today / tomorrow / tonight /
  yesterday, so an unpinned `toHaveText('Monday, 12:30 pm')` printed nothing (reviewer P3); in the same round A15's
  quiet exemption accepted any ONE of the status codes the rule lists (reviewer P3). Dry-run in the 2026-12-18.6
  gate commit message.*
  **A name pattern in a trigger that reads prose is word-anchored and stays quiet on a decoy** (2026-12-19, Avi YES
  2026-12-18; `checklist-trigger-false-positive`, recurring; the deferred D30 P3 of the 2026-12-18.1 round). When a new
  or changed trigger reads prose (a commit message, a brief, a doc, a comment or spec header) and decides by whether a
  NAME occurs in it (an entry point, surface, app, venue or step word), each single-word name alternative in its
  regex is anchored at its start: `\b`; `(?-i:(?<![a-z])|(?=[A-Z]))` (no lowercase letter before it, or it starts a
  camelCase hump) where code names such as `KarSommelier` or `diner_cocktail_…` must still match; `(?<![\w-])` where the
  name also occurs inside a hyphenated repo or file name. The builder also runs the trigger on a DECOY, an input that holds the common words and
  names that embed each alternative and none of the names themselves: "message" for `sage`, "dev pipeline" and "dev
  CodePipeline run", the repo names `qrate-online-webapp`, `qrate-drinks-webapp` and `qrate-wine-webapp`, "dishes /
  drinks / options". The decoy must stay quiet, and the commit message records it per trigger on a line that starts
  `decoy: <input> -> <result>`. An unanchored name the trigger prints, a missing decoy line or a decoy that hits ⇒
  **P3**; **P2** when the rule the trigger serves is a P1 rule, as D30 is, since a name the decoy satisfies lets a
  missing entry point pass. **Trigger** (python; for each changed rule or bold sub-paragraph whose backticked trigger
  reads prose (it names a commit message, a brief, `docs/`, a `.md` file, comments, headers or `expect(` messages), it prints each top-level single-word alternative of its regex literals that has no anchor; it skips
  literals that match diff lines, which start `^[+-]` or `^\+`, and path literals, which end in `$` or name a `.py`,
  `.ts`, `.md` or `.json` file):
  `python3 - <base> HEAD <<'EOF'`
  `import re,subprocess as s,sys`
  `b,h=sys.argv[1:3]; g=lambda *a: s.run(['git',*a],capture_output=True,text=True,errors='replace').stdout`
  `L=g('show',f'{h}:.claude/review/checklist.md').split('\n'); ch=set(); n=0`
  `for l in g('diff','-U0',f'{b}..{h}','--','.claude/review/checklist.md').split('\n'):`
  `  m=re.match(r'@@ -\S+ \+(\d+)(?:,(\d+))?',l)`
  `  if m: n=int(m[1]); ch.add(n if m[2]!='0' else n+1); continue`
  `  if l.startswith('+') and not l.startswith('+++'): ch.add(n); n+=1`
  `U=[];rid=None`
  `for i,l in enumerate(L,1):`
  `  m=re.match(r'^- \*\*([A-G][0-9]+[a-z]?) ',l)`
  `  if m: rid=m[1]; U.append([rid,i,[]])`
  `  elif re.match(r'^(#|- )',l): rid=None`
  `  elif rid and re.match(r'^  \*\*(?!Trigger)[A-Z][a-z]',l): U.append([rid,i,[]])`
  `  if rid and U: U[-1][2].append(l)`
  `P=r"git log[^`]*%B|sys\.argv\[3\]|<brief|brief.?file|docs/|\.md\b|comment|header|expect"`
  `for r,a,ls in U:`
  `  if not ch & set(range(a,a+len(ls))): continue`
  `  t='\n'.join(ls); k=re.search(r'\*\*Trigger',t)`
  `  if not k: continue`
  `  code=' '.join(re.findall(r'`([^`]+)`',t[k.start():]))`
  `  if not re.search(P,code): continue`
  `  for lit in re.findall(r"""r'((?:[^'\\]|\\.)*)'|-[a-zA-Z]*E[a-zA-Z]* +'([^']*)'|-[a-zA-Z]*E[a-zA-Z]* +"([^"]*)\"""",code):`
  `    lit=next(x for x in lit if x)`
  `    if re.match(r'\^(\[\+-\]|\\\+|-|\[-\+\])',lit) or re.search(r'\$$|\\\.(py|tsx?|md|json)',lit): continue`
  `    def alts(x):`
  `      out,d,cur,i=[],0,'',0`
  `      while i<len(x):`
  `        c=x[i]`
  `        if c=='\\': cur+=x[i:i+2]; i+=2; continue`
  `        d+=(c=='(')-(c==')')`
  `        if c=='|' and d==0: out.append(cur); cur=''`
  `        else: cur+=c`
  `        i+=1`
  `      return out+[cur]`
  `    def scan(x):`
  `      for a in alts(x):`
  `        a=re.sub(r'^\(\?[a-zA-Z-]*:|^\(\?[a-z]+\)','(',a)`
  `        if a.startswith('(') and not a.startswith('(?<'):`
  `          j,d=0,0`
  `          for j,c in enumerate(a):`
  `            d+=(c=='(')-(c==')')`
  `            if d==0: break`
  `          if a[j+1:] in ('','?'): scan(a[1:j])`
  `          continue`
  `        if re.fullmatch(r'[a-z][a-z0-9]{2,}(?:(?: \?|\.\?)[a-z0-9]+)*',a): print(f'{r}: unanchored name "{a}" in {lit[:70]}')`
  `    scan(lit)`
  `EOF`
  — each printed name is anchored, or the reviewer is told why embedding cannot matter there; then
  `git log --format=%B <base>..HEAD | grep -cE '^ *decoy: .+ -> '`
  — 0 is the finding when a changed rule's trigger reads prose. *Why: 2026-12-18.1's D30 decided that a comparison
  paragraph names an entry point with `\bonline` and `drinks`, so a paragraph that only mentions `qrate-online-webapp`
  or `qrate-drinks-webapp`, or says "dishes / drinks / options newly hidden" (the wording D30 asks for), counted as
  naming those entry points; its real-menu test `(?-i:dev [A-Z][a-z])` took "dev CodePipeline" for a dev restaurant
  (reviewer P3, deferred). 2026-12-19.2 anchors every D30 name, ties the drinks and online names to their app words
  and stops the real-menu test accepting a pipeline. Dry-run in the 2026-12-19.2 gate commit message.*
- **G17 A gate-sync commit carries ONLY gate files** (2026-12-03, Avi; `gate-pycache-committed`,
  `gate-pycache-not-ignored`). Applies to any diff that changes `GATE_VERSION` or is a gate sync, in the
  origin repo and in every repo the sync reaches. Allowed paths are exactly the files `sync_gate.py`
  manages (its `FILES` list: `.claude/review/{qrate_review.py,sync_gate.py,checklist.md,test_gate.sh}`,
  `.claude/agents/qrate-reviewer.md`, `.claude/rules/qrate-code-review-gate.md`), `.claude/settings.json`
  (only the two `qrate_review.py` hook entries may change) and `.gitignore` (only lines ADDED by
  `sync_gate.py`: its un-ignore block and `.claude/review/__pycache__/`; nothing removed). Trigger, per
  repo: `git diff --name-only <base>..HEAD | grep -vxE '\.claude/(review/(qrate_review\.py|sync_gate\.py|checklist\.md|test_gate\.sh)|agents/qrate-reviewer\.md|rules/qrate-code-review-gate\.md|settings\.json)|\.gitignore'`
  — any output line is a finding, plus any `^-` line in `git diff <base>..HEAD -- .gitignore`. Any other
  path (a stray `.claude/review/__pycache__/*.pyc`, a scratch file, an app file riding along) ⇒ **P1**: the
  builder drops it from the commit and re-reviews; app changes ship in their own reviewed commit.
  `sync_gate.py` appends `.claude/review/__pycache__/` to every target's `.gitignore` (idempotent), so the
  gate's own bytecode cannot be swept up by `git add -A`. *Why: the 2026-12-03.1 (C13) waiter gate commit
  `063d8d7` (later amended to the pushed `9d8604b`) added a tracked 72 KB
  `.claude/review/__pycache__/qrate_review.cpython-311.pyc`, and ~15 repos had no ignore for it.*
- **G18 A gate sync that moves a repo up more than one `GATE_VERSION` names every skipped version and its
  rules** (2026-12-11, Avi; `gate-sync-skipped-versions-unnamed`, recurring — third time, D15/E10/E11). In
  every repo a gate sync reaches, if the repo's old `GATE_VERSION` is not the version just below the new one,
  the commit message names EACH version in between and the rule ids it added (e.g. "catch-up: also lands
  2026-12-09.1 (D15, E10, E11)"), so the repo's history says which rules it gained. Unnamed skipped version ⇒
  **P1** (a message amend before push; it cannot be fixed after). **Trigger:** per repo, old and new from
  `git diff <base>..HEAD -- .claude/review/qrate_review.py | grep -E '^[-+]GATE_VERSION'`; the full version
  list from qrate-canary, which carries every version:
  `git -C <qrate-canary> log -p --format= origin/main -- .claude/review/qrate_review.py | grep -oE '^\+GATE_VERSION = "[^"]+"' | grep -oE '[0-9]{4}-[0-9.-]+' | sort -uV`
  (plus the new one); then for each version strictly between old and new,
  `git log --format=%B <base>..HEAD | grep -cF '<version>'` — 0 is the finding. *Why: waiter c12d929
  (2026-12-08.2 → 2026-12-10.1) first went up without listing 2026-12-09.1 (fixed by amend before push), and
  the same trigger finds pushed syncs that never named theirs: owner 5f9cd319 (2026-12-03.4 → 2026-12-06.1,
  12-05.1/.2/.3 unnamed), landing 61f6d6b, customer-service 6cd7284, admin f8a8841.*
- **G19 An App-Doc behaviour change bumps `DOC_VERSION`, `DOC_UPDATED` and the CHANGELOG in the same change**
  (2026-12-12, Avi; `app-doc-version-not-bumped`, from the owner f376199d review). Any change to an owner-facing
  in-app doc's procedures, capabilities or knowledge — qrate-owner-webapp `apps/owner/src/app/owner/app-doc/manifest.ts`
  or `execution.ts`, and the same pair in any other repo that ships an `app-doc/` with a `DOC_VERSION` — must,
  in the same diff, raise `DOC_VERSION` in that `app-doc/page.tsx`, set `DOC_UPDATED` to the date of the change
  (it may already hold that date from an earlier same-day bump), and add a CHANGELOG line for the new version.
  This is broader than G9 (which fires only when a control moves): a new selector, step, intent or gating
  sentence is a behaviour change too. Any of the three missing ⇒ **P3**. Check the new number against
  `origin/main` as in G13. **Trigger:** `git diff --name-only <base>..HEAD | grep -E '(^|/)app-doc/(manifest|execution)\.ts$'`
  — for each hit's `<dir>/app-doc/page.tsx`:
  (1) `git diff <base>..HEAD -- <dir>/app-doc/page.tsx | grep -E "^\+const DOC_VERSION = '"` — no output is the
  finding; (2) `git show HEAD:<dir>/app-doc/page.tsx | grep -E "^const DOC_UPDATED = '"` must carry the
  change's date (`git log -1 --format=%cs HEAD`, ±1 day for time zone); (3)
  `git diff <base>..HEAD -- <dir>/app-doc/page.tsx | grep -E '^\+ \*   [0-9]{4}-[0-9]{2}-[0-9]{2} · v<new DOC_VERSION> · '`
  — no output is the finding. *Why: owner f376199d added the Import window's Delete (four new
  `bk-import-row-delete*` selectors, a new step, intents and gating) in `execution.ts` + `manifest.ts` with no
  `DOC_VERSION` bump or CHANGELOG line, so the manual's stamp no longer said what it described.*
- **G20 A rule's "stays quiet" controls cover every input format the rule names** (2026-12-17, Avi YES 2026-12-17;
  `checklist-trigger-wider-than-rule`, recurring; from the 2026-12-17.1 gate commit, core bb418345, fixed in
  2026-12-17.4). G16 asks for a known-good control per trigger; G20 asks that the controls, together, exercise EVERY
  input format the rule names: each file type in its pathspecs (A12: `requirements*.txt` AND `pyproject.toml` AND
  `setup.cfg` AND `package.json`), each syntax it lists in prose (SQL and ORM, `test(` and `it(`, single and double
  quotes, PEP 621 and Poetry), each language or surface it names. Every format gets at least one known-good line in
  the rule's paragraph of the commit message that names it (`known-good: <trigger> on <input in that format> -> …
  (no hit)`); a scratch input is fine where no real commit has the form. A named format with no known-good naming it
  ⇒ **P3** (the trigger can print on correct code in that format). **Trigger** (python; prints each new or changed
  rule whose pathspecs name two or more file formats and whose message paragraph, from the line of its first control
  marker on, does not name each; formats listed only in prose are read by hand):
  `python3 - <base> HEAD <<'EOF'`
  `import re,subprocess as s,sys`
  `b,h=sys.argv[1:3]; g=lambda *a: s.run(['git',*a],capture_output=True,text=True).stdout`
  `R,cur={},None`
  `for l in g('diff','-U200',f'{b}..{h}','--','.claude/review/checklist.md').split('\n'):`
  `  m=re.match(r'^[ +-]- \*\*([A-G][0-9]+[a-z]?) ',l)`
  `  if m: cur=m[1]`
  `  elif re.match(r'^[ +-]#',l): cur=None`
  `  if cur and l.startswith('+'): R[cur]=R.get(cur,'')+l[1:]+'\n'`
  `P={}`
  `for p in re.split(r'\n(?=- [A-G][0-9]+)',g('log','--format=%B',f'{b}..{h}')):`
  `  m=re.match(r'- ([A-G][0-9]+[a-z]?)',p)`
  `  if m: P[m[1]]=P.get(m[1],'')+p`
  `for r,t in sorted(R.items()):`
  `  F=sorted({x.strip('*').lower() for x in re.findall(r"'(?!:)(?:[^' ]*/)?\*?([A-Za-z0-9_.-]*\*?[A-Za-z0-9_-]*\.[a-z]{2,5})'",t)})`
  `  p=P.get(r,''); m=re.search(r'known.good|negative control|must not fire|stays? quiet|-> no output|\(no hit\)',p,re.I)`
  `  kg=p[p.rfind('\n',0,m.start())+1:].lower() if m else ''`
  `  miss=[f for f in F if (f.split('*')[0] or f.split('*')[-1]) not in kg]`
  `  if len(F)>=2 and miss: print(r,'formats',F,'missing from the known-good:',miss)`
  `EOF`
  — each printed rule is the finding; a format is "named" by its full file name (`pyproject.toml`, `setup.cfg`), the
  part before a `*` (`requirements` for `requirements*.txt`) or, for `*.ext`, its extension (`.tsx`). *Why: 2026-12-17.1 added A12 with a trigger over `requirements*.txt`, `pyproject.toml`, `setup.cfg` and
  `package.json`, but its known-good controls were a requirements file and package.json only; its filter printed the
  exact PEP 621 (`"hypothesis==6.176.0",`) and Poetry (`hypothesis = "6.176.0"`) pins it should drop (reviewer P3
  2026-12-17). Dry-run in the 2026-12-17.4 gate commit message.*
- **G21 Re-syncing a vendored snapshot greps for, and updates, the OLD snapshot sha everywhere it is cited**
  (2026-12-23, Avi YES 2026-12-19; `vendored-snapshot-stale-at-push`, from copilot 7ab45ec / 9edc114, the
  owner-API snapshot synced from core). A diff that moves a vendored snapshot's recorded source sha (the
  `-<40-hex>` / `+<40-hex>` pair in a `*.source` file such as copilot `src/spec_data/owner-api.source`) must also
  update every OTHER place that cites the old sha (test comments like "Real bundled snapshot (core e5759f4d)",
  docs, sync notes), or the message says why one stays. A stale citation tells the next reader the tests ran
  against a snapshot they did not. Any hit left ⇒ **P3**. **Trigger:** for each `*.source` file in
  `git diff --name-only <base>..HEAD`:
  `old=$(git diff <base>..HEAD -- <file> | grep -E '^-[0-9a-f]{40}( |$)' | head -1 | cut -c2-41)`, then
  `[ -n "$old" ] && git grep -n -e "${old:0:8}" HEAD -- . ':!<file>'` — any output is the finding.
  *Dry-run (G16): copilot 9edc114 tree still cites `e5759f4d` at `tests/unit/test_round2_review_fixes.py:415`
  (1 hit, the stale-citation shape); the real re-sync 7ab45ec (old `e5759f4d` → `780cf3b1`) has 0 hits, and HEAD
  has 0 hits for the current `780cf3b1`.*
