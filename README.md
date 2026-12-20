# Gnanova Agentic Business OS

Trading and distribution workspace with React, FastAPI, Supabase, and human-reviewed AI assistants.

## Folders

- `gnanova-web` — React frontend
- `gnanova-api` — FastAPI backend
- `database` — schema, RLS, and seed SQL

## Local setup

1. Copy `gnanova-api/.env.example` to `gnanova-api/.env` and fill in your own keys.
2. Copy `gnanova-web/.env.example` to `gnanova-web/.env` and fill in your own keys.
3. Apply the SQL files in `database/` to your Supabase project.
4. Start the API from `gnanova-api`.
5. Start the web app from `gnanova-web`.

Do not commit `.env` files. Use the example files only.

See [CLIENT_GUIDE.md](./CLIENT_GUIDE.md) for the client walkthrough and [SELF_TEST.md](./SELF_TEST.md) for local checks.
