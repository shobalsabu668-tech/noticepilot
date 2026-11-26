import type {
  AnalysisResult,
  Priority,
  StoredDocument,
  Task,
} from "@/types";

export const DEMO_DOCUMENT_ID = "demo_dca_internal_assessment";

const PAGE_1 = `Department of Computer Applications
Holy Cross Institute of Technology
Internal Assessment Announcement — Semester V

Circular No: DCA/IA/2026-17
Date of Issue: 12 November 2026

To all students of BCA Semester V,

This circular provides the schedule and instructions for the upcoming Internal Assessment (IA) examinations for the November-December 2026 session.

1. IA Examination Schedule
The Internal Assessment examinations will be held from 28 November 2026 to 5 December 2026 as per the timetable displayed on the department notice board. Students must report to the examination hall at least 15 minutes before the start of each paper.

2. Eligibility and Attendance
A student must have a minimum of 75% attendance in each subject to be eligible to appear for the Internal Assessment. Students with attendance between 65% and 75% must submit a written undertaking countersigned by the class coordinator no later than 26 November 2026.

3. Registration
All students must complete their IA registration through the student portal before 24 November 2026. The registration fee is ₹500 and must be paid online through the university payment gateway.

4. Assignment Submission
Students must submit their Machine Learning assignment (Assignment 3) on or before 30 November 2026. The assignment must be submitted as a printed report along with a soft copy uploaded to the LMS. Late submissions will incur a penalty of ₹100 per day.

5. Required Documents
On the day of the examination, students must carry:
- Student identity card.
- IA hall ticket (downloadable from the portal).
- One passport-sized photograph.

6. Examination Instructions
Mobile phones and any programmable electronic devices are strictly prohibited inside the examination hall. Students found in possession of such devices will be reported to the examination committee.

7. Result Declaration
The IA results will be declared within seven working days after the conclusion of the examinations.`;

const PAGE_2 = `Contact and Support

For any queries regarding the Internal Assessment, contact the Department of Computer Applications office, Room 204, Academic Block B, between 10:00 AM and 4:00 PM on working days.

Email: dca@holycross.example.edu
Phone: +91 98765 43210

Re-evaluation requests must be submitted within three working days of the result declaration, using the prescribed form available at the department office.`;

