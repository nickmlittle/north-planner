# Working on North

- Start with the [README](README.md) for routes, architecture and commands. For a financial change, read the matching section of the [financial rules](docs/financial-rules.md) and the tests beside the domain module. Update the relevant guide in the same PR as a behaviour change. Describe current behaviour and raise conflicting requirements with the owner.
- Keep financial calculations in the domain layer. Reuse its projections across screens. Preserve readable older documents, saved ticks and deep links when changing models or navigation.
- Reuse shared UI controls and semantic tokens. Check copy against the vocabulary test. For layout changes, check 1440×900 and 375×812 with the synthetic household. Use wheel scrolling in the desktop content region to catch clipping.
- Use the README's isolated browser setup for checks. Keep real exports, household figures, credentials and local work plans out of commits. Stage named paths and inspect the staged diff.
- Run `npm run check` before pushing. Re-record shard timings with `node scripts/record-test-durations.mjs` after adding or splitting slow tests.
- For changes authorised to land, enable squash auto-merge after opening the PR. Check its state and diagnose failed CI before reporting it merged. Leave review-only requests open.
