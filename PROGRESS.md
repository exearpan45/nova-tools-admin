# NOVA Admin sync — progress

- Source: https://nova-tools-dun.vercel.app/registry/tools.json (Nova-Tools build).
- server/novaSource.ts fetches and validates the registry. 60 s cache.
- Tools page loads on open, tab focus and every 60 s; shows last sync and errors.
- Public metadata wins. pending_patch is not applied over the registry.
- Activation stays in admin_tool_overrides; the public site reads /api/tool-overrides.

## Status

- [x] Registry fetch, validation, de-duplication.
- [x] Polling, last-sync label, retry, no duplicate in-flight request.
- [x] tsc, vite build and 17 tests pass.
- [x] Deployed in production (commit 97bca10, deploy trigger 14c51e3).
- [ ] Owner-login UI check: 158 count and activation workflow.

Static JSON means near-live (60 s), not instant.
