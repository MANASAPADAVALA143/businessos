# Gnanova Agentic Business OS — Development Pack

**Purpose:** A source-of-truth specification pack for planning, implementing, testing and reviewing Gnanova Agentic Business OS with Antigravity.

**Product principle:** Real transactions first; controlled agentic automation on top.

## Read these in order
1. `01_PRODUCT_BRIEF_AND_PRD.md`
2. `02_SCOPE_AND_RELEASE_PLAN.md`
3. `03_APP_FLOW_AND_USER_JOURNEYS.md`
4. `04_LOGICAL_DATABASE_STRUCTURE.md`
5. `05_ARCHITECTURE_AND_TECHNICAL_DESIGN.md`
6. `06_API_AND_DOMAIN_CONTRACTS.md`
7. `07_SECURITY_AND_TENANCY.md`
8. `08_AI_AGENT_GOVERNANCE.md`
9. `09_INTEGRATIONS_AND_N8N_POLICY.md`
10. `10_TEST_STRATEGY_AND_ACCEPTANCE.md`
11. `11_DELIVERY_PLAN_AND_DEFINITION_OF_DONE.md`
12. `12_ANTIGRAVITY_MASTER_INSTRUCTIONS.md`

## Critical repository rule
The source material contains two different deployment directions:
- Product Blueprint: dedicated repository and separate development database/project.
- Master Development Prompt: extend the existing Business OS, preserve its stack and existing modules, and do not create a new Supabase project.

**Resolution:** Do not guess. First inspect the actual repository, active branch, package manifests, backend, database migrations, Supabase project references, environment files, deployment configuration and existing modules. Produce an inventory and conflict report. Until the product owner resolves the repository/database boundary, do not create a repository, Supabase project, database, storage bucket, or deployment. Do not modify other Gnanova applications.

## Status labels required throughout the product
- `Implemented`: working end-to-end with backend persistence, validation, authorization, audit and tests.
- `Simulated`: intentionally mocked; never present as live.
- `Planned`: not implemented.
- `Blocked`: implementation is prevented by a dependency or approval.

## Important
The database document is a **logical target model**, not permission to run migrations. Map it to the existing schema first. Reuse existing entities and avoid duplicate ledgers, duplicate CRM/customer records, or parallel HR/finance modules.
