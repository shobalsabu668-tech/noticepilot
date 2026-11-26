# NoticePilot Website QA and Improvement Report

**Reviewed:** 25 November 2026  
**Scope:** Local website, desktop and mobile browser flows, automated checks, and targeted code review.

## Summary

The core pages load and the existing browser suite passes on desktop and mobile. The production build and TypeScript check also pass. The review found issues in date handling, backup restore, AI endpoint protection, upload cancellation, and notification behavior. Live Gemini analysis could not be tested because this environment is in demo mode.

## Fix status (updated 25 November 2026)

All six confirmed issues below have been fixed and verified.

| Issue | Status | What changed |
| --- | --- | --- |
| P1 Date-only deadlines shift | Fixed | Dates are compared and formatted as calendar dates in the selected time zone ([`src/lib/dates/index.ts`](src/lib/dates/index.ts)). Tests cover Los Angeles, Kolkata and an unknown zone. |
| P1 Backup can erase data | Fixed | Every nested record is validated before storage is touched ([`src/lib/storage/backupSchema.ts`](src/lib/storage/backupSchema.ts)). Restore writes all four tables, including conversations, in one Dexie transaction. Settings shows a preview and a merge/replace choice. |
| P1 Unauthenticated AI routes | Mitigated | Origin and content-type checks, per-route body limits, chunk and total-text limits, per-IP minute and day limits, a global daily cap (`AI_GLOBAL_DAILY_LIMIT`) and structured logs ([`src/lib/api/aiGuard.ts`](src/lib/api/aiGuard.ts)). The limits are in memory, so they apply per server instance. |
| P2 Upload cancellation | Fixed | Processing cards have a Cancel control. Cancellation reaches PDF extraction, OCR and the analysis request. Cancelled documents now get a real `cancelled` status. A document orphaned by a page reload can also be cancelled. |
| P2 Notifications do nothing | Fixed | [`ReminderWatcher`](src/components/tasks/reminder-watcher.tsx) delivers in-app and browser reminders once per task and due date, while the app is open. Snooze and quiet hours are not implemented. |
| P3 Time-dependent task test | Fixed | The task tests freeze the clock and include a time-zone case. |

Verification after the fixes: typecheck and production build pass. Vitest passes 90/90, and also passes when run under `America/Los_Angeles` and `Pacific/Kiritimati`. Playwright passes 20/20 on desktop and mobile. That includes new end-to-end tests for backup export and restore, rejection of a damaged backup, cancelling a stuck upload, and reminder delivery.

## Weakness review (27 November 2026)

A second review found the issues below. All were fixed on 27 November 2026, apart from the parts marked as limits.

The work is in git. The baseline commit `d71b752` is the state before these fixes; run `git diff d71b752` to see them.

