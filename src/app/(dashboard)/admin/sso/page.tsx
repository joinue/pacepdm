"use client";
import { HelpButton } from "@/components/help/help-button";

import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { CardStackSkeleton } from "@/components/ui/page-skeleton";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  AlertCircle,
  CheckCircle,
  Clock,
  Copy,
  KeyRound,
  Loader2,
  Trash2,
} from "@/components/icons";
import { toast } from "sonner";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { useFetch } from "@/hooks/use-fetch";
import { publicEnv } from "@/lib/env";
import { samlServiceProvider } from "@/lib/saml-service-provider";

interface Role {
  id: string;
  name: string;
  permissions?: unknown;
}

type DomainStatus = "pending_verification" | "verified" | "active" | "error";

interface SsoDomain {
  id: string;
  domain: string;
  jitRoleId: string;
  status: DomainStatus;
  verificationToken: string | null;
  verificationRecordName: string | null;
  verifiedAt: string | null;
  providerId: string | null;
  metadataUrl: string | null;
  createdAt: string;
  role: { id: string; name: string } | null;
  existingUserCount: number;
}

const STATUS_LABEL: Record<DomainStatus, string> = {
  pending_verification: "Pending verification",
  verified: "Verified, waiting for IdP metadata",
  active: "Active",
  error: "Error",
};

const STATUS_VARIANT: Record<DomainStatus, "secondary" | "default" | "destructive" | "outline"> = {
  pending_verification: "outline",
  verified: "secondary",
  active: "default",
  error: "destructive",
};

export default function SsoAdminPage() {
  const [newDomain, setNewDomain] = useState("");
  const [newRoleId, setNewRoleId] = useState("");
  const [adding, setAdding] = useState(false);

  const {
    data: domainsData,
    loading: domainsLoading,
    error: domainsError,
    refetch: load,
  } = useFetch<{ domains: SsoDomain[] }>("/api/admin/sso");
  // No role is preselected. Roles sort system-first by name, so the first
  // one is Admin: an admin who typed a domain and clicked Add gave every
  // future SSO user from it full access, in a role that cannot be edited
  // on the domain afterwards.
  const { data: rolesData, error: rolesError } = useFetch<Role[]>("/api/roles");
  const domains = domainsData?.domains ?? [];
  const roles = rolesData ?? [];
  // Only the first load shows the skeleton; a reload after a change keeps the
  // list on screen.
  const loading = domainsData === null && domainsLoading;

  const loadError = domainsError ?? rolesError;
  useEffect(() => {
    if (loadError) toast.error(errorMessage(loadError) || "Failed to load SSO settings");
  }, [loadError]);

  const selectedRole = roles.find((r) => r.id === newRoleId);
  const selectedRoleIsFullAccess =
    Array.isArray(selectedRole?.permissions) && selectedRole.permissions.includes("*");

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!newDomain.trim() || !newRoleId) return;
    setAdding(true);
    try {
      await fetchJson("/api/admin/sso", {
        method: "POST",
        body: { domain: newDomain.trim(), jitRoleId: newRoleId },
      });
      toast.success("Domain added — next, verify DNS");
      setNewDomain("");
      setNewRoleId("");
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setAdding(false);
    }
  }

  return (
    <PageContainer width="medium">
      <PageHeader
        help={
          <HelpButton
            article="workspace-admin/single-sign-on"
            label="How to set up single sign-on"
          />
        }
        title={
          <span className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-primary" />
            Single Sign-On
          </span>
        }
        description={
          <>
            Self-serve SAML SSO. Add a domain, prove you own it via DNS, paste your identity
            provider&rsquo;s metadata, and you&rsquo;re live — no support ticket.
          </>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add a domain</CardTitle>
          <CardDescription>
            Users whose email ends in this domain will be redirected to your IdP once setup is
            complete.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleAdd} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="domain">Email domain</Label>
              <Input
                id="domain"
                type="text"
                placeholder="acme.com"
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value)}
                required
              />
              <p className="text-xs text-muted-foreground">
                Plain domain only — no https://, no path. Case-insensitive.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="role">Default role for new users</Label>
              <Select value={newRoleId} onValueChange={(v) => setNewRoleId(v || "")}>
                <SelectTrigger id="role">
                  <SelectValue placeholder="Select a role">
                    {(value) => roles.find((r) => r.id === value)?.name ?? "Select a role"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {roles.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Users provisioned via SSO land in this role. You can change individual users later
                in the Users admin page.
              </p>
              {selectedRoleIsFullAccess && (
                <p className="text-xs text-destructive flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 mt-px shrink-0" />
                  This role has full access. Everyone who signs in with an address at this domain
                  will be able to change roles, settings and approvals.
                </p>
              )}
            </div>
            <Button type="submit" disabled={adding || !newDomain.trim() || !newRoleId}>
              {adding ? "Adding…" : "Add domain"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <h3 className="text-sm font-semibold tracking-tight text-muted-foreground">Domains</h3>
        {loading ? (
          <CardStackSkeleton count={2} rows={2} />
        ) : domains.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No SSO domains yet.
            </CardContent>
          </Card>
        ) : (
          domains.map((d) => <DomainCard key={d.id} domain={d} onChange={load} />)
        )}
      </div>
    </PageContainer>
  );
}

