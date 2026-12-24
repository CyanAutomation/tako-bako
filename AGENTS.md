# Instructions for coding agents

## Fallow changed-code audit (advisory)

- Use the repository's supported Node version and install locked dependencies with `npm ci`.
- After staging JavaScript or TypeScript changes, run `npm run fallow:staged` before committing. Fix or explain introduced findings and report the result in the PR. Treat tooling errors as unverified, not a pass.
- Before pushing or declaring a PR complete, set `TARGET_BRANCH` to the actual PR target branch (for example, `main`) and run `test -n "${TARGET_BRANCH:-}" && git fetch --no-tags origin "refs/heads/$TARGET_BRANCH" && base="$(git merge-base HEAD FETCH_HEAD)" && npm run fallow:audit -- --base "$base" --gate new-only` from the repository root. This must use the successfully fetched target branch; the staged check alone does not cover earlier commits in the branch. Report clean, warnings, introduced findings, or execution error honestly; fix or explain introduced findings and review warnings. If the target branch, merge base, or audit is unavailable, report unverified rather than a pass.
- Fallow is pinned exactly to 3.59.1 in the npm lockfile. CI retains a 7-day validated, bounded report with exact comparison revisions. Valid findings remain advisory; tool, installation, comparison, malformed/degraded analysis, and artifact failures are CI errors. Open the report and address or explain new/worsened findings without weakening coverage.
- Do not auto-fix, broaden exclusions or suppress findings to clear this audit. Preserve existing tests and checks. The PR audit is advisory.
