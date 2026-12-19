# QRate Code Review Gate — Every Push Is Independently Reviewed

**Policy (set by Avi on 2026-11-08), for every QRate repo:** every change pushed to a repo whose `origin` is
`github.com/QRateCore/*` or `qrate-builder/*` must first pass the **`qrate-reviewer`** subagent. A push
to `main` starts that repo's CodePipeline, so this review is the gate in front of the deploy. We work
straight on `main` with no PRs, so this review stands in for PR review.

It is **enforced by hooks that ship inside every repo**. Agents don't have to remember it:
- `.claude/settings.json` has a `PreToolUse` hook that blocks any `git push` whose diff has no PASS
  verdict.
- A `SubagentStop` hook records the reviewer's verdict as a marker under `.git/` (in the
  `qrate-review` dir). Only that hook is meant to write markers. Tool calls that name the directory
  literally are denied. That guard stops accidents, not a determined agent, which is why the rule
  below forbids touching it.
- Pushes the gate can't resolve statically fail closed: a directory taken from a loop variable,
  `$(...)` or backticks, or `--all`/`--mirror`. Push each repo with a literal path.
- Gate: `.claude/review/qrate_review.py`. Reviewer: `.claude/agents/qrate-reviewer.md`. Living
  checklist: `.claude/review/checklist.md`. Logs are per user, in
  `${CLAUDE_CONFIG_DIR:-~/.claude}/qrate-review-logs/`.
- The hooks need `python3` on `PATH` and `git`.
- Force pushes (`--force`, `-f`, `--force-with-lease`, `+refspec`) and GitHub-side code changes (`gh pr merge`,
  `gh api` writes to contents/refs/merges, graphql ref/commit/merge mutations) are denied too. The GitHub-side
  deny applies to **every** repo, not just QRate ones: the target repo can't be resolved reliably from a shell
  command. A genuine non-QRate merge needs the logged bypass and the user's OK.
  gh aliases are expanded when run (multi-word names, `$N` placeholders, trailing args) and the result is
  re-checked; shell (`!`) aliases are denied when run. Setting an alias is denied when its expansion is a
  merge, an `api` call, a shell alias, `--shell`, from stdin (`-`) or an `alias import`. `gh` inside
  `$(…)` or backticks is checked like any other command.
  **Out of scope** (this gate stops accidents and agents following the rules, not a deliberate attacker):
  raw HTTP clients such as `curl … $(gh auth token)`, other interpreters (`python3 -c 'os.system(…)'`),
  `ssh`, and writes made outside this machine.
- On Avi's Mac a **machine layer** (`~/.claude/qrate-review-machine/`) adds a git `pre-push` hook to every
  QRate clone, so terminal, IDE and script pushes are gated as well. Agents must not touch it, the
  clones' git hooks dirs, `core.hooksPath` or `init.templateDir`, and must not use `--no-verify`.

## The loop (builder agent)

1. Finish the change and run the repo's **FULL** test suite + typecheck (the same commands its pipeline
   CI stage runs), not just the files you touched. **Commit everything.** Uncommitted work is not reviewed.
   **The reviewer only PASSes a fully green repo** (checklist A6, 2026-11-12): any red unit test, typecheck
   error or red latest E2E-Dev run is a P1 BLOCK even if your diff did not cause it. The exceptions: your
   diff is the fix for those reds and leaves the suite strictly greener, or (E2E only) you show the reds are
   being fixed in an in-flight change and your diff touches none of those specs' surfaces. Any E2E spec you
   add or edit must have actually RUN green (a dev run or local Playwright output, not `--list`).
2. Launch the reviewer: Agent tool, `subagent_type: "qrate-reviewer"`. Brief it with:
   - the repo path(s). Batch a multi-repo change into ONE review so cross-repo contracts are checked.
   - the intent, in 1–3 sentences.
   - what you tested, with the exact commands and the HEAD sha they ran at, including the full-suite
     summary line (`N passed / M failed`) and, for E2E specs you touched, the run that executed them.
     It will verify these, not take them on faith.
   - anything deliberately out of scope.
   - for a diet / allergen filter change: the before/after comparison on REAL dev menus for EVERY entry point the
     diff touches, with newly hidden / newly shown counts per entry point (checklist D30). It is a required brief
     item: a brief without it, or missing a touched entry point, is a P1 BLOCK (D31).
   Do **not** hand it your reasoning or conclusions. Its value is reading the code cold.
3. **PASS:** the push unlocks. Run the normal protocol: `git fetch origin && git rebase origin/main &&
   git push origin main`. Rebasing usually keeps the PASS: the key is a hash of the diff with 3
   lines of context and without line numbers. It changes, and a new review is needed, if the diff
   changes at all: an edit, a re-indent, a moved line, a conflict resolution, or an upstream change
   within 3 lines of yours.
4. **BLOCK:** fix each P0/P1, or rebut it with evidence (a command and its output) in the next brief.
   Then commit and re-review. Never argue a finding away without evidence.
5. **Report to the user** in your final message, every time: the verdict, any P2/P3 you deferred, the
   reviewer's "Challenge to the builder" questions with your answers, and any PROMOTE suggestions.

## Rules

- **Never bypass to save time.** `QRATE_REVIEW_BYPASS="<reason>" git push …` exists only for genuine
  incidents, and only with the user's explicit OK in this conversation. Every bypass is logged and
  must be mentioned to the user.
- **Never touch the marker directory**, the gate script, or the hook entries in settings to get a push
  through. If the gate itself is wrong, stop and tell the user.
- **Don't game the review** by splitting a risky change into small pushes or by writing a narrow brief.
  The reviewer reads the whole diff since upstream anyway.
- **Build good practices from the findings.** When the reviewer marks a finding `recurring` and proposes
  a PROMOTE, ask the user. With their OK, add it as a numbered check in `.claude/review/checklist.md`
  and propagate it (below).

## Changing the gate itself (keep every repo identical)

The gate files are **identical in every QRate repo**. To change any of them:
1. Edit the files in one repo, and bump `GATE_VERSION` in `qrate_review.py` above every repo's remote
   copy (checklist G15).
2. Dry-run every new or changed checklist rule on the commit that motivated it and record the command,
   sha and hit in the commit message (checklist G16). A trigger that picks out ids by a pattern (step ids,
   canary names) also records an id-format census: a loose `grep -c` beside the trigger's own `grep -c` on
   `origin/main`, written `id census: loose <N> / trigger <M> on <repo> <sha>` at the start of a line. A
   trigger that finds a KIND of rule in `checklist.md` is run over the current checklist, and the message
   records `kind census: <kind> <H> / <N> on <repo> <sha>` plus each rule of that kind it misses and why.
3. List each repo's health (latest dev pipeline run and E2E-Dev) and leave red repos out, or fix them
   first (checklist A6, gate-only syncs).
4. Run `python3 .claude/review/sync_gate.py --from . --to <dir containing all the repo checkouts>`.
   It copies the gate files into every sibling QRate repo and merges the hooks into each
   `.claude/settings.json`. It refuses to overwrite a newer `GATE_VERSION`. It also appends
   `.claude/review/__pycache__/` to each repo's `.gitignore` when that line is missing.
5. Commit in each repo. Check `git status` first: the commit holds ONLY gate files, the hook merge and
   the `.gitignore` lines sync_gate added; anything else, including a stray `.pyc`, is out (checklist
   G17). Each of those commits goes through the gate like any other change.

Pushes made by hand in a terminal outside Claude Code are not gated.
