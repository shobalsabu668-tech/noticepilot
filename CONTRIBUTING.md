# Contributing to NoticePilot

Thanks for your interest in contributing!

## Getting started

```bash
pnpm install
cp .env.example .env.local   # optional — the app runs in demo mode without a key
pnpm dev
```

## Before submitting changes

- Run `pnpm typecheck` and fix any TypeScript errors.
- Run `pnpm test` (Vitest) and keep all tests green.
- For UI changes, run `pnpm test:e2e` against a local server when possible.
- Never commit `.env`, `.env.local`, or any real API key.

## Code style

- TypeScript strict mode; avoid `any`.
- Keep components modular — small, focused files under `src/components`, `src/lib`, `src/hooks`.
- Separate application logic from components; put reusable logic in `src/lib`.
- Preserve source transparency and accuracy rules when touching the AI or extraction code.

## Pull requests

Open a PR with a clear description of what changed and why. Mention any new environment variables or dependencies.
