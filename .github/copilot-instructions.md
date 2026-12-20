# GitHub Copilot Instructions — riwayah-graph

Read and follow [`AGENTS.md`](../AGENTS.md) as the authoritative repository guide.

Before writing code:
1. Check [`GLOSSARY.md`](../GLOSSARY.md) so domain terms stay consistent across schema, API, ingestion, and UI.
2. Read the branch-specific reference doc under `docs/` (`architecture.md`, `data-model.md`, `graph-model.md`, `ingestion.md`, or `api-and-ui.md`) linked from `AGENTS.md`.
3. Read the relevant `.agents/skills/<skill-name>/SKILL.md` files listed in the target GitHub issue's **Recommended Skills** section.
4. Keep PostgreSQL authoritative and HydraDB derived, rebuildable, and strictly bounded on reads.
5. Run every command listed in the target issue's **Verification Steps** and confirm passing output before opening a pull request.
