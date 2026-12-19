# MedSec

**Privacy-preserving medical credential exchange anchored on Zcash.**

Zcash Build Weekend Kazakhstan 2026 — Category III: Records & Verification.

> ⚠️ Hackathon prototype. All patient data is **synthetic**. MedSec is not production-ready and makes no claim of regulatory compliance.

## Idea

- A **clinic** issues a digitally signed medical fitness credential to a student.
- A commitment (hash) of the credential is registered on **Zcash**. No medical data goes on-chain.
- The **student** decides which university may see which claims, and for how long, and can revoke access.
- The **university** verifies the issuer signature, integrity of the disclosed claims, expiration, revocation, and the Zcash commitment, without receiving private clinical notes.

## Repository structure

```
MedSec/
├── frontend/     # Web UI                         — branch feature/ui
├── backend/      # REST API, DB, crypto, consent  — branch feature/api
├── blockchain/   # Zcash anchoring service        — branch feature/zcash
├── docs/
│   └── api.md    # Shared API contract            — branch feature/api
├── .gitignore
└── README.md
```

## Team workflow

- Each developer works only in their own branch and directory.
- Nobody pushes directly to `main`; changes land via pull requests.
- Interface changes are agreed in `docs/api.md` first.
- Never commit secrets, `.env` files, private keys, wallet files, or seed phrases.
- Only synthetic medical data.

## Status

🚧 In development. Installation, running, testing, limitations, privacy assumptions, and attribution sections will be completed before submission.
