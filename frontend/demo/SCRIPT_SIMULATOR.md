# MedSec simulator narration

Target duration 145 seconds including actions. Read at approximately 120–130 words per minute and pause for each result. The narration below contains 235 words. Rehearse with a timer and finish by 2:30.

## 0:00–0:18 — Problem

Universities need proof that a student meets a medical requirement. Diagnoses and clinical notes are sensitive. MedSec lets a clinic issue a signed credential and lets the student choose which claims a university receives.

## 0:18–0:45 — Clinic

Here is the clinic workspace. We use a synthetic student account. I issue a medical fitness certificate and register its commitment. The blockchain service receives only that commitment.

This rehearsal uses the simulator. The simulation label stays visible throughout the demonstration.

## 0:45–1:15 — Student

Now I switch to the student's independent session. Before sharing, the student can see exactly what the university will receive.

Name and fitness for study are required. Date of birth, vaccination status and physical activity group stay private. Clinical notes are also excluded. I grant access to this university for seven days.

## 1:15–1:48 — University

In the university session, I open the shared credential and run verification. All seven checks come from the backend.

The signature, disclosure policy and integrity checks pass. The blockchain check reports simulated, so the overall result is indeterminate. Medical fitness is shown separately from document authenticity.

## 1:48–2:06 — Modified copy

Next, I test a modified credential. This changes one claim in a local copy. The backend detects the mismatch and returns invalid. The original medical credential remains intact.

## 2:06–2:25 — Revocation

Back in the student's session, I revoke access. The university loses access on its next authorization check. Previously received copies cannot be erased, which is why the student sees the disclosure preview before sharing.
