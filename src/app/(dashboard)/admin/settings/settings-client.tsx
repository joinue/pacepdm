"use client";

import { useState } from "react";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Bell,
  FileType,
  HardDrive,
  Hash,
  LayoutGrid,
  Save,
  ShieldCheck,
  VendorsIcon,
} from "@/components/icons";
import { useRouter } from "next/navigation";
import { SECTION_IDS, WORKSPACE_SECTIONS, enabledSections } from "@/lib/workspace-sections";
import { toast } from "sonner";
import { PageHeader } from "@/components/ui/page-header";
import { PageContainer } from "@/components/ui/page-container";
import { WorkspaceLogoField } from "./workspace-logo-field";

export interface TenantSettings {
  maxUploadSizeMb: number;
  allowedExtensions: string;
  revisionScheme: "ALPHA" | "NUMERIC";
  requireCheckoutComment: boolean;
  emailNotifications: boolean;
  /** Where a reply to a notification email lands. Empty means no Reply-To. */
  emailReplyTo: string;
  autoReleasePrefix: string;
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
}

const DEFAULT_SETTINGS: TenantSettings = {
  maxUploadSizeMb: 100,
  allowedExtensions: "",
  revisionScheme: "ALPHA",
  requireCheckoutComment: false,
  emailNotifications: true,
  emailReplyTo: "",
  autoReleasePrefix: "REL-",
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
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  const [sectionsAtLoad] = useState(() => enabledSections(initialSettings));
  const currentSections = enabledSections(settings);

  function updateSetting<K extends keyof TenantSettings>(key: K, value: TenantSettings[K]) {
    setSettings((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);

    try {
      await fetchJson("/api/settings", { method: "PUT", body: { name, settings } });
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

  return (
    <PageContainer width="narrow">
      <PageHeader title="Settings" />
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
            <div className="space-y-2">
              <Label htmlFor="name">Company Name</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            {logo && <WorkspaceLogoField name={name} initialLogoUrl={logo.url} />}
            <div className="space-y-2">
              <Label>Workspace ID</Label>
              <Input value={tenantSlug} disabled className="text-muted-foreground" />
              <p className="text-xs text-muted-foreground">This cannot be changed.</p>
            </div>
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
            <div className="space-y-2">
              <Label htmlFor="maxUpload">Maximum Upload Size (MB)</Label>
              <Input
                id="maxUpload"
                type="number"
                min={1}
                max={2048}
                value={settings.maxUploadSizeMb}
                onChange={(e) => updateSetting("maxUploadSizeMb", parseInt(e.target.value) || 100)}
              />
              <p className="text-xs text-muted-foreground">
                Individual file size limit. Max 2048 MB.
              </p>
            </div>
            <Separator />
            <div className="space-y-2">
              <Label htmlFor="extensions">Allowed File Extensions</Label>
              <Input
                id="extensions"
                value={settings.allowedExtensions}
                onChange={(e) => updateSetting("allowedExtensions", e.target.value)}
                placeholder=".step, .stp, .iges, .pdf, .dwg, .dxf"
              />
              <p className="text-xs text-muted-foreground">
                Comma-separated list. Leave blank to allow all file types.
              </p>
            </div>
            <Separator />
            <label className="flex items-start gap-3 cursor-pointer">
              <Checkbox
                checked={settings.requireCheckoutComment}
                onCheckedChange={(v) => updateSetting("requireCheckoutComment", !!v)}
                className="mt-0.5"
              />
              <div>
                <p className="text-sm font-medium">Require checkout comment</p>
                <p className="text-xs text-muted-foreground">
                  Users must provide a reason when checking out a file
                </p>
              </div>
            </label>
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
            <div className="space-y-2">
              <Label>Revision Scheme</Label>
              <Select
                value={settings.revisionScheme}
                onValueChange={(v) => updateSetting("revisionScheme", v as "ALPHA" | "NUMERIC")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALPHA">Alphabetic (A, B, C, ...)</SelectItem>
                  <SelectItem value="NUMERIC">Numeric (1, 2, 3, ...)</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Determines how new revision letters/numbers are assigned
              </p>
            </div>
            <Separator />
            <div className="space-y-2">
              <Label htmlFor="releasePrefix">Release Number Prefix</Label>
              <Input
                id="releasePrefix"
                value={settings.autoReleasePrefix}
                onChange={(e) => updateSetting("autoReleasePrefix", e.target.value)}
                placeholder="REL-"
              />
              <p className="text-xs text-muted-foreground">
                Prepended to auto-generated release numbers (e.g., REL-001)
              </p>
            </div>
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
            <label className="flex items-start gap-3 cursor-pointer">
              <Checkbox
                checked={settings.blockSelfApproval}
                onCheckedChange={(v) => updateSetting("blockSelfApproval", !!v)}
                className="mt-0.5"
              />
              <div>
                <p className="text-sm font-medium">Block self-approval</p>
                <p className="text-xs text-muted-foreground">
                  Stop an approver from approving a change order or request they raised themselves.
                  Off by default, because a small team can deadlock on it — with one approver at
                  their desk, the change waits. Turn it on once there are reliably two people who
                  can decide.
                </p>
              </div>
            </label>
            <Separator />
            <label className="flex items-start gap-3 cursor-pointer">
              <Checkbox
                checked={settings.reopenRequiresEco}
                onCheckedChange={(v) => updateSetting("reopenRequiresEco", !!v)}
                className="mt-0.5"
              />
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
            </label>
            <Separator />
            <div className="space-y-2">
              <Label>Cost source</Label>
              <Select
                value={settings.costSource}
                onValueChange={(v) =>
                  updateSetting("costSource", (v ?? "OPEN") as "OPEN" | "LOCKED")
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="OPEN">PACE — unit cost is edited here</SelectItem>
                  <SelectItem value="LOCKED">
                    External system — unit cost is read-only here
                  </SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Choose &ldquo;External system&rdquo; when an ERP owns cost. Unit cost becomes
                read-only so nothing typed here can overwrite it, and engineers use Est. Cost
                instead. Until a sync is connected, unit cost will simply stay empty.
              </p>
            </div>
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
            <div className="space-y-2">
              <Label>Numbering Mode</Label>
              <Select
                value={settings.partNumberMode}
                onValueChange={(v) => updateSetting("partNumberMode", v as "AUTO" | "MANUAL")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="AUTO">Auto (server assigns next number)</SelectItem>
                  <SelectItem value="MANUAL">Manual (user types each number)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Separator />
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="partPrefix">Prefix</Label>
                <Input
                  id="partPrefix"
                  value={settings.partNumberPrefix}
                  onChange={(e) => updateSetting("partNumberPrefix", e.target.value)}
                  placeholder="PRT-"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="partPadding">Zero-Padding Width</Label>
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
              </div>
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
        <Card>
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
                <label key={id} className="flex items-start gap-3 cursor-pointer">
                  <Checkbox
                    checked={settings[section.setting]}
                    onCheckedChange={(v) => updateSetting(section.setting, !!v)}
                    className="mt-0.5"
                  />
                  <div>
                    <p className="text-sm font-medium">{section.label}</p>
                    <p className="text-xs text-muted-foreground">{section.description}</p>
                  </div>
                </label>
              );
            })}
          </CardContent>
        </Card>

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
            <label className="flex items-start gap-3 cursor-pointer">
              <Checkbox
                checked={settings.emailNotifications}
                onCheckedChange={(v) => updateSetting("emailNotifications", !!v)}
                className="mt-0.5"
              />
              <div>
                <p className="text-sm font-medium">Email notifications</p>
                <p className="text-xs text-muted-foreground">
                  Email members about approvals, ECOs, mentions and file changes. Each member picks
                  which kinds they receive on their profile.
                </p>
              </div>
            </label>
            <Separator />
            <div className="space-y-2">
              <Label htmlFor="emailReplyTo">Reply-to address</Label>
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
            </div>
          </CardContent>
        </Card>

        <Button type="submit" disabled={saving} className="w-full sm:w-auto">
          <Save className="w-4 h-4 mr-2" />
          {saving ? "Saving..." : "Save All Settings"}
        </Button>
      </form>
    </PageContainer>
  );
}
