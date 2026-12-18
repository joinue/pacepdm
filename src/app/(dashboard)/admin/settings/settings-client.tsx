"use client";
import { HelpButton } from "@/components/help/help-button";
import { TimeZoneInput } from "@/components/timezone/time-zone-input";

import { HelpArticleLink } from "@/components/help/help-article-link";
import { useEffect, useState } from "react";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Bell,
  FileType,
  HardDrive,
  Hash,
  IssuesIcon,
  LayoutGrid,
  ShieldCheck,
  VendorsIcon,
} from "@/components/icons";
import { useRouter } from "next/navigation";
import { useUnsavedChangesGuard } from "@/hooks/use-unsaved-changes-guard";
import { UnsavedChangesBar } from "@/components/ui/unsaved-changes-bar";
import { SECTION_IDS, WORKSPACE_SECTIONS, enabledSections } from "@/lib/workspace-sections";
import { toast } from "sonner";
import { MAX_UPLOAD_SIZE_MB_CEILING } from "@/lib/upload-limits";
import { ISSUE_FIELD_LABEL_MAX, ISSUE_SEVERITIES_MAX, ISSUE_SEVERITY_MAX } from "@/lib/issues";
import { PageHeader } from "@/components/ui/page-header";
import { PageContainer } from "@/components/ui/page-container";
import { WorkspaceLogoField } from "./workspace-logo-field";

/** What each option reads as, in the menu and on the closed select. */
const COST_SOURCE_LABELS: Record<string, string> = {
  OPEN: "PACE — unit cost is edited here",
  LOCKED: "External system — unit cost is read-only here",
};

/** What each option reads as, in the menu and on the closed select. */
const NUMBERING_MODE_LABELS: Record<string, string> = {
  AUTO: "Auto (server assigns next number)",
  MANUAL: "Manual (user types each number)",
};

export interface TenantSettings {
  /** MB; null is no limit beyond the platform's 5 GB. */
  maxUploadSizeMb: number | null;
  allowedExtensions: string;
  emailNotifications: boolean;
  /** Where a reply to a notification email lands. Empty means no Reply-To. */
  emailReplyTo: string;
  partNumberMode: "AUTO" | "MANUAL";
  partNumberPrefix: string;
  partNumberPadding: number;
  blockSelfApproval: boolean;
  reopenRequiresEco: boolean;
  costSource: "OPEN" | "LOCKED";
  /** The optional sections (lib/workspace-sections.ts). On unless false. */
  sectionProjects: boolean;
  sectionChangeLog: boolean;
  sectionLeadTimes: boolean;
  sectionIssues: boolean;
  /** Issue severities, most severe first. Empty hides the field. */
  issueSeverities: string[];
  /** Whether a report asks which customer it came from. On unless false. */
  issueCustomerField: boolean;
  /** The names of the workspace's own issue fields. Empty hides one. */
  issueField1: string;
  issueField2: string;
  /** The workspace's clock. Empty until an admin sets one (docs/plans/timezones.md). */
  timezone: string;
}

const DEFAULT_SETTINGS: TenantSettings = {
  // No limit until an admin sets one. This was 100, so any save stored a
  // 100 MB cap nobody chose.
  maxUploadSizeMb: null,
  allowedExtensions: "",
  emailNotifications: true,
  emailReplyTo: "",
  partNumberMode: "AUTO",
  partNumberPrefix: "PRT-",
  partNumberPadding: 5,
  // Off by default. A hard block deadlocks a small team — see
  // docs/decisions/self-approval.md.
  blockSelfApproval: false,
  // Off by default: a team that has not adopted ECOs still has to be able to
  // revise a drawing. A workspace turns it on when change orders are the rule.
  reopenRequiresEco: false,
  // Open unless the tenant has a source of cost truth to defer to.
  costSource: "OPEN",
  // All three on unless the workspace says otherwise.
  sectionProjects: true,
  sectionChangeLog: true,
  sectionLeadTimes: true,
  sectionIssues: true,
  issueSeverities: [],
  issueCustomerField: true,
  issueField1: "",
  issueField2: "",
  timezone: "",
};

