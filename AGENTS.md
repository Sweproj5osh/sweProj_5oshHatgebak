# Instructions for AI coding agents working in this repository

1. Read `docs/rules/ARCHITECTURE_RULES.md` in full before writing or changing anything. It binds you exactly as it binds the
   people on the team.
2. Use the Parking System Team Work Plan in `docs/team/WORK_PLAN.md` for current assignments. Older sprint task sheets and area ownership tables describe the previous plan.
3. Keep changes within the assigned work slice. Coordinate changes to shared contracts with the team.
4. Work on a descriptive feature branch and open a pull request with the scope and verification results.
5. Before you report done: `npm test` and `npm run fitness` are green. Say so with the summary lines.
6. Plain English in code, comments, commit messages and pull requests: no abbreviation without its full form first,
   no pronoun whose noun is unclear.
7. Never add a runtime dependency, name a provider as chosen, accept a timestamp from a client, or touch `audit_log`
   with an update or delete. If a task seems to need one of these, stop and ask the owner; a decision record comes
   first.

For driver changes, follow the device and server verification steps in [the mobile app guide](docs/setup/mobile-app.md).