function DomainCard({ domain, onChange }: { domain: SsoDomain; onChange: () => void }) {
  const [busy, setBusy] = useState<"verify" | "activate" | "delete" | null>(null);
  const [metadataUrl, setMetadataUrl] = useState("");
  const [metadataXml, setMetadataXml] = useState("");

  async function handleVerify() {
    setBusy("verify");
    try {
      await fetchJson(`/api/admin/sso/${domain.id}/verify`, { method: "POST" });
      toast.success("DNS verified — now add your IdP metadata");
      onChange();
    } catch (err) {
      toast.error(errorMessage(err) || "DNS verification failed");
    } finally {
      setBusy(null);
    }
  }

  async function handleActivate() {
    if (!metadataUrl.trim() && !metadataXml.trim()) {
      toast.error("Paste your IdP metadata URL or XML");
      return;
    }
    if (domain.existingUserCount > 0) {
      const msg =
        `Activating SSO will migrate ${domain.existingUserCount} existing ` +
        `${domain.existingUserCount === 1 ? "user" : "users"} in this workspace to SAML login. ` +
        `On their next sign-in they'll be redirected to your IdP instead of entering a password. ` +
        `Continue?`;
      if (!confirm(msg)) return;
    }
    setBusy("activate");
    try {
      await fetchJson(`/api/admin/sso/${domain.id}/activate`, {
        method: "POST",
        body: {
          metadataUrl: metadataUrl.trim() || undefined,
          metadataXml: metadataXml.trim() || undefined,
        },
      });
      toast.success(`SSO active for ${domain.domain}`);
      setMetadataUrl("");
      setMetadataXml("");
      onChange();
    } catch (err) {
      toast.error(errorMessage(err) || "Activation failed");
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete() {
    if (
      !confirm(
        `Remove SSO for ${domain.domain}? Existing sessions keep working, but new sign-ins from this domain will fall back to password auth.`
      )
    )
      return;
    setBusy("delete");
    try {
      await fetchJson(`/api/admin/sso/${domain.id}`, { method: "DELETE" });
      toast.success(`Removed ${domain.domain}`);
      onChange();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(null);
    }
  }

  const serviceProvider = samlServiceProvider(publicEnv.supabaseUrl);

  function copy(text: string, label: string) {
    void navigator.clipboard.writeText(text).then(
      () => toast.success(`${label} copied`),
      () => toast.error("Copy failed")
    );
  }

  const statusIcon =
    domain.status === "active" ? (
      <CheckCircle className="w-4 h-4 text-primary" />
    ) : domain.status === "error" ? (
      <AlertCircle className="w-4 h-4 text-destructive" />
    ) : (
      <Clock className="w-4 h-4 text-muted-foreground" />
    );

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="font-mono text-sm font-semibold">{domain.domain}</p>
            <Badge variant={STATUS_VARIANT[domain.status]} className="text-3xs">
              <span className="flex items-center gap-1">
                {statusIcon}
                {STATUS_LABEL[domain.status]}
              </span>
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Default role: <span className="font-medium">{domain.role?.name || "unknown"}</span>
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={handleDelete}
          disabled={busy === "delete"}
          aria-label={`Remove ${domain.domain}`}
        >
          {busy === "delete" ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Trash2 className="w-4 h-4" />
          )}
        </Button>
      </CardHeader>

      <CardContent className="space-y-4">
        {domain.status === "pending_verification" && (
          <>
            <div>
              <p className="text-sm font-medium mb-2">Step 1: Verify DNS</p>
              <p className="text-xs text-muted-foreground mb-3">
                Add this TXT record at your DNS provider. Once it propagates (usually a few
                minutes), click Verify.
              </p>
              <div className="rounded-lg bg-fill p-3 space-y-2 text-xs font-mono">
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground shrink-0">Type:</span>
                  <span>TXT</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground shrink-0">Host:</span>
                  <span className="truncate">{domain.verificationRecordName}</span>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="ml-auto"
                    onClick={() => copy(domain.verificationRecordName || "", "Host")}
                  >
                    <Copy className="w-3 h-3" />
                  </Button>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground shrink-0">Value:</span>
                  <span className="truncate">{domain.verificationToken}</span>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="ml-auto"
                    onClick={() => copy(domain.verificationToken || "", "Token")}
                  >
                    <Copy className="w-3 h-3" />
                  </Button>
                </div>
              </div>
            </div>
            <Button onClick={handleVerify} disabled={busy === "verify"}>
              {busy === "verify" ? "Checking…" : "Verify DNS"}
            </Button>
          </>
        )}

        {(domain.status === "verified" || domain.status === "error") && (
          <>
            <div>
              <p className="text-sm font-medium mb-2">Step 2: Add IdP metadata</p>
              <p className="text-xs text-muted-foreground mb-3">
                First, create a SAML app in your identity provider (Okta, Azure AD, JumpCloud, etc.)
                and give it these two values. Then export its SAML metadata and provide either a
                public URL we can fetch, or paste the XML directly.
              </p>
              {/* Without these an admin could not set up the app on their
                  provider's side: the page asked for the provider's metadata
                  and never said what PACE's own side is. */}
              <div className="mb-3 rounded-lg bg-fill p-3 space-y-2 text-xs font-mono">
                {[
                  { label: "Entity ID", hint: "Audience URI", value: serviceProvider.entityId },
                  { label: "ACS URL", hint: "Reply URL", value: serviceProvider.acsUrl },
                ].map((row) => (
                  <div key={row.label} className="flex items-center gap-2">
                    <span
                      className="text-muted-foreground shrink-0"
                      title={`Also called ${row.hint}`}
                    >
                      {row.label}:
                    </span>
                    <span className="truncate">{row.value}</span>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="ml-auto"
                      aria-label={`Copy ${row.label}`}
                      onClick={() => copy(row.value, row.label)}
                    >
                      <Copy className="w-3 h-3" />
                    </Button>
                  </div>
                ))}
                <p className="font-sans text-muted-foreground">
                  Some providers call these the Audience URI and the Reply or Single sign-on URL. A
                  provider that imports a file can use{" "}
                  <a
                    href={serviceProvider.metadataDownloadUrl}
                    className="text-primary underline-offset-2 hover:underline"
                  >
                    this metadata
                  </a>
                  .
                </p>
              </div>
              {domain.existingUserCount > 0 && (
                <div className="mb-3 rounded-lg bg-warning/10 p-3 text-xs text-warning flex gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-medium">
                      {domain.existingUserCount} existing{" "}
                      {domain.existingUserCount === 1 ? "user" : "users"} will be migrated
                    </p>
                    <p className="mt-0.5">
                      On their next sign-in, users with an{" "}
                      <span className="font-mono">@{domain.domain}</span> email will be redirected
                      to your IdP instead of entering a password. Their history, approvals, and
                      checkouts stay intact.
                    </p>
                  </div>
                </div>
              )}
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor={`metadata-url-${domain.id}`} className="text-xs">
                    Metadata URL
                  </Label>
                  <Input
                    id={`metadata-url-${domain.id}`}
                    type="url"
                    placeholder="https://acme.okta.com/app/xxxx/sso/saml/metadata"
                    value={metadataUrl}
                    onChange={(e) => setMetadataUrl(e.target.value)}
                  />
                </div>
                <div className="text-center text-xs text-muted-foreground">or</div>
                <div className="space-y-1.5">
                  <Label htmlFor={`metadata-xml-${domain.id}`} className="text-xs">
                    Metadata XML
                  </Label>
                  <Textarea
                    id={`metadata-xml-${domain.id}`}
                    placeholder="<EntityDescriptor xmlns=..."
                    value={metadataXml}
                    onChange={(e) => setMetadataXml(e.target.value)}
                    className="font-mono text-xs min-h-30"
                  />
                </div>
              </div>
            </div>
            <Button onClick={handleActivate} disabled={busy === "activate"}>
              {busy === "activate" ? "Activating…" : "Activate SSO"}
            </Button>
          </>
        )}

        {domain.status === "active" && (
          <div className="text-xs text-muted-foreground space-y-1">
            <p>
              Users from <span className="font-mono">{domain.domain}</span> will be redirected to
              your IdP automatically on sign-in.
            </p>
            {domain.providerId && (
              <p className="font-mono truncate">Supabase provider ID: {domain.providerId}</p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
