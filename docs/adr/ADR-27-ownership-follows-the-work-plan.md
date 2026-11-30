# ADR-27: Ownership follows the team work plan

**Status:** Accepted · **Date:** 2026-11-30 · **Decided by:** the team (recorded by Amina, Teammate C; ADR-24)

## Context
The Parking System Team Work Plan (`docs/team/WORK_PLAN.md`) splits the remaining work into five slices that cross the
area boundaries of the first task sheet. Amina's slice, "money in the field", includes the frequent-places read (task
B16, Karim's ticketing component) and the price-history reads (Karim's committee-prices component, which imports
nothing and so cannot host an endpoint, F1). Zeyad's slice includes the money check, which lives in Amina's module.
Karim's slice includes approvals and waivers, which live in Amina's module too. The plan itself asks for "one ADR
reassigning ownership, with the owner table in `README.md` updated in the same pull request".

## Decision
- Ownership follows the work plan: a teammate owns the code their slice names, wherever it sits in the folder tree.
  The owner tables in `README.md`, `docs/architecture/overview.md` and `docs/architecture/modules.md` keep naming the
  original area owner as the component's steward; the work plan says who changes it now.
- A change to a component outside the changer's original area is kept small and additive, named in the pull request,
  and reviewed by any other teammate (ADR-24). Two examples made under this record: `PriceList.versionsFor` in
  committee-prices and the `ticketing.frequentSites` read in ticketing.
- A read-only component that belongs to a slice but cannot live in the component it reads from (because of F1) lives in
  the slice owner's area module: `money-and-governance/price-history` serves the committee's prices to the apps.

## Alternatives rejected
- Moving code between area modules to match the plan: churn for every slice, and merge conflicts for everyone.
- Asking the original owner to make every small change: the owner is busy with their own slice; the plan was made to
  stop people waiting on each other.

## Consequences
- Easier: everyone can finish their slice without a hand-off for each small cross-area change.
- Harder: review must check that a cross-area change stays additive and names itself.

## Related
ADR-16 (five area modules), ADR-24 (the team decides), `docs/team/WORK_PLAN.md`.
