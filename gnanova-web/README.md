# Gnanova Agentic Business OS — Web Frontend

Modern component-based enterprise SaaS frontend built with React 18, TypeScript (strict), Vite, Tailwind CSS, shadcn/ui-style primitives, Lucide React, React Router v6, TanStack Query v5, React Hook Form, Zod, and Recharts.

## Quick Start (Windows PowerShell)
```powershell
npm install
npm run dev
```

## Build & Typecheck
```powershell
npm run typecheck
npm run build
```

## Architecture
- `src/styles/`: Semantic light/dark CSS design tokens (`tokens.css`) and base styles.
- `src/types/`: Strict TypeScript domain interfaces and API response envelopes.
- `src/data/`: Relational synthetic demo dataset (`Aster Trading & Distribution Pvt Ltd`).
- `src/services/`: Typed adapter layer (`apiClient.ts` + domain services) decoupled from UI.
- `src/schemas/`: Zod validation schemas for React Hook Form mutations.
- `src/hooks/`: Workspace context + TanStack Query server-state hooks.
- `src/components/`: Reusable `ui/`, `shared/`, and `layout/` shell components.
- `src/features/`: Lazy-loaded feature pages across Overview, Sales & CRM, Procurement, Inventory, Finance, People/HR, Intelligence, Approvals, Documents/Workflows, and Administration.
