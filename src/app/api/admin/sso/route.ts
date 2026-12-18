import { badRequest, conflict, forbidden, withTenant } from "@/lib/api-route";
import { PERMISSIONS, permissionsExceedingActor } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { selectAll } from "@/lib/paged-query";
import { z, nonEmptyString, ilikeExact } from "@/lib/validation";
import { generateVerificationToken, verificationRecordName } from "@/lib/sso-admin";

const CreateSchema = z.object({
  domain: nonEmptyString,
  jitRoleId: nonEmptyString,
});

interface SsoDomainRow {
  id: string;
  domain: string;
  status: string;
  [key: string]: unknown;
}

export const GET = withTenant({ permission: PERMISSIONS.ADMIN_SETTINGS }, async ({ db }) => {
  const domains = (await selectAll((from, to) =>
    db
      .from("tenant_sso_domains")
      .select(
        "id, domain, jitRoleId, status, verificationToken, verifiedAt, providerId, metadataUrl, createdAt, role:roles!tenant_sso_domains_jitRoleId_fkey(id, name)"
      )
      .order("createdAt", { ascending: false })
      .order("id")
      .range(from, to)
  )) as SsoDomainRow[];

  // Count existing tenant_users whose email ends in each domain, so
  // the Activate confirmation can warn "N users will be migrated to
  // SSO on their next login." Only matters before activation, but
  // we expose it for every row to keep the UI simple.
  const withCounts = await Promise.all(
    domains.map(async (d) => {
      const { count, error } = await db
        .from("tenant_users")
        .select("id", { count: "exact", head: true })
        .ilike("email", `%@${ilikeExact(d.domain)}`);
      if (error) throw error;
      return {
        ...d,
        verificationRecordName:
          d.status === "pending_verification" ? verificationRecordName(d.domain) : null,
        existingUserCount: count ?? 0,
      };
    })
  );

  return { domains: withCounts };
});

export const POST = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, body: CreateSchema },
  async ({ db, tenantUser, permissions, body }) => {
    // Normalize: strip scheme/path/whitespace, lowercase. Reject if the
    // caller passed something that doesn't parse as a bare domain.
    const domain = normalizeDomain(body.domain.trim().toLowerCase());
    if (!domain) {
      throw badRequest("Enter a plain domain like 'acme.com' (no https://, no path)");
    }

    // Make sure the role actually belongs to this tenant — otherwise an
    // admin could JIT users into a role from someone else's workspace.
    // The scoped client filters `roles` to the caller's tenant.
    const { data: role, error: roleError } = await db
      .from("roles")
      .select("id, name, permissions")
      .eq("id", body.jitRoleId)
      .maybeSingle();
    if (roleError) throw roleError;
    if (!role) throw badRequest("Invalid role for this workspace");

    // Privilege ceiling. `jitRoleId` is the role every future SSO user from
    // this domain is provisioned into (src/lib/sso-jit.ts writes it straight
    // onto the new tenant_users row), so setting it is assigning a role — and
    // takes the same guard as inviting a user or editing a role.
    //
    // Not reachable on the seeded roles, since only "*" carries
    // ADMIN_SETTINGS today. It becomes reachable the moment a tenant makes a
    // custom role with ADMIN_SETTINGS and less than everything else, which is
    // an ordinary thing to want.
    const jitRolePerms = Array.isArray(role.permissions) ? (role.permissions as string[]) : [];
    const excess = permissionsExceedingActor(jitRolePerms, permissions);
    if (excess.length > 0) {
      throw forbidden(
        `Cannot provision SSO users into a role with permissions you don't hold: ${excess.join(", ")}`
      );
    }

    const now = new Date().toISOString();
    const { v4: uuid } = await import("uuid");
    const id = uuid();
    const verificationToken = generateVerificationToken();

    // Row starts in `pending_verification`. It's inert until the admin
    // proves DNS ownership and ingests IdP metadata — the sso/resolve
    // endpoint only returns a domain match for status='active'. The scoped
    // client stamps tenantId.
    const { error: insertErr } = await db.from("tenant_sso_domains").insert({
      id,
      domain,
      jitRoleId: body.jitRoleId,
      status: "pending_verification",
      verificationToken,
      createdAt: now,
      updatedAt: now,
    });

    if (insertErr) {
      if (`${insertErr.code || ""}`.startsWith("235")) {
        throw conflict(`Domain "${domain}" is already registered for SSO`);
      }
      throw insertErr;
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "sso.domain.register",
      entityType: "tenant",
      entityId: tenantUser.tenantId,
      details: { domain, jitRoleId: body.jitRoleId },
    });

    return {
      id,
      domain,
      jitRoleId: body.jitRoleId,
      role,
      status: "pending_verification",
      verificationToken,
      verificationRecordName: verificationRecordName(domain),
      createdAt: now,
    };
  }
);

function normalizeDomain(raw: string): string | null {
  let d = raw;
  // Strip a leading scheme if someone pastes a URL.
  d = d.replace(/^https?:\/\//, "");
  // Strip everything from the first slash onward.
  const slash = d.indexOf("/");
  if (slash >= 0) d = d.slice(0, slash);
  // Strip a leading @ if they pasted an email local-part prefix.
  d = d.replace(/^@/, "");
  // If they pasted a full email, keep only the domain.
  const at = d.lastIndexOf("@");
  if (at >= 0) d = d.slice(at + 1);

  // Now validate: at least one dot, only letters/digits/dots/hyphens.
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) return null;
  return d;
}