export function SettingsClient({
  tenantName,
  tenantSlug,
  logo,
  initialSettings,
}: {
  tenantName: string;
  tenantSlug: string;
  /** Null until the database has the logo column (migration 080). */
  logo: { url: string | null } | null;
  initialSettings: Partial<TenantSettings>;
}) {
  const [name, setName] = useState(tenantName);
  const [settings, setSettings] = useState<TenantSettings>({
    ...DEFAULT_SETTINGS,
    ...initialSettings,
  });
  // Typed one per line; turned into the list on save.
  const [severityText, setSeverityText] = useState(() =>
    (Array.isArray(initialSettings.issueSeverities) ? initialSettings.issueSeverities : []).join(
      "\n"
    )
  );
  const [saving, setSaving] = useState(false);
  // What was last saved (or loaded), to tell an edited form from an untouched
  // one and to put it back on Discard. The page is long and Save used to sit
  // only at its foot, so a change near the top was easy to walk away from.
  const [saved, setSaved] = useState(() => ({ name, settings, severityText }));
  const dirty =
    name !== saved.name ||
    severityText !== saved.severityText ||
    (Object.keys(settings) as (keyof TenantSettings)[]).some(
      (key) => JSON.stringify(settings[key]) !== JSON.stringify(saved.settings[key])
    );
  // Leaving with an unsaved change asks first. So does closing the tab while a
  // save is out, which would cancel it; moving to another page would not.
  useUnsavedChangesGuard(dirty || saving);
  const router = useRouter();
  const [sectionsAtLoad] = useState(() => enabledSections(initialSettings));

  // The getting-started card links here as #sections. Arriving that way counts
  // as having chosen, so a team that wants none of them can tick the step.
  useEffect(() => {
    if (window.location.hash !== "#sections") return;
    // Fire and forget: a missed save only leaves a checklist step unticked.
    void fetchJson("/api/profile/preferences", {
      method: "PATCH",
      body: { sectionsReviewed: true },
    }).catch(() => undefined);
  }, []);
  const currentSections = enabledSections(settings);

  function updateSetting<K extends keyof TenantSettings>(key: K, value: TenantSettings[K]) {
    setSettings((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);

    try {
      const issueSeverities = severityText
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      await fetchJson("/api/settings", {
        method: "PUT",
        body: { name, settings: { ...settings, issueSeverities } },
      });
      setSaved({ name, settings, severityText });
      toast.success("Settings saved.");
      // The sidebar and search read the section switches from the page's
      // server data, so a change to them shows after a reload of that data.
      if (SECTION_IDS.some((id) => sectionsAtLoad[id] !== currentSections[id])) router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    setName(saved.name);
    setSettings(saved.settings);
    setSeverityText(saved.severityText);
  }

  return (
    <PageContainer width="narrow">
      <PageHeader
        help={
          <HelpButton article="workspace-admin/workspace-settings" label="What each setting does" />
        }
        title="Settings"
      />
      <form onSubmit={handleSave} className="space-y-6">
        {/* Workspace */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <VendorsIcon className="w-4 h-4 text-primary" />
              Workspace
            </CardTitle>
            <CardDescription>General workspace identity</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Field label="Company Name" htmlFor="name">
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
            {logo && <WorkspaceLogoField name={name} initialLogoUrl={logo.url} />}
            <Field label="Timezone" htmlFor="workspace-timezone">
              <TimeZoneInput
                id="workspace-timezone"
                value={settings.timezone}
                onChange={(value) => updateSetting("timezone", value)}
                placeholder="Choose a timezone"
              />
              <p className="text-xs text-muted-foreground">
                The workspace&apos;s clock: when a project counts as late, when project reporting
                sends its reminders and digests, and the clock for anyone whose browser has not told
                us theirs. Each person can choose their own on their profile.
              </p>
            </Field>
            <Field label="Workspace ID">
              <Input value={tenantSlug} disabled className="text-muted-foreground" />
              <p className="text-xs text-muted-foreground">This cannot be changed.</p>
            </Field>
          </CardContent>
        </Card>

        {/* File Management */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <HardDrive className="w-4 h-4 text-primary" />
              File Management
            </CardTitle>
            <CardDescription>Control upload limits and file handling behavior</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Field label="Maximum Upload Size (MB)" htmlFor="maxUpload">
              <Input
                id="maxUpload"
                type="number"
                min={1}
                max={MAX_UPLOAD_SIZE_MB_CEILING}
                placeholder="No limit"
                value={settings.maxUploadSizeMb ?? ""}
                onChange={(e) => {
                  const mb = parseInt(e.target.value, 10);
                  updateSetting("maxUploadSizeMb", Number.isFinite(mb) && mb > 0 ? mb : null);
                }}
              />
              <p className="text-xs text-muted-foreground">
                The largest file anyone can upload or check in. Leave blank for no limit beyond
                PACE&apos;s own 5 GB.
              </p>
            </Field>
            <Separator />
            <Field label="Allowed File Extensions" htmlFor="extensions">
              <Input
                id="extensions"
                value={settings.allowedExtensions}
                onChange={(e) => updateSetting("allowedExtensions", e.target.value)}
                placeholder=".step, .stp, .iges, .pdf, .dwg, .dxf"
              />
              <p className="text-xs text-muted-foreground">
                Comma-separated list. Uploads and new versions of any other type are refused. Leave
                blank to allow every type.
              </p>
            </Field>
          </CardContent>
        </Card>

        {/* Revision & Naming */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileType className="w-4 h-4 text-primary" />
              Revision & Naming
            </CardTitle>
            <CardDescription>Configure how file revisions and releases are labeled</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* There was a "Revision Scheme" choice here (letters or numbers)
                that nothing read. A revision continues in whatever scheme it
                starts in, so a team that wants numbers starts a file at 1
                (docs/decisions/revisions.md). */}
            <p className="text-xs text-muted-foreground">
              Revisions continue in the scheme they start in: A, B, C; 1, 2, 3; or R1, R2. To use
              numbers, give a file or part its starting revision when you create it.
            </p>
          </CardContent>
        </Card>

        {/* Change control */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="w-4 h-4 text-primary" />
              Change Control
            </CardTitle>
            <CardDescription>
              Who may decide a change order, and how a released file is reopened
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex cursor-pointer items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium">Block self-approval</p>
                <p className="text-xs text-muted-foreground">
                  Stop an approver from approving a change order or request they raised themselves.
                  Off by default, because a small team can deadlock on it — with one approver at
                  their desk, the change waits. Turn it on once there are reliably two people who
                  can decide.{" "}
                  <HelpArticleLink article="changes-and-approvals/self-approval">
                    More about self-approval
                  </HelpArticleLink>
                </p>
              </div>
              <Switch
                checked={settings.blockSelfApproval}
                onCheckedChange={(v) => updateSetting("blockSelfApproval", !!v)}
                className="mt-0.5"
              />
            </label>
            <Separator />
            <label className="flex cursor-pointer items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium">
                  Released files can only be reopened from an ECO
                </p>
                <p className="text-xs text-muted-foreground">
                  With this on, the vault will not start a new revision of a released file. The
                  revision is started from the draft ECO that changes it (Start revision on the
                  ECO), so every reopened drawing has a change order behind it. Off by default:
                  either way a reopen asks for a reason and tells everyone who can see the file.
                </p>
              </div>
              <Switch
                checked={settings.reopenRequiresEco}
                onCheckedChange={(v) => updateSetting("reopenRequiresEco", !!v)}
                className="mt-0.5"
              />
            </label>
            <Separator />
            <Field label="Cost source">
              <Select
                items={COST_SOURCE_LABELS}
                value={settings.costSource}
                onValueChange={(v) =>
                  updateSetting("costSource", (v ?? "OPEN") as "OPEN" | "LOCKED")
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(COST_SOURCE_LABELS).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Choose &ldquo;External system&rdquo; when an ERP owns cost. Unit cost becomes
                read-only so nothing typed here can overwrite it, and engineers use Est. Cost
                instead. Until a sync is connected, unit cost will simply stay empty.
              </p>
            </Field>
          </CardContent>
        </Card>

        {/* Part Numbering */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Hash className="w-4 h-4 text-primary" />
              Part Numbering
            </CardTitle>
            <CardDescription>How new parts get a number when created</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Field label="Numbering Mode">
              <Select
                items={NUMBERING_MODE_LABELS}
                value={settings.partNumberMode}
                onValueChange={(v) => updateSetting("partNumberMode", v as "AUTO" | "MANUAL")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(NUMBERING_MODE_LABELS).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Separator />
            <div className="grid grid-cols-2 gap-4">
              <Field label="Prefix" htmlFor="partPrefix">
                <Input
                  id="partPrefix"
                  value={settings.partNumberPrefix}
                  onChange={(e) => updateSetting("partNumberPrefix", e.target.value)}
                  placeholder="PRT-"
                />
              </Field>
              <Field label="Zero-Padding Width" htmlFor="partPadding">
                <Input
                  id="partPadding"
                  type="number"
                  min={1}
                  max={12}
                  value={settings.partNumberPadding}
                  onChange={(e) =>
                    updateSetting("partNumberPadding", parseInt(e.target.value) || 5)
                  }
                />
              </Field>
            </div>
            <p className="text-xs text-muted-foreground">
              Preview:{" "}
              <span className="font-mono">
                {settings.partNumberPrefix}
                {"1".padStart(settings.partNumberPadding, "0")}
              </span>
              {", "}
              <span className="font-mono">
                {settings.partNumberPrefix}
                {"2".padStart(settings.partNumberPadding, "0")}
              </span>
              , …
            </p>
          </CardContent>
        </Card>

        {/* Optional sections */}
        <Card id="sections" className="scroll-mt-24">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <LayoutGrid className="w-4 h-4 text-primary" />
              Sections
            </CardTitle>
            <CardDescription>
              Parts of the app your team may not use. Switching one off hides it from the sidebar
              and search for everyone, stops its notifications, and closes its pages. Nothing in it
              is deleted, and switching it back on brings it all back.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {SECTION_IDS.map((id) => {
              const section = WORKSPACE_SECTIONS[id];
              return (
                <label key={id} className="flex cursor-pointer items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium">{section.label}</p>
                    <p className="text-xs text-muted-foreground">{section.description}</p>
                  </div>
                  <Switch
                    checked={settings[section.setting]}
                    onCheckedChange={(v) => updateSetting(section.setting, !!v)}
                    className="mt-0.5"
                  />
                </label>
              );
            })}
          </CardContent>
        </Card>

        {/* Issues: only while the section is on, since nothing else reads these. */}
        {settings.sectionIssues && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <IssuesIcon className="w-4 h-4 text-primary" />
                Issues
              </CardTitle>
              <CardDescription>What a report asks for beyond what went wrong</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field label="Severities" htmlFor="issueSeverities">
                <Textarea
                  id="issueSeverities"
                  rows={4}
                  value={severityText}
                  onChange={(e) => setSeverityText(e.target.value)}
                  placeholder={"Critical\nMajor\nMinor"}
                />
                <p className="text-xs text-muted-foreground">
                  One per line, most severe first, up to {ISSUE_SEVERITIES_MAX} of{" "}
                  {ISSUE_SEVERITY_MAX} characters each. Reports and triage offer them in this order.
                  Leave empty and issues are not ranked: the field is not shown. An issue keeps a
                  severity you later remove.
                </p>
              </Field>
              <Separator />
              <label className="flex cursor-pointer items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium">Ask which customer an issue came from</p>
                  <p className="text-xs text-muted-foreground">
                    Turn it off if your issues come from your own team rather than customers. The
                    field leaves the report and triage forms; a customer already given is still
                    shown on its issue.
                  </p>
                </div>
                <Switch
                  checked={settings.issueCustomerField}
                  onCheckedChange={(v) => updateSetting("issueCustomerField", !!v)}
                  className="mt-0.5"
                />
              </label>
              <Separator />
              <Field label="Issue fields">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Input
                    aria-label="First issue field's name"
                    value={settings.issueField1}
                    maxLength={ISSUE_FIELD_LABEL_MAX}
                    onChange={(e) => updateSetting("issueField1", e.target.value)}
                    placeholder="e.g., Serial number"
                  />
                  <Input
                    aria-label="Second issue field's name"
                    value={settings.issueField2}
                    maxLength={ISSUE_FIELD_LABEL_MAX}
                    onChange={(e) => updateSetting("issueField2", e.target.value)}
                    placeholder="e.g., Order number"
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Up to two lines of text each issue can carry, named as you like. They are only on
                  issues: the properties files carry are metadata fields, set under Admin, Metadata.
                  Leave a name empty and that field is not shown. Renaming one keeps what issues
                  already hold; emptying it hides those values until the field is named again.
                </p>
              </Field>
            </CardContent>
          </Card>
        )}

        {/* Notifications */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bell className="w-4 h-4 text-primary" />
              Notifications
            </CardTitle>
            <CardDescription>Configure how workspace members receive notifications</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex cursor-pointer items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium">Email notifications</p>
                <p className="text-xs text-muted-foreground">
                  Email members about approvals, ECOs, mentions and file changes. Each member picks
                  which kinds they receive on their profile.
                </p>
              </div>
              <Switch
                checked={settings.emailNotifications}
                onCheckedChange={(v) => updateSetting("emailNotifications", !!v)}
                className="mt-0.5"
              />
            </label>
            <Separator />
            <Field label="Reply-to address" htmlFor="emailReplyTo">
              <Input
                id="emailReplyTo"
                type="email"
                value={settings.emailReplyTo}
                onChange={(e) => updateSetting("emailReplyTo", e.target.value)}
                placeholder="engineering@yourcompany.com"
              />
              <p className="text-xs text-muted-foreground">
                Where a reply to a notification or invitation email goes. Leave empty and replies go
                nowhere.
              </p>
            </Field>
          </CardContent>
        </Card>

        <UnsavedChangesBar dirty={dirty} saving={saving} onDiscard={discard} />
      </form>
    </PageContainer>
  );
}
