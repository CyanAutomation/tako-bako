# Instructions for coding agents

## Fallow changed-code audit (advisory)

- Use the repository's supported Node version and install locked dependencies with `npm ci`.
- After staging JavaScript or TypeScript changes, run `npm run fallow:staged` before committing. Fix or explain introduced findings and report the result in the PR. Treat tooling errors as unverified, not a pass.
- Before pushing or declaring a PR complete, fetch the target branch (`git fetch origin main` for main) and run `base="$(git merge-base HEAD origin/main)" && npm run fallow:audit -- --base "$base" --gate new-only` from the repository root (substitute the actual PR target if different). The staged check alone does not cover earlier commits in the branch. Report clean, warnings, introduced findings, or execution error honestly; fix or explain introduced findings and review warnings. If the merge base or audit is unavailable, report unverified rather than a pass.
- Do not auto-fix, broaden exclusions or suppress findings to clear this audit. Preserve existing tests and checks. The PR audit is advisory.
