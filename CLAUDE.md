# Orbit Arena: notes for Claude

## Codex review loop

Every code change Claude makes in this repo gets reviewed by Codex before the work is called done.

1. After you change code (anything but `*.md`, `docs/` and lockfiles), run
   `node scripts/codex-review.mjs` with a Bash timeout of 1200000 ms. A round usually takes 1 to 10 minutes.
2. Exit 0 means Codex found nothing; you are done. Exit 1 prints findings: check each one against the code,
   fix the real ones, then run the script again. That is one round.
3. If you are sure a finding is wrong, re-run with `--dismiss "<finding title>: <one-line reason>"` so Codex
   is told why and does not repeat it. Don't dismiss something just to end the loop.
4. The loop stops after 5 rounds (exit 3). Then stop fixing and tell Rhett which findings are still open.
5. Exit 2 means Codex could not run here (not installed or not logged in, e.g. a cloud container). Say so
   in your reply, and rely on the PR review below.
6. Run `npm test` (and `npm run build` for app code) after the fixes, as usual.

Locally this is enforced by hooks in `.claude/settings.json`: a SessionStart hook remembers where the
session began, and a Stop hook blocks finishing while code has changed since the last clean Codex pass.
Only changes made during the session count, so Rhett's own uncommitted work is not pinned on you.
`node scripts/codex-review.mjs status` shows what would be reviewed.

### Cloud threads and pull requests

Cloud containers have no Codex login, so there the review happens on GitHub: Codex code review is
turned on for this repo and reviews each PR. After you push to a PR, wait for Codex's review, read its
comments with `gh pr view <n> --comments` and `gh api repos/lindellrhett-gif/orbit-arena/pulls/<n>/comments`,
fix the real findings, push again, and repeat (same 5-round cap). If Codex has not reviewed a PR you
opened, comment `@codex review` on it.

## Git rules

- Commit as `Rhett Lindell <lindellrhett@gmail.com>` with no Claude or AI attribution lines.
- Push only when Rhett has said to.
