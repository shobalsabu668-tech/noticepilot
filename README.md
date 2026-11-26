# NoticePilot

**From academic documents to actionable intelligence.**

An AI-powered academic command centre that turns unstructured academic documents — university circulars, college notices, assignment briefs, examination timetables, syllabus documents and registration forms — into structured, understandable and *actionable* information.

---

## Problem statement

Students receive enormous amounts of academic information through circulars, notices, briefs and timetables. Too often the information that matters is buried in lengthy documents, complicated language and badly formatted PDFs. As a result students miss deadlines, overlook instructions, misunderstand eligibility requirements and forget what they need to do next.

## Solution

NoticePilot reads a document, understands it, extracts the dates, requirements, fees and instructions, generates an actionable checklist, and answers follow-up questions *grounded in the original document* — with source citations for every important claim.

## Target audience

University, undergraduate and college students; teachers, academic coordinators and student representatives who deal with frequent academic documents.

## Features

- **Landing page** — explains the product, the problem and the workflow.
- **Dashboard** — greeting, live statistics (computed from real stored data), today's priorities, upcoming deadlines, recent documents and AI insights.
- **Intelligent upload** — drag-and-drop PDF, DOCX, PNG/JPG/WEBP and TXT with validation, progress, cancellation, retry and duplicate detection.
- **Document processing** — `pdfjs-dist` (page-aware text extraction), `mammoth` (DOCX), `tesseract.js` (OCR for images and scanned PDFs).
- **AI analysis engine** — Google Gemini produces a structured analysis: overview, important information, deadlines, tasks, required documents, eligibility, fees and attention items.
- **Offline reader (no API key needed)** — when Gemini isn't configured or a request fails, a built-in rule-based reader analyses the document on your device: dates (including ranges, numeric formats and missing years), tasks with due dates, fees and late penalties, documents to bring, eligibility rules, prohibitions and superseding notices. Every item quotes the sentence it came from, and vague or relative dates are flagged for confirmation. Chat and cross-document comparison work offline too, by quoting matching passages.
- **Paste text** — paste a notice from email or WhatsApp instead of uploading a file.
- **Strict validation** — every AI response is validated with Zod; malformed output triggers a controlled repair/retry.
- **Source verification** — every citation is checked against the extracted text; unverifiable quotes are flagged as such.
- **Grounded AI assistant** — document chat with lexical retrieval, page-aware citations, multi-document context and clickable source chips.
- **Action checklist** — review, edit, approve and complete AI-suggested tasks (nothing is added to your dashboard without approval).
- **Task manager** — create, edit, complete, delete, filter, sort, search and prioritise tasks.
- **Deadline reminders** — in-app and browser-notification reminders when a deadline falls inside your chosen lead time (delivered while NoticePilot is open in a tab).
- **Calendar export** — valid `.ics` files for individual or selected tasks.
- **Cross-document comparison** — conservative detection of conflicting deadlines, changed instructions and superseding notices.
- **Search & filters** — search across document names, extracted text, tasks and categories.
- **Settings & data control** — preferences, AI status, JSON backup/restore, and clear-all with confirmation. A backup is fully validated before anything changes, previewed, and restored in one transaction as either a merge or a full replace.
- **Guided setup (Get Started)** — a focused four-step flow: a few preferences (name, timezone, how dates are written), add your documents, review what was found and pick the tasks that apply to you, then get a dated plan with reminders and a calendar export.
- **My Plan** — every approved task and upcoming exam or event laid out by when to act: overdue, today, this week, next week and later. Work items start a few days before their deadline, payments and registrations two days before, and exams when revision should begin.
- **Sample notice (Explore Demo)** — opens a realistic, clearly-labelled sample notice that is already analysed, with a link into setup for your own documents.
- **Paper-plane cursor** — on mouse and trackpad devices, the pointer is a 3D paper plane folded from a notice (WebGL, no libraries). It banks into turns, climbs when you move fast and leaves a dashed flight path. It lands on buttons inside lock-on brackets, and loops the loop with paper confetti when you tick off a task or build your plan. It's decorative only: text fields keep the text cursor, and it stays off for touch screens, reduced motion and high-contrast mode. It can be switched off in Settings.
- **Privacy** — documents are stored locally (IndexedDB) by default; only extracted text is sent to the AI provider.

## Screenshots

