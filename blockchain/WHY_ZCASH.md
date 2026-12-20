# Why MedSec uses Zcash

A university needs to check a clinic's assertion without making a student's medical history searchable. A clinic signature authenticates the signed bytes under a trusted key. The clinic could still sign a different version later. Recording a commitment gives a verifier with authorized read-back a separate reference for a particular version and its inclusion in chain history. The clinic could also anchor multiple versions. Deciding which credential is current still requires policy and revocation checks.

| Approach | Evidence available | Exposure and trust |
| --- | --- | --- |
| Central database | Current server record | Operator controls history and access |
| Signed document | Integrity and signer key, independently checkable given the document and trusted key | Signing date is an issuer assertion. Sharing the file can disclose excess data |
| Public on-chain hash | Anyone with the matching input can check inclusion | Public stable comparison target, even for a randomized digest if its input leaks |
| MedSec shielded commitment | Authorized wallet can recover the digest from an included transaction | Public observers lack the plaintext comparison target. University relies on the service for that link |

## From issuance to verification

1. The [clinic backend](../backend/src/services/credentials.ts) signs the canonical payload with Ed25519. Salted claim digests and a random 32-byte nonce make guessing from predictable claim values harder. The [v0.4.1 contract](../docs/api.md) defines the commitment as lowercase hex SHA-256 of the same canonical UTF-8 payload. The hash itself provides no encryption.
2. The [client](../backend/src/services/blockchain-client.ts) sends only `{commitment}` as application data over authenticated local HTTP. The service rejects extra fields. The [light adapter](light/send.mjs) checks a single Ironwood self-payment proposal including the recipient, amount, shielded pools, fee and memo before signing. The application writes `MEDSEC1:<commitment>`, exactly 72 ASCII bytes including 64 lowercase hex digits, with zero padding in the 512-byte memo field. See the [ZIP 302 memo convention](https://zips.z.cash/zip-0302) and [Zcash protocol, note plaintexts and encryption](https://zips.z.cash/protocol/protocol.pdf).
3. Shielded note encryption protects the memo from ordinary chain observers. [Zcash addresses and viewing capabilities](https://zcash.readthedocs.io/en/latest/rtd_pages/addresses.html) explain why a recipient can see more than a public observer. A public txid alone cannot decrypt anything.
4. For confirmed lookups the [bridge](light/bridge.mjs) retrieves the transaction, checks height, decrypts with the local wallet, checks the returned ID and reads received notes. The [parser](service.mjs) requires exactly one matching formatted memo. A missing or ambiguous memo yields null. A different well-formed digest is returned as observed. The registration table never supplies the answer.
5. [Verification](../backend/src/services/verification.ts) uses the backend's stored txid, recomputes the presented payload commitment and checks equality with the stored and recovered values. [Anchor evaluation](../backend/src/services/anchoring.ts) checks mode, transaction identity and confirmation. A real matching confirmation can pass the anchor check. Simulation, pending or unavailable evidence cannot produce VALID. A mismatch fails. Signature, issuer, claims, grant, expiry and revocation remain separate checks.

## Who learns what

| Party | Visibility and limits |
| --- | --- |
| Public observer | Transaction ID, block order and approximate time, transaction structure, fee and any transparent fields. Cannot read this shielded memo or infer medical validity from inclusion |
| Wallet operator | Own notes, amounts, memo, transaction history and timing. Can associate repeated commitments. Must protect local key material |
| Blockchain service | Commitment, txid, approval and operation state, request timing and wallet responses. The bridge and wallet share a host and trust boundary |
| Backend | Links the identity, signed payload, protected claims, issuer, grants, verification history and transaction. Enforces authorization and presents the verdict |
| University | Granted disclosure and verification evidence including transaction metadata. Does not receive wallet keys or independently decrypt the memo |

No patient names, student identifiers, diagnoses, clinical notes, birth dates, vaccination details, university names, grants or complete documents are serialized into the transaction by this path. Raw records stay off-chain for selective disclosure and access control. Published ciphertext would persist after revocation. Revocation cannot erase a previous disclosure or the transaction.

The light server may associate IP addresses, transaction fetches and submission times. Publishing demo txids links those transactions to MedSec. Timing, repeated lookups, fees and shared identifiers can correlate activity. The token authenticates local requests without encrypting HTTP. Keep the service on loopback. The prototype stores sensitive wallet material locally with filesystem permissions. It has no production security assessment.

## What the evidence supports

Given trustworthy chain data and authorized decryption, the commitment was present by inclusion in that block. Block timestamps are approximate and confirmations can be reorganized. This provides no medical truth, proof of patient identity, legal validity, unique version, exact issuance time or on-chain revocation. Trust remains in the clinic, backend key registry and access controls, wallet's truthful response and light server's chain view. Explicitly conflicting labels can be rejected, but a dishonest adapter can fabricate a consistent response.

Future work could validate inclusion against an independently operated node, isolate signing from read-back, and explore narrowly scoped disclosure proofs so verifiers can check a specific binding without receiving wallet-wide viewing access. None of these is deployed.

## English judge briefing

For the [Use of Zcash criterion](https://hackmd.io/@zec/zbwmd) show the existing confirmed credential and verification checks in the [Build Zcash](https://buildz.cash/) demo. [Measurements and provenance](TESTNET_EVIDENCE.md) distinguish the two runs.

| Question | Short answer |
| --- | --- |
| Why Zcash? | We can record a version commitment without publishing a readable hash that outsiders could match. |
| What is a shielded memo? | A message encrypted with a shielded output and readable by an authorized recipient. |
| What did you record? | A version prefix and one SHA-256 digest in a shielded testnet self-payment. |
| Why is patient data private? | We omit it from the transaction. The memo is encrypted and access to off-chain claims is controlled. Metadata remains. |
| Who checks the commitment? | The wallet recovers it. The backend compares it with the stored digest and the canonical credential. |
| Does the university decrypt it? | No. It receives a verification result and must trust that read-back. |
| What if the wallet is lost? | Without recoverable decryption capability the transaction remains visible, but fresh memo verification becomes unavailable. A stored hash cannot substitute. |
| How do you avoid duplicates? | A durable unique reservation precedes sending. Replays reuse the operation or saved txid on the same database. |
| What about timeouts? | Poll a saved operation. Without its ID, stop and reconcile manually before any further action. |
| What did it cost? | The demo moved 0.0001 TAZ back to our own wallet and paid a 0.0001 TAZ fee. Only the fee was spent. |
| How long? | The persistent run returned HTTP 202 in 2.496 seconds. We observed confirmation 41.806 seconds later including restart, sync and polling. One sample gives no guarantee. |
| What if it stays pending? | The anchor cannot pass. With other checks passing the result is INDETERMINATE. |
| Why is this meaningful? | A real encrypted output is read back during verification. A plausible-looking transaction ID alone cannot pass. |

**Video script, about 18 seconds**

> MedSec puts a commitment to a signed certificate inside a shielded Zcash memo. The medical record stays off-chain. Our wallet reads the confirmed memo back, and the backend checks it against the certificate before the university sees a valid result.