export const DEMO_ANALYSIS: AnalysisResult = {
  document: {
    title: "Department of Computer Applications — Internal Assessment Announcement",
    category: "notice",
    organisation: "Holy Cross Institute of Technology",
    issueDate: "2026-11-12",
    summary:
      "This circular announces the Semester V Internal Assessment examinations, covering the exam schedule, attendance-based eligibility, online registration with a ₹500 fee, the Machine Learning assignment submission, required documents on exam day, prohibited items, and the result declaration timeline.",
    audience: ["BCA Semester V students"],
  },
  importantInformation: [
    {
      id: "demo_imp_1",
      title: "IA examination schedule",
      description:
        "Examinations run from 28 November to 5 December 2026; report at least 15 minutes early.",
      category: "Examination",
      source: {
        page: 1,
        section: null,
        quote:
          "The Internal Assessment examinations will be held from 28 November 2026 to 5 December 2026",
      },
    },
    {
      id: "demo_imp_2",
      title: "Attendance-based eligibility",
      description:
        "Minimum 75% attendance is required; 65–75% attendance requires a countersigned undertaking.",
      category: "Eligibility",
      source: {
        page: 1,
        section: null,
        quote:
          "A student must have a minimum of 75% attendance in each subject to be eligible",
      },
    },
    {
      id: "demo_imp_3",
      title: "IA registration and fee",
      description:
        "Register on the student portal before 24 November 2026 and pay the ₹500 fee online.",
      category: "Registration",
      source: {
        page: 1,
        section: null,
        quote:
          "complete their IA registration through the student portal before 24 November 2026. The registration fee is ₹500",
      },
    },
    {
      id: "demo_imp_4",
      title: "Prohibited items in the exam hall",
      description:
        "Mobile phones and programmable devices are prohibited; possession is reported to the committee.",
      category: "Examination",
      source: {
        page: 1,
        section: null,
        quote:
          "Mobile phones and any programmable electronic devices are strictly prohibited inside the examination hall",
      },
    },
    {
      id: "demo_imp_5",
      title: "Department contact details",
      description:
        "Room 204, Academic Block B, 10:00 AM–4:00 PM on working days.",
      category: "Contact",
      source: {
        page: 2,
        section: "Contact and Support",
        quote:
          "contact the Department of Computer Applications office, Room 204, Academic Block B",
      },
    },
  ],
  dates: [
    {
      id: "demo_date_1",
      title: "IA examinations begin",
      originalExpression: "28 November 2026",
      normalisedDate: "2026-11-28",
      type: "examination",
      confidence: "high",
      requiresConfirmation: false,
      reason: null,
      source: {
        page: 1,
        section: null,
        quote: "from 28 November 2026 to 5 December 2026",
      },
    },
    {
      id: "demo_date_2",
      title: "IA examinations conclude",
      originalExpression: "5 December 2026",
      normalisedDate: "2026-12-05",
      type: "examination",
      confidence: "high",
      requiresConfirmation: false,
      reason: null,
      source: {
        page: 1,
        section: null,
        quote: "from 28 November 2026 to 5 December 2026",
      },
    },
    {
      id: "demo_date_3",
      title: "IA registration deadline",
      originalExpression: "before 24 November 2026",
      normalisedDate: "2026-11-24",
      type: "registration",
      confidence: "high",
      requiresConfirmation: false,
      reason: null,
      source: {
        page: 1,
        section: null,
        quote:
          "complete their IA registration through the student portal before 24 November 2026",
      },
    },
    {
      id: "demo_date_4",
      title: "Undertaking submission deadline (65–75% attendance)",
      originalExpression: "no later than 26 November 2026",
      normalisedDate: "2026-11-26",
      type: "deadline",
      confidence: "high",
      requiresConfirmation: false,
      reason: null,
      source: {
        page: 1,
        section: null,
        quote:
          "must submit a written undertaking countersigned by the class coordinator no later than 26 November 2026",
      },
    },
    {
      id: "demo_date_5",
      title: "Machine Learning Assignment 3 submission",
      originalExpression: "on or before 30 November 2026",
      normalisedDate: "2026-11-30",
      type: "deadline",
      confidence: "high",
      requiresConfirmation: false,
      reason: null,
      source: {
        page: 1,
        section: null,
        quote:
          "submit their Machine Learning assignment (Assignment 3) on or before 30 November 2026",
      },
    },
    {
      id: "demo_date_6",
      title: "IA result declaration",
      originalExpression:
        "within seven working days after the conclusion of the examinations",
      normalisedDate: null,
      type: "other",
      confidence: "low",
      requiresConfirmation: true,
      reason:
        "The expression is relative ('seven working days') and depends on which days count as working days, so no single calendar date is stated.",
      source: {
        page: 1,
        section: null,
        quote:
          "The IA results will be declared within seven working days after the conclusion of the examinations.",
      },
    },
  ],
  tasks: [
    {
      id: "demo_task_1",
      title: "Complete IA registration on the student portal",
      description:
        "Register for the Internal Assessment through the student portal before 24 November 2026.",
      priority: "high" as Priority,
      dueDate: "2026-11-24",
      requiresConfirmation: false,
      source: {
        page: 1,
        section: null,
        quote:
          "complete their IA registration through the student portal before 24 November 2026",
      },
    },
    {
      id: "demo_task_2",
      title: "Pay the ₹500 IA registration fee",
      description:
        "Pay the registration fee online through the university payment gateway.",
      priority: "high" as Priority,
      dueDate: "2026-11-24",
      requiresConfirmation: false,
      source: {
        page: 1,
        section: null,
        quote: "The registration fee is ₹500 and must be paid online",
      },
    },
    {
      id: "demo_task_3",
      title: "Submit attendance undertaking (if 65–75% attendance)",
      description:
        "If your attendance is between 65% and 75%, submit a written undertaking countersigned by the class coordinator.",
      priority: "medium" as Priority,
      dueDate: "2026-11-26",
      requiresConfirmation: true,
      source: {
        page: 1,
        section: null,
        quote:
          "Students with attendance between 65% and 75% must submit a written undertaking countersigned by the class coordinator no later than 26 November 2026",
      },
    },
    {
      id: "demo_task_4",
      title: "Submit Machine Learning Assignment 3",
      description:
        "Submit the assignment as a printed report and upload the soft copy to the LMS.",
      priority: "high" as Priority,
      dueDate: "2026-11-30",
      requiresConfirmation: false,
      source: {
        page: 1,
        section: null,
        quote:
          "submit their Machine Learning assignment (Assignment 3) on or before 30 November 2026",
      },
    },
    {
      id: "demo_task_5",
      title: "Download the IA hall ticket",
      description:
        "Download the hall ticket from the student portal and carry it on exam day.",
      priority: "medium" as Priority,
      dueDate: "2026-11-28",
      requiresConfirmation: false,
      source: {
        page: 1,
        section: null,
        quote: "IA hall ticket (downloadable from the portal)",
      },
    },
  ],
  requiredDocuments: [
    {
      id: "demo_req_1",
      title: "Student identity card",
      description: "Carry your student identity card on exam day.",
      source: { page: 1, section: null, quote: "Student identity card." },
    },
    {
      id: "demo_req_2",
      title: "IA hall ticket",
      description: "Downloadable from the portal.",
      source: { page: 1, section: null, quote: "IA hall ticket (downloadable from the portal)." },
    },
    {
      id: "demo_req_3",
      title: "Passport-sized photograph",
      description: "One passport-sized photograph.",
      source: { page: 1, section: null, quote: "One passport-sized photograph." },
    },
  ],
  eligibility: [
    {
      id: "demo_elig_1",
      title: "Minimum 75% attendance",
      description:
        "A minimum of 75% attendance in each subject is required to appear for the IA.",
      source: {
        page: 1,
        section: null,
        quote:
          "A student must have a minimum of 75% attendance in each subject to be eligible to appear for the Internal Assessment.",
      },
    },
    {
      id: "demo_elig_2",
      title: "65–75% attendance exception",
      description:
        "Students with 65–75% attendance may appear after submitting a countersigned undertaking.",
      source: {
        page: 1,
        section: null,
        quote:
          "Students with attendance between 65% and 75% must submit a written undertaking countersigned by the class coordinator",
      },
    },
  ],
  fees: [
    {
      id: "demo_fee_1",
      label: "IA registration fee",
      amount: "500",
      currency: "₹",
      reason: "Internal Assessment registration",
      dueDate: "2026-11-24",
      lateFee: null,
      source: {
        page: 1,
        section: null,
        quote: "The registration fee is ₹500 and must be paid online",
      },
    },
    {
      id: "demo_fee_2",
      label: "Assignment late-submission penalty",
      amount: "100",
      currency: "₹",
      reason: "Per day of late submission of the assignment",
      dueDate: "2026-11-30",
      lateFee: "₹100 per day",
      source: {
        page: 1,
        section: null,
        quote: "Late submissions will incur a penalty of ₹100 per day.",
      },
    },
  ],
  attentionItems: [
    {
      id: "demo_attn_1",
      title: "Ambiguous result-declaration date",
      description:
        "The result date is given as 'within seven working days', so the exact calendar date depends on which days count as working days.",
      severity: "low",
      source: {
        page: 1,
        section: null,
        quote:
          "The IA results will be declared within seven working days after the conclusion of the examinations.",
      },
    },
    {
      id: "demo_attn_2",
      title: "Undertaking rule depends on your attendance",
      description:
        "The 65–75% attendance undertaking only applies if your attendance falls in that range — confirm your own attendance percentage.",
      severity: "medium",
      source: {
        page: 1,
        section: null,
        quote:
          "Students with attendance between 65% and 75% must submit a written undertaking",
      },
    },
  ],
};