| Landing | Dashboard | Document workspace |
| --- | --- | --- |
| ![Landing](shots/landing.png) | ![Dashboard](shots/dashboard.png) | ![Workspace](shots/workspace.png) |

| Deadlines | Tasks |
| --- | --- |
| ![Deadlines](shots/deadlines.png) | ![Tasks](shots/tasks.png) |

## Technology stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js (App Router), React 19, TypeScript (strict) |
| Styling | Tailwind CSS, Lucide React icons |
| AI | Google Gemini via `@google/generative-ai` (server-side only) |
| Document processing | `pdfjs-dist`, `mammoth`, `tesseract.js` |
| Storage | IndexedDB via Dexie.js (local-first) |
| Validation | Zod |
| Testing | Vitest (unit/integration), Playwright (e2e) |
| Deployment | Vercel-compatible |

## Application architecture

```text
USER
  |
  v
NEXT.JS FRONTEND (browser)
  |-- Document upload + browser-side extraction (pdfjs/mammoth/tesseract)
  |-- Local IndexedDB storage (Dexie)
  |-- Dashboard, tasks, assistant, settings
  |
  v  (extracted text only, never the original binary)
NEXT.JS API ROUTES (server)  /api/analyze /api/chat /api/compare
  |
  v
GEMINI API  ->  structured JSON  ->  Zod validation  ->  source verification
  |
  v
USER REVIEW & APPROVAL  ->  persistent local dashboard
```

Key principles:

- API secrets live **only** in server-side environment variables (never `NEXT_PUBLIC_*`).
- Only the necessary extracted text is sent to the AI provider.
- Original documents are never uploaded to a NoticePilot server.
- AI JSON is never trusted without validation.
- Expensive document libraries are lazy-loaded; OCR/PDF workers are cleaned up.

## AI implementation

- Default model: `gemini-2.5-flash` (configurable via `GEMINI_MODEL`).
- Analysis and chat use JSON output mode; responses are parsed and validated with Zod.
- If validation fails, one controlled repair/retry is attempted before surfacing a clear error.
- Dates are **re-derived deterministically** from the original expression (the model's normalised date is ignored) so ambiguous or relative dates are never silently turned into facts.
- Quotations are verified against extracted text with whitespace/punctuation normalisation and a token-overlap fallback for OCR noise.

## Document-processing pipeline

1. **Validate** — file type, size (20 MB), empty/corrupt detection, duplicate detection.
2. **Extract** — PDF text per page, DOCX text via `mammoth`, plain text, or OCR for images.
3. **OCR fallback** — scanned PDFs (no selectable text) are OCR'd page by page with `tesseract.js`.
4. **Analyse** — extracted text is sent to the AI analysis route.
5. **Verify** — citations and dates are verified against the source.
6. **Review** — the user reviews and approves tasks.

## Source verification approach

Every citation carries a page (or section) and an exact quotation. The quotation is normalised (whitespace, punctuation, case) and matched against the extracted chunks; OCR inconsistencies are handled with token overlap. Unverifiable quotations are marked `unverified` and never presented as exact source text.

## Privacy

- Documents are stored in the current browser (IndexedDB) by default; they are **not** uploaded to or stored on a NoticePilot server.
- When AI analysis/chat is requested, the **extracted text** of the selected documents is sent to the configured AI provider.
- The application does not intentionally store original documents on its backend.
- External AI providers have their own privacy and data-retention policies — review them before uploading sensitive documents.

## Setup

Requirements: Node.js 18.17+ and a package manager (pnpm or npm).

```bash
# install dependencies
pnpm install

# configure environment
cp .env.example .env.local
```

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | optional (offline reader without it) | Google Gemini API key (server-side only) |
| `GEMINI_MODEL` | optional | Model id, defaults to `gemini-2.5-flash` |
| `AI_GLOBAL_DAILY_LIMIT` | optional | Max AI provider calls per UTC day across all users, defaults to `500` |

Get a key from <https://aistudio.google.com/app/apikey>.

> Never prefix the key with `NEXT_PUBLIC_` and never commit `.env.local`.

## Local development

```bash
pnpm dev            # start the dev server
pnpm build          # production build
pnpm start          # serve the production build
pnpm typecheck      # TypeScript check
```

## Testing

```bash
pnpm test:unit      # Vitest unit + integration tests
pnpm test           # same as test:unit
npx playwright install chromium   # one-time browser download
pnpm test:e2e       # Playwright end-to-end tests (server must be running on port 3100:
                    #   pnpm build && pnpm start -p 3100 -H 127.0.0.1)
```

Unit/integration tests mock the external AI provider. Live AI integration is exercised separately when credentials are available.

Automated browsers get the standard pointer. The paper-plane cursor only runs there when `noticepilot.cursor` is set to `on` in localStorage, which `tests/e2e/cursor.spec.ts` does.

## Deployment (Vercel)

1. Push the repository to GitHub.
2. Import it in Vercel as a Next.js project.
3. Add `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`) in **Project → Settings → Environment Variables**.
4. Deploy. The build (`next build`) runs automatically.