| # | Weakness | Status | What changed |
| --- | --- | --- | --- |
| 1 | Next 15.1.6 / React 19.0.0 open to React2Shell RCE (CVE-2025-55182) | Fixed | Next 15.5.29 and React 19.0.9 (Next's 15.1 line stopped getting patches in January 2026). mammoth 1.13, zod 4, postcss override ≥ 8.5.33, vitest 4.1.12 and Playwright 1.65 were also upgraded. `pnpm audit` reports no known vulnerabilities. |
| 2 | Quote check passed wrong dates, amounts and negations | Fixed | [`quoteVerify.ts`](src/lib/extraction/quoteVerify.ts): words must appear in order within a compact stretch. Numbers and months must match exactly, and negations must agree, including one just before the quote. |
| 3 | Gemini task and fee due dates used as given | Fixed | They must match a date written in the source quote or the document. Otherwise a task is flagged and a fee date is dropped. Dates with unverified quotes are flagged. |
| 4 | Date parser: "marks" read as March, invalid ISO dates accepted, day/month order ignored | Fixed | Months must be whole words, ISO dates must be real days, and the Settings date order is used and flagged when ambiguous. `15.11.26` and `2026/11/15` are now read too. |
| 5 | Demo dates fixed to 24 Nov – 5 Dec 2026 | Fixed | Dates are relative to today. A demo loaded earlier is moved forward when the app opens. |
| 6 | Re-analysis made "Approve all" duplicate tasks | Fixed | Suggestion ids carry over ([`suggestions.ts`](src/lib/tasks/suggestions.ts)), and approving checks for an existing task. |
| 7 | One-click document delete also removed its tasks | Fixed | A confirmation dialog shows the task count and offers to keep the tasks. The delete runs in one transaction and also removes the original file and saved chats. |
| 8 | "Approve all" approved flagged items | Fixed | Bulk approval and setup preselection skip flagged items. |
| 9 | Rate limits bypassed by spoofing X-Forwarded-For | Fixed | Clients are identified by `x-real-ip` (Vercel), CF-Connecting-IP (opt-in) or the proxy-appended XFF entry. A global per-minute cap was added, retries count, and JSON arrays are capped. |
| 10 | Chat issues | Fixed | Only selected excerpts are sent, and follow-ups get history. Ungrounded answers are flagged, retrieval uses stemming, and conversations are saved. |
| 11 | AI comparison saw only summaries; same-name files collided | Fixed | Document text is sent within a budget, documents are referenced as D1, D2… and quotes are verified. |
| 12 | OCR issues | Fixed | Scanned pages inside typed PDFs are OCR'd, with one OCR worker per document. The OCR language is a setting, and the worker and core are self-hosted. **PDF upload was broken**: the pdf.js worker import gave pdf.js code instead of a URL ("Invalid workerSrc type"). The worker is now served from `/pdfjs`, and an e2e test uploads a real PDF. |
| 13 | Reminders: one-shot only, nothing when overdue | Fixed | Reminders now fire within the lead time, on the day, and once when overdue. Calendar events carry alarms and DTEND, lines are folded, and undated tasks are skipped. |
| 14 | Data could be evicted | Fixed (limit: no sync, no encryption) | The app requests persistent storage and shows its status. It records the last backup and reminds weekly. Clear-all now also removes settings, originals and reminder history. Settings includes a note for shared computers. |
| 15 | Original file not kept | Fixed | Originals are stored in IndexedDB (schema v2, `files` table). The Source tab shows the PDF page (pdf.js canvas) or the image, with a download link. |
| 16 | Offline reader limits | Fixed (limit: English only) | The task cap rose from 18 to 40 with a note when it's reached. Priority rises as deadlines near. Non-English documents are flagged. |
| — | No git, dead code, no security headers | Fixed | Git repository added. Removed: theme setting, empty `finally`, unused `jsonError`. The conversations table is now used. CSP and other security headers are set in `next.config.mjs`. |

Verification on 27 November 2026: typecheck and production build pass. Vitest passes 225 tests. Playwright passes 40 with 6 skipped by design (3 workers). OCR under the CSP was checked by uploading an image and a mixed typed/scanned PDF.

## Test results (original review)

| Check | Result |
| --- | --- |
| Playwright browser suite | 12 passed across Chromium desktop and mobile |
| Production build | Passed |
| TypeScript check | Passed |
| Vitest unit and integration suite | 47 passed, 1 failed |
| Date tests in `America/Los_Angeles` | 13 passed, 1 failed; a same-day deadline was classified as overdue |
| Live AI analysis, chat, and comparison | Not exercised; `/api/ai-status` reports demo mode because no Gemini key is configured |

The failing task-filter test uses a hard-coded due date of `2026-11-24` for a task named “Today task.” The review date is `2026-11-25`, so the test data is no longer “today.” The failure comes from stale, time-dependent test data; freeze the reference date in this test.

The current browser suite covers the landing page, seeded dashboard, demo document workspace, task completion/calendar export, reload persistence, and assistant page loading. It does not exercise real document extraction/OCR, backup import/export, notification delivery, or live AI calls.

## Confirmed issues

### P1 — Date-only deadlines shift in some time zones

`YYYY-MM-DD` values are parsed as UTC midnight, then deadline comparisons use the machine’s local start of day. Formatting also applies the selected time zone to that UTC instant. In time zones west of UTC, this can display a due date as the previous day and mark a same-day deadline overdue. I reproduced the classification failure by running the date tests under `America/Los_Angeles`.

Relevant code: [`src/lib/dates/index.ts`](src/lib/dates/index.ts), especially `parseIsoDate`, `bucketDeadline`, and `formatIsoDate`.

**Suggested fix:** Handle academic deadlines as calendar dates. Compare date components in the selected time zone, and format the stored year/month/day without shifting through UTC.

### P1 — A backup can erase data and still fail to restore it completely

`validateBackup()` checks only the app name and that `documents` and `tasks` are arrays. `restoreBackup()` clears current documents, tasks, and conversations before writing imported rows. A malformed backup can therefore pass the initial check, erase existing records, and fail partway through. Backups include conversations, but restore never writes them back. A backup with `settings: null` also leaves the previous settings in place.

Relevant code: [`src/lib/storage/backup.ts`](src/lib/storage/backup.ts) and [`src/lib/storage/repositories.ts`](src/lib/storage/repositories.ts).

**Suggested fix:** Validate the version and every nested record before changing storage, restore all included tables in one Dexie transaction, and define whether import replaces or merges existing data. Add a preview and clear replace/merge choice in Settings.

### P1 — Unauthenticated AI routes can incur Gemini charges on a public deployment

The `/api/analyze`, `/api/chat`, and `/api/compare` routes accept unauthenticated requests. Analysis enforces a text-size limit, but chat’s declared `MAX_CHAT_TEXT_CHARS` is not applied and comparison has no total-text limit. If the site is deployed publicly with `GEMINI_API_KEY`, arbitrary callers can use these routes to trigger provider requests and costs.

Relevant code: [`src/app/api/analyze/route.ts`](src/app/api/analyze/route.ts), [`src/app/api/chat/route.ts`](src/app/api/chat/route.ts), [`src/app/api/compare/route.ts`](src/app/api/compare/route.ts), and [`src/lib/validation/apiSchemas.ts`](src/lib/validation/apiSchemas.ts).

**Suggested fix:** Enforce request-body and total-text limits on every route, add per-IP and per-session quotas, cap request frequency and provider spend, and monitor rejected and successful calls.

### P2 — Upload cancellation is not available in the interface and the abort path does not finish cleanly

The upload provider exposes `cancelUpload()`, but no visible control calls it. If cancellation is invoked, the pipeline’s cancellation handler calls the same `patch()` helper that throws whenever the signal is aborted. That prevents the document from being marked cancelled and can leave it showing an active processing state.

Relevant code: [`src/components/documents/upload-provider.tsx`](src/components/documents/upload-provider.tsx), [`src/components/documents/document-card.tsx`](src/components/documents/document-card.tsx), and [`src/lib/documents/pipeline.ts`](src/lib/documents/pipeline.ts).

**Suggested fix:** Add a Cancel control to processing document cards, let cancellation persist a terminal cancelled state without the aborted-signal guard, and pass cancellation through to PDF/OCR work where supported.

### P2 — Notification settings do not deliver reminders

The Tasks page can request browser notification permission and store a `browser` preference. Settings also store in-app notifications and a reminder lead time. There is no code that schedules or displays reminders, so enabling these controls has no effect after the permission prompt.

Relevant code: [`src/app/app/tasks/page.tsx`](src/app/app/tasks/page.tsx) and [`src/app/app/settings/page.tsx`](src/app/app/settings/page.tsx).

**Suggested fix:** Implement an in-app notification list and reminder scheduler with snooze and quiet-hour controls, or label the controls as unavailable until delivery is implemented.

### P3 — The task-filter test breaks as calendar time advances

The task test labels a fixed `2026-11-24` deadline as “Today” while calling `bucketDeadline()` against the actual current date. It fails on 25 November 2026 because that task is then overdue. This makes the test suite depend on the day it runs.

Relevant code: [`tests/unit/tasks.test.ts`](tests/unit/tasks.test.ts) and [`tests/unit/dates.test.ts`](tests/unit/dates.test.ts).

**Suggested fix:** Freeze the clock to a fixed date in the test and derive task dates relative to that date.

## Ideas to make the product substantially better

1. **Make review the main workflow.** Add a queue for uncertain dates, unverified quotes, and high-impact requirements. Let students confirm or correct each item beside its source evidence.
2. **Show the source and the answer together.** Add an in-app PDF preview with page navigation and highlighted citation text so users can verify a deadline without leaving the document workspace.
3. **Turn deadlines into a dependable routine.** Add a calendar view, reminder center, snooze options, and a daily/weekly digest. Make the selected time zone apply consistently to labels and reminders.
4. **Make document processing feel reliable.** Show a real upload queue with per-file progress, cancel/retry actions, clear extraction/OCR errors, and a content-based duplicate check.
5. **Make restore predictable.** Validate backups before touching local data, preview what will change, support merge or replace, and test round trips for documents, tasks, settings, and conversations.
6. **Keep the demo fresh.** Demo notices and test fixtures contain fixed November 2026 deadlines. Refresh sample content or generate dates relative to a known demo reference date so first-run screens do not quickly look stale.
7. **Add course organization and notice change tracking.** Let students group documents by course/semester and show exactly which deadlines or instructions changed when a newer notice supersedes an older one.