export function buildDemoDocument(): StoredDocument {
  return {
    id: DEMO_DOCUMENT_ID,
    name: "DCA-Internal-Assessment-Announcement.pdf",
    mimeType: "application/pdf",
    size: PAGE_1.length + PAGE_2.length,
    category: "notice",
    status: "ready",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    isDemo: true,
    progress: 1,
    stageLabel: "Ready",
    pageCount: 2,
    metadata: {
      title: "Internal Assessment Announcement",
      author: "Department of Computer Applications",
    },
    chunks: [
      { id: "demo_chunk_1", page: 1, section: null, text: PAGE_1, order: 0 },
      {
        id: "demo_chunk_2",
        page: 2,
        section: "Contact and Support",
        text: PAGE_2,
        order: 1,
      },
    ],
    analysis: DEMO_ANALYSIS,
    error: null,
  };
}

export function buildDemoTasks(): Task[] {
  const now = Date.now();
  const toTask = (
    id: string,
    title: string,
    description: string,
    priority: Priority,
    dueDate: string | null,
    suggestionId: string,
    quote: string,
    page: number | null,
    requiresConfirmation = false,
    status: "open" | "completed" = "open",
  ): Task => ({
    id,
    title,
    description,
    priority,
    dueDate,
    status,
    createdAt: now,
    updatedAt: now,
    documentId: DEMO_DOCUMENT_ID,
    suggestionId,
    source: { page, section: null, quote, verified: true },
    aiGenerated: true,
    requiresConfirmation,
  });

  return [
    toTask(
      "demo_task_g_1",
      "Complete IA registration on the student portal",
      "Register for the Internal Assessment through the student portal before 24 November 2026.",
      "high",
      "2026-11-24",
      "demo_task_1",
      "complete their IA registration through the student portal before 24 November 2026",
      1,
    ),
    toTask(
      "demo_task_g_2",
      "Submit Machine Learning Assignment 3",
      "Submit the assignment as a printed report and upload the soft copy to the LMS.",
      "high",
      "2026-11-30",
      "demo_task_4",
      "submit their Machine Learning assignment (Assignment 3) on or before 30 November 2026",
      1,
    ),
    toTask(
      "demo_task_g_3",
      "Download the IA hall ticket",
      "Download the hall ticket from the student portal.",
      "medium",
      "2026-11-28",
      "demo_task_5",
      "IA hall ticket (downloadable from the portal)",
      1,
    ),
  ];
}
