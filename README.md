# MOSAIC Online

Desktop-first digital implementation of the MOSAIC multiplayer card game.

## Read Before Changing Anything

The current architecture, rules contract, protected assumptions, deployment state, and validation checklist are documented in [docs/APP_STATE.md](docs/APP_STATE.md).

Future Codex chats should read that file and run `git status --short --branch` before editing.

## Local Development

```bash
npm install
cp .env.example .env.local
npm run dev -- --port 3000
```

Open [http://localhost:3000](http://localhost:3000).

## Validation

```bash
npm test
npm run lint
npm run build
git diff --check
```

Do not deploy or mutate the paired Supabase project unless the user explicitly requests that exact operation.
