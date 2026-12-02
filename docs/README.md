# Documents

Every document of the project lives in this folder (ADR-17). Three files stay at the repository root because tools load
them from there: `README.md`, `AGENTS.md` and `CLAUDE.md`; GitHub loads `.github/pull_request_template.md` from its own
folder. A pull request that changes code updates the documents that describe it.

| Folder | What it holds |
|---|---|
| [rules/](rules/ARCHITECTURE_RULES.md) | The binding rules, with their reasons |
| [architecture/](architecture/overview.md) | The overview and folder map, the modules and their owners, the controller pattern, the REST route catalogue, the fitness functions, [the scheduler and its jobs](architecture/jobs.md) and [the app's design kit](architecture/app-design.md) |
| [setup/](setup/database.md) | Setting up the database, HTTPS and the [mobile app and driver testing guide](setup/mobile-app.md) |
| [adr/](adr/README.md) | The Architecture Decision Records (ADRs), one file each, with their index |
| [team/](team/) | Open questions and test reports |
| [archive/](archive/) | Historical [sprint task sheet](archive/TEAM_TASKS.md) and [restructure plan](archive/RESTRUCTURE_PLAN.md) |
| [demo/](demo/DEMO.md) | How to run and present the demo scripts in `demo/` |
| [pdf/](pdf/) | The component diagrams |