Without `GEMINI_API_KEY`, the app analyses documents with its offline reader, which is labelled as such in the interface.

### AI cost protection

The AI routes (`/api/analyze`, `/api/chat`, `/api/compare`) are unauthenticated, so a public deployment with a key protects them in layers ([`src/lib/api/aiGuard.ts`](src/lib/api/aiGuard.ts)):

- Cross-origin browser requests and non-JSON bodies are rejected.
- Request bodies have a byte limit per route. Text has per-chunk and total limits ([`src/lib/validation/apiSchemas.ts`](src/lib/validation/apiSchemas.ts)).
- Each client IP gets a per-minute and per-day request limit per route (analyze 6/min and 60/day, chat 20/min and 300/day, compare 4/min and 40/day).
- `AI_GLOBAL_DAILY_LIMIT` caps total provider calls per day.
- Every accepted or rejected call is logged as one JSON line (`"event":"ai_request"`) with no document content or IPs, so you can monitor usage in your host's logs.

Limits are held in memory, so they apply per server instance. On a host that runs many instances, back them with a shared store (e.g. Redis or Upstash). Also set a budget alert on your Google Cloud project.

## Sample notice and offline mode

**Get Started** opens the guided setup at `/app/start` (it runs full-screen, without the app navigation, and keeps your progress if you reload). It ends with your plan, which stays available under **My Plan**. **Explore Demo** opens a realistic, fictional sample notice, *"Department of Computer Applications — Internal Assessment Announcement"*, directly in the document workspace, with a pre-analysed result including deadlines, tasks, source citations and one deliberately ambiguous date. Every sample item is labelled `Demo`, and once you have documents of your own the sample is left out of your plan.

Your own documents are always analysed for real. With a Gemini key the live AI pipeline is used; without one (or if a request fails) the offline reader in `src/lib/offline/` analyses the extracted text deterministically. It never invents content: each item is anchored to a quoted sentence that is verified against the text. Offline results carry an *Offline analysis* label, and a document can be re-analysed with AI once a key is configured.

## Limitations

- Chat history is kept in memory for the current session (documents and tasks are persisted locally).
- Reminders are checked only while NoticePilot is open in a browser tab; there is no push service yet.
- OCR requires network access the first time (Tesseract models are fetched from a CDN).
- Lexical retrieval is used for grounding (an embeddings/vector layer can be swapped in later without changing the chat interface).
- Cross-document comparison is conservative. Offline, it matches dates and fees with similar titles across documents, so differently-worded items can be missed.
- The offline reader uses sentence patterns, not language understanding. It handles typical notices, timetables and assignment briefs well, but unusual layouts (complex tables, multi-column scans) can produce rougher titles. Every item links to its source so you can check.

## Future improvements

- Vector/embedding retrieval for the assistant.
- PDF visual preview (canvas rendering) alongside the text viewer.
- Push-notification based reminders.
- Multi-user accounts and shared workspaces.
- Language support for non-English academic documents.

## Credits & third-party dependencies

- [Next.js](https://nextjs.org), [React](https://react.dev), [Tailwind CSS](https://tailwindcss.com)
- [Google Generative AI SDK](https://www.npmjs.com/package/@google/generative-ai)
- [pdfjs-dist](https://mozilla.github.io/pdf.js/), [mammoth](https://github.com/mwilliamson/mammoth.js), [tesseract.js](https://tesseract.projectnaptha.com/)
- [Dexie.js](https://dexie.org), [Zod](https://zod.dev), [Lucide](https://lucide.dev)
- [Vitest](https://vitest.dev), [Playwright](https://playwright.dev)

## License

MIT — see [LICENSE](./LICENSE).
