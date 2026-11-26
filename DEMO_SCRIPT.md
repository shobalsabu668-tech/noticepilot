# NoticePilot — Demo Script

A ~4-minute walkthrough for hackathon judges.

> If you have a Gemini API key, add it to `.env.local` and restart the app to demo the live pipeline. Without one, uploads are analysed by the built-in offline reader, so the demo still works end-to-end with your own documents.

## 0. Open the app (10s)

- Run `pnpm dev` (or `pnpm build && pnpm start`) and open <http://localhost:3000>.
- Land on the marketing page: "Your academic documents. Finally under control."
- Move the mouse: the pointer is a 3D paper plane. Circle it to show it banking, hover **Get Started** to show the brackets locking on, and click empty space for confetti.
- Two paths: **Explore Demo** opens the analysed sample notice; **Get Started** runs the guided setup with your own documents and ends with a dated plan. For the walkthrough, start with **Explore Demo**, then show **Get Started** at the end (section 9).

## 1. The dashboard (30s)

- Point out the greeting, live stat cards, "Today's priorities", "Upcoming deadlines" and "AI insights".
- Explain: all numbers are computed from real stored data — nothing is hardcoded.
- Note the **Demo** sample document and the "Offline analysis" chip in the sidebar (no API key configured).
- Optional: paste any real notice ("No file? Paste the text of a notice instead") to show it being analysed live, with its own dates, fees and checklist.
- From the sample, click **See its plan** to show **My Plan**: tasks and exam days laid out by when to start them.

## 2. Open the sample document (45s)

- Open **My Documents** → click the sample notice (*Department of Computer Applications — Internal Assessment Announcement*).
- Walk through the tabs:
  - **Overview** — title, category, summary, issue date, counts.
  - **Deadlines** — confirmed dates (solid) vs. the *ambiguous* "within seven working days" (highlighted, "needs confirmation").
  - **Source Document** — page-aware text viewer.

## 3. Verify a source citation (30s)

- In **Deadlines**, click a citation chip (e.g. "Page 1") to see the exact quotation and navigate to the source page.
- Emphasise: every claim is verified against the document; unverifiable quotes are flagged. A quote that changes a date, an amount or a "not" fails verification even if every other word matches.
- For your own uploads, **Source Document → Original file** shows the actual PDF page (or image) next to the extracted text.

## 4. Approve a task (30s)

- Open **Action Checklist** → click **Approve** on a suggested task.
- Go to **Tasks & Deadlines** — the approved task now appears in the main dashboard.

## 5. Ask the AI (45s)

- Open **AI Assistant**, confirm the sample document is selected as context.
- Ask: *"What is the final submission date?"*, then the follow-up *"and what if it's late?"* (it remembers the subject), then *"What documents do I need?"*
- Reload the page: the conversation is still there.
- Show the grounded answer with clickable source citations.

## 6. Export a calendar event (20s)

- In **Tasks & Deadlines**, click the calendar icon on a task to download a valid `.ics` file. Each event carries alarms (at your reminder lead time and on the day), so the phone's calendar reminds the student even when NoticePilot is closed.

## 7. Cross-document comparison (30s)

- Select two or more documents as context in **AI Assistant**, then click **Compare selected** to see conflict detection.

## 8. Wrap up (20s)

- Reiterate: documents stay in the browser; only extracted text goes to Gemini (for chat, only the passages that match the question); secrets stay server-side.
- Mention the settings page (backup/restore, privacy) and that a real key switches on the full live pipeline.

## Live-AI bonus (if a key is configured)

Upload a real circular (PDF/DOCX/image) and show the full pipeline: extraction → AI analysis → verification → review → approve → export.

## 9. Get Started: the guided setup (45s)

- Open the landing page and click **Get Started** (or go to `/app/start`).
- Step 1: enter a name and pick how dates are written.
- Step 2: paste or upload a real notice and watch it being read.
- Step 3: untick anything that doesn't apply. Instructions aimed at a subgroup start unticked.
- Step 4: the plan, grouped by when to act, with reminders and a calendar download. Building it makes the paper plane loop the loop with confetti, and so does ticking off a task.
