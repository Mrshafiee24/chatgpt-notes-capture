# Contributing

Use the `chatgpt-notes-capture/` directory as the canonical extension source. Keep changes scoped to a single milestone or defect. Update the changelog and tests when behavior changes.

Before a commit, run the checks in the root README and review `git status`, `git diff` and `git diff --cached`. Never stage local browser profiles, private conversation data, generated screenshots or extracted release copies. Review additions to `.gitignore` carefully because it uses an explicit allowlist.

Use concise Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`). Record evidence and limitations in the commit or pull request description. Browser-dependent changes require manual or automated Chrome verification before being declared verified.

Do not add external services, remote script execution, credential access, or broader extension permissions without a documented technical need and review.
