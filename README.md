# Gnanova Agentic Business OS (Trading & Distribution MVP)

> **Client / handover guide:** see **[PROJECT.md](./PROJECT.md)** — what the product is, who can do what (7 roles), O2C/P2P flows, n8n WF01–WF06, dataflow, and demo script.

Multi-tenant, enterprise business operating system with dual-mode backend connectivity:
- **Mode 1 — Live Backend Mode:** Automatically active when `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set in `.env`. Connects to Supabase Auth, RLS tables, Private Storage (`gnanova-documents`), 8 Atomic RPCs (`rpc_*`), and n8n Cloud webhooks (`WF02`, `WF03`, `WF05`, `WF06`).
- **Mode 2 — Local Stateful Demo Engine:** Automatically active when `.env` is empty. Backed by `localStorage` with the complete seeded **Aster Trading & Distribution Pvt Ltd** dataset and client-side implementations of all 8 atomic RPCs, database integrity triggers (Maker-Checker SoD, double-entry journal balance, negative stock prevention), and AI HITL review workflows.

## Quick Start
```bash
npm install
npm run dev
```

## Build & Type Check
```bash
npm run build
```
