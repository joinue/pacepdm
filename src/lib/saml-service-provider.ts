/**
 * What a customer's identity provider (Okta, Entra ID, Google Workspace…)
 * needs from PACE to set up SAML sign-in. PACE's SAML is Supabase Auth's, so
 * these are Supabase's service-provider endpoints for this project:
 * https://supabase.com/docs/guides/auth/enterprise-sso/auth-sso-saml
 *
 * They answer only once SAML 2.0 is switched on for the Supabase project
 * (Authentication, Providers, SAML 2.0); until then they return 404
 * "saml_provider_disabled".
 */
export function samlServiceProvider(supabaseUrl: string) {
  const base = supabaseUrl.replace(/\/+$/, "");
  return {
    /** Also called the Audience, Audience URI or SP Entity ID. */
    entityId: `${base}/auth/v1/sso/saml/metadata`,
    /** Also called the Reply URL or Single sign-on URL. */
    acsUrl: `${base}/auth/v1/sso/saml/acs`,
    /** The same metadata as a file, for a provider that imports one. */
    metadataDownloadUrl: `${base}/auth/v1/sso/saml/metadata?download=true`,
  };
}
