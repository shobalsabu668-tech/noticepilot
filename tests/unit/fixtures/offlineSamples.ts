import type { TextChunk } from "@/types";

/** Varied sample documents for the offline analyser tests. */

export function chunk(text: string, page: number | null = null, order = 0): TextChunk {
  return { id: `chunk_${order}`, page, section: null, text, order };
}

export const HOSTEL_NOTICE_TXT = `ST. MARY'S COLLEGE OF ENGINEERING
Office of the Dean of Students

NOTICE
Ref: SMCE/DSW/2027/041
Dated: 03/02/2027

Subject: Hostel Room Renewal for the Academic Year 2027-28

All hostel residents are hereby informed that room renewal for the next academic year is now open.

Students who wish to continue in the hostel must fill in the renewal form on the ERP portal by 20 February 2027. The hostel fee of Rs. 45,000 per semester must be paid at the accounts office before 28/02/2027. A late fee of Rs. 200 per day will be charged after the due date.

Documents required:
Copy of the fee receipt
Two passport size photographs
Signed parent consent form

Students with pending dues will not be eligible for renewal. Rooms not renewed by 5 March will be allotted to new students.

Cooking appliances are strictly prohibited inside hostel rooms. Violations will result in disciplinary action.

For queries, contact the hostel office (Room 12, Ground Floor) or email hostel@stmarys.example.edu.`;

export const EXAM_TIMETABLE_TXT = `Government Polytechnic, Nagpur
End Semester Examination Time Table — Winter 2026

Diploma in Computer Engineering, Semester III

Date | Day | Subject | Time
14/12/2026 | Monday | Data Structures | 10:00 AM - 1:00 PM
16/12/2026 | Wednesday | Database Management | 10:00 AM - 1:00 PM
18/12/2026 | Friday | Digital Techniques | 10:00 AM - 1:00 PM
21/12/2026 | Monday | Object Oriented Programming | 2:00 PM - 5:00 PM

Instructions:
Candidates must carry their hall ticket and college ID card to every examination.
Candidates must be seated 15 minutes before the start of the paper.
Use of mobile phones is not allowed in the examination hall.
Practical examinations will be held from 4 January 2027 to 8 January 2027.`;

export const ASSIGNMENT_BRIEF_TXT = `CS 3110 — Data Systems
Project 2: Query Optimizer

Released: March 2, 2026
Due: March 20, 2026 at 11:59 PM

Overview
In this project you will implement a cost-based query optimizer for a toy relational engine.

Deliverables
Submit your code and a 3-page design report on Gradescope by March 20, 2026.
You must also upload a short demo video to the course drive.
Late submissions will lose 10% per day and will not be accepted after March 23, 2026.

Grading
The project is worth 15% of your final grade. A lab fee of $25 applies to cloud credits.

Academic integrity
Collaboration is allowed only within your registered team. Plagiarism will be reported to the Office of Student Conduct.`;

/** A PDF page whose text came out as one long line (no line breaks). */
export const FLAT_PDF_PAGE = `Kendriya Vidyalaya Sangathan Regional Office Bhopal CIRCULAR No. KVS/BPL/2026/88 Date: 10 November 2026 Sub: Annual Sports Meet 2026 The Annual Sports Meet will be held from 2 to 4 December 2026 at the KV No. 1 ground. Students interested in participating must register with their PE teacher by 20 November 2026. A participation fee of ₹150 must be paid along with the registration form. Participants should report at 7:30 AM on each day in full sports uniform. Medical fitness certificates must be submitted before 25 November 2026.`;

export const CORRIGENDUM_TXT = `Department of Computer Applications
Holy Cross Institute of Technology

Corrigendum to Circular No: DCA/IA/2026-17
Date of Issue: 22 November 2026

In partial modification of the earlier circular, the submission date for the Machine Learning assignment (Assignment 3) has been extended.

Students must submit their Machine Learning assignment (Assignment 3) on or before 3 December 2026.

All other instructions in Circular No: DCA/IA/2026-17 remain unchanged.`;
