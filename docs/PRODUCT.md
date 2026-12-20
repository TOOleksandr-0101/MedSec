# MedSec — Product Overview

> Hackathon prototype with synthetic data. No interviews, partnerships, pilots, market data or institutional approvals exist. The statements below describe the problem and the design, not validated adoption.

## Who has the problem

- **Students** applying to universities in Kazakhstan, who must submit a medical certificate (for example form 086/u) with their application.
- **Admissions offices**, which must check that the certificate is genuine and that the applicant is fit for study.
- **Clinics**, which issue the certificate and are contacted when its authenticity is in doubt.

## Why unnecessary medical disclosure matters

A paper or PDF certificate is all or nothing. To prove a single fact, "fit for study", the student hands over everything on the form: diagnoses, physician notes, date of birth, vaccination details. Once copied into an admissions file, that information:
- stays outside the student's control;
- can be seen by staff who do not need it;
- cannot be taken back.

Health information is sensitive: it can affect how a person is treated. Collecting only what a decision needs is a basic data-minimization principle.

## How MedSec works

| Step | Who | What happens |
|---|---|---|
| Issue | Clinic (trusted issuer) | Signs the credential (Ed25519). Each claim is hidden behind a salted hash; clinical notes are encrypted and never leave the clinic–student relationship |
| Anchor | Clinic → Zcash | A commitment (hash) of the signed credential is placed in the encrypted memo of a shielded Zcash testnet transaction |
| Share | Student | Chooses which claims a university may see (name and fitness are mandatory; date of birth, vaccination status and activity group are optional) and for how long (1–90 days) |
| Verify | University | Receives only the shared claims. The backend checks consent, signature, disclosure, integrity, expiry, revocation and the Zcash commitment, and returns `VALID`, `INVALID` or `INDETERMINATE` |
| Revoke | Student or clinic | The student can end access at any time; the clinic can revoke a credential issued in error. Future retrieval and verification fail |

- **Time-limited authorization** means access ends automatically, so an admissions decision does not create permanent access.
- **Revocation** stops future access, but it cannot erase what a university has already seen.
- **The clinic is the root of trust for medical content.** MedSec proves *who* issued a credential and that it was not changed. It does not prove that the medical statement is true.
- **Zcash adds independent commitment evidence.** A confirmed transaction shows that this exact credential version existed by block time, recorded outside the MedSec database. Because the memo is shielded, public observers see only that a transaction exists, not the commitment.

## Comparison with baseline workflows

This compares the specific baseline workflows below, not every possible system. Signed-document systems can be extended with additional privacy features.

| Aspect | 1. Traditional submission (paper or scan) | 2. Ordinary digitally signed PDF | 3. MedSec |
|---|---|---|---|
| Data disclosure | Whole document | Whole document | Only the claims the student selects |
| Document integrity | Weak; visual inspection | Strong while the signature validates | Strong: signature plus a salted digest per claim |
| Issuer authenticity | Stamp or signature, hard to check | Certificate-based signature check | Issuer key registry on the verifier backend |
| Selective disclosure | No | No (a signed PDF cannot be partially revealed) | Yes, per claim (salted hashes; not zero-knowledge) |
| Access expiration | No; copies persist | No | Yes, 1–90 days, enforced server-side |
| Access revocation | No | No | Yes, for future retrieval and verification |
| Independent commitment evidence | No | Optional, via a trusted timestamp | Shielded Zcash memo with the commitment (testnet in this prototype) |
| Deployment complexity | Lowest | Low to medium (signing certificates) | Higher: backend, issuer keys, blockchain service with a wallet |
| Trust assumptions | Trust the paper and the clinic stamp | Trust the clinic and its certificate authority | Trust the clinic, the MedSec backend (authorization, keys) and the blockchain service (memo read-back) |

## Possible integration (not implemented)

- **Clinics:** issue credentials from their existing record system through the issuance API, instead of printing forms.
- **Universities:** an admissions portal links to the university's MedSec workspace or calls the verification API. Only the verification result and the granted claims enter the admissions file.

## Why this may be useful in Kazakhstan

- Medical certificates are a standard part of university admission, so the same pattern repeats every application cycle.
- Personal-data and medical-confidentiality rules favour collecting the minimum necessary. MedSec is designed around that principle, but it has **not** been reviewed for legal compliance.

## Realistic deployment limitations

- **Issuer trust:** real clinics would need onboarding, accreditation and managed signing keys (HSM/KMS, rotation). This prototype keeps keys on disk.
- **Central operator:** the backend is trusted for authorization and holds the encryption key. A real deployment needs operational security, audits and an independent security review.
- **Mainnet costs:** a mainnet deployment needs a funded, operated wallet and a policy for transaction costs and failures. This prototype runs on testnet only.
- **Legal review:** medical and personal-data law must be reviewed before any use with real patients.
- **Adoption:** universities and clinics would have to agree to accept this credential format.
