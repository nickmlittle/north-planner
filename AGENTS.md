# Working on North

- Start with the relevant [README](README.md) section and the tests beside the code. Document current behaviour. Keep implementation plans and review history out of project guidance.
- Keep money calculations in the domain layer. Preserve saved budgets, tick keys and deep links. Reuse shared UI controls, vocabulary and CSS tokens.
- Use the isolated browser setup in the README and synthetic data. Check layout changes on desktop (1440×900 and 2000 wide) and phone (375×812).
- Stage named paths and inspect the diff. Run `npm run check` before pushing. After adding or splitting slow tests, refresh timings with `node scripts/record-test-durations.mjs`.
- For changes authorised to land, use squash auto-merge after opening the PR. Confirm the result before reporting it merged.
