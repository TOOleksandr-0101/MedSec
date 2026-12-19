import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { AnchorDetails, VerificationView } from "../src/components/ui";
import { DisclosurePreview } from "../src/pages/Sharing";
import {
  modifiedPresentation,
  type Anchor,
  type Credential,
  type Presentation,
  type Verification,
} from "../src/types";
afterEach(cleanup);
const anchor: Anchor = {
  status: "confirmed",
  mode: "simulation",
  network: "simulated",
  txid: "fake-tx",
  confirmations: 3,
  blockHeight: 1,
  blockTime: null,
  requestedAt: null,
  lastCheckedAt: null,
  explorerUrl: "https://example.com/fake-tx",
};
const presentation: Presentation = {
  format: "medsec-presentation-v1",
  grantId: "grant",
  credential: {
    payload: { claimDigests: { fitForStudy: "signed-digest" } },
    signature: { algorithm: "Ed25519", keyId: "key", value: "signature" },
  },
  disclosures: [{ name: "fitForStudy", value: true, salt: "salt" }],
};
describe("privacy and verification presentation", () => {
  it("labels simulation honestly and never links to an explorer or renders fake TXID", () => {
    render(<AnchorDetails anchor={anchor} />);
    expect(screen.getByText("SIMULATED — not on Zcash")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByText("fake-tx")).toBeNull();
  });
  it("renders every backend check and keeps indeterminate amber", () => {
    const names = [
      "ACCESS_GRANT",
      "ISSUER_SIGNATURE",
      "DISCLOSURE_POLICY",
      "DISCLOSURE_INTEGRITY",
      "EXPIRATION",
      "REVOCATION",
      "BLOCKCHAIN_ANCHOR",
    ];
    const verification: Verification = {
      id: "v",
      grantId: "g",
      credentialId: "c",
      verifiedAt: new Date().toISOString(),
      result: "INDETERMINATE",
      verifiedClaims: { fitForStudy: false },
      blockchain: null,
      checks: names.map((name) => ({
        name,
        status: name === "BLOCKCHAIN_ANCHOR" ? "UNAVAILABLE" : "PASS",
        detail: name + " detail",
      })),
    };
    const { container } = render(
      <VerificationView verification={verification} />,
    );
    expect(container.querySelector(".result-banner.amber")).toBeTruthy();
    expect(screen.getByText("Not fit for study")).toBeTruthy();
    for (const name of names)
      expect(screen.getByText(name + " detail")).toBeTruthy();
  });
  it("changes a local disclosed claim while retaining the signed payload, salt and original", () => {
    const changed = modifiedPresentation(presentation);
    expect(changed.disclosures[0].value).toBe(false);
    expect(presentation.disclosures[0].value).toBe(true);
    expect(changed.credential).toEqual(presentation.credential);
    expect(changed.disclosures[0].salt).toBe(presentation.disclosures[0].salt);
  });
  it("keeps optional medical fields out of the sharing preview by default", () => {
    const credential = {
      claims: {
        holderName: "Aigerim Demo",
        fitForStudy: true,
        dateOfBirth: "2007-03-14",
        vaccinationsUpToDate: true,
        physicalActivityGroup: "special",
      },
    } as Credential;
    const { container } = render(
      <DisclosurePreview
        credential={credential}
        selected={["holderName", "fitForStudy"]}
      />,
    );
    const sections = container.querySelectorAll("section");
    expect(sections[0].textContent).toContain("Aigerim Demo");
    expect(sections[0].textContent).not.toContain("2007-03-14");
    expect(sections[1].textContent).toContain("Date of birth");
    expect(sections[1].textContent).toContain("Clinical notes");
  });
});
