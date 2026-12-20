# MedSec testnet narration

Target duration 145 seconds. The core narration contains 244 words. Use this version only after the opt-in scenario passes against an approved real service. Prepare a previously confirmed synthetic credential before recording with wallet-owner authorization. Retain its ID locally.

## 0:00–0:18 — Problem

Universities need proof that a student meets a medical requirement. Diagnoses and clinical notes are sensitive. MedSec lets a clinic issue a signed credential and lets the student choose which claims a university receives.

## 0:18–0:45 — Clinic

Here is the clinic workspace. I issue a synthetic medical fitness certificate. With the wallet owner's authorization, its commitment can be registered on Zcash testnet. The blockchain service receives only the commitment.

For verification today, I use a credential confirmed before this recording. Its transaction ID and confirmation count are visible here.

## 0:45–1:15 — Student

Now I switch to the student's independent session. The disclosure preview shows exactly what the university will receive.

Name and fitness for study are required. Date of birth, vaccination status and physical activity group stay private. Clinical notes are also excluded. I grant access to this university for seven days.

## 1:15–1:48 — University

In the university session, I open that confirmed credential and run verification. All seven checks pass, including the blockchain anchor. The backend returns valid after checking the recorded commitment.

Medical fitness is shown separately from document authenticity. A signature confirms the issuer's statement, while the anchor records when the commitment existed.

## 1:48–2:06 — Modified copy

Next, I test a modified credential. One disclosed value changes in a local copy. The backend detects the mismatch and returns invalid. The original credential remains intact.

## 2:06–2:25 — Revocation

The student revokes access. On its next authorization check, the university loses access. Previously received copies cannot be erased. MedSec therefore shows the disclosure preview before the student shares anything.

## Broadcast variant

A new anchor submission during recording requires separate wallet-owner authorization. If authorized, replace the second paragraph of the clinic section with this sentence and show its actual pending status before switching to the earlier confirmed credential.

“I register this new commitment now. While it waits for confirmation, I will verify a credential confirmed earlier.”

If authorization is absent, keep the new credential unregistered and use the prepared confirmed credential for the remainder of the demonstration. Explain that distinction in the narration.
