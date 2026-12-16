import { describe, expect, it } from "vitest";
import { samlServiceProvider } from "./saml-service-provider";

describe("samlServiceProvider", () => {
  it("builds Supabase's SAML endpoints from the project URL, with or without a trailing slash", () => {
    for (const url of ["https://abc.supabase.co", "https://abc.supabase.co/"]) {
      expect(samlServiceProvider(url)).toEqual({
        entityId: "https://abc.supabase.co/auth/v1/sso/saml/metadata",
        acsUrl: "https://abc.supabase.co/auth/v1/sso/saml/acs",
        metadataDownloadUrl: "https://abc.supabase.co/auth/v1/sso/saml/metadata?download=true",
      });
    }
  });
});
