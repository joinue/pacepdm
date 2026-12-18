import { AdminIcon } from "@/components/icons";
import type { HelpCategory } from "../types";

export const workspaceAdmin: HelpCategory = {
  slug: "workspace-admin",
  title: "Workspace admin",
  blurb:
    "People, roles and permissions, single sign-on, custom fields, settings and the audit log.",
  icon: AdminIcon,
  articles: [
    {
      slug: "users-and-roles",
      title: "Users and roles",
      summary:
        "Change someone's role, deactivate or remove them, and see what the four default roles can do.",
      keywords: [
        "user management",
        "change role",
        "deactivate",
        "reactivate",
        "remove user",
        "last admin",
        "Admin",
        "Manager",
        "Engineer",
        "Viewer",
        "default roles",
      ],
      body: [
        {
          type: "p",
          text: 'Open your avatar menu, choose "Admin", then "Users". The page needs the "Manage users" permission. It lists everyone in the workspace with their role, status and the day they joined. Search by name or email, or narrow the list with "Status": "All", "Active", "Invited" or "Inactive". Sending invitations is covered in [Invite your team](/help/getting-started/invite-your-team).',
        },
        { type: "h2", text: "Change someone's role" },
        {
          type: "p",
          text: "Pick the new role from the dropdown in their row. It saves at once. You cannot give someone a role with a permission you don't hold yourself, and you cannot change your own role: your row shows it as a plain badge. The last active person with full access cannot be moved to a lesser role. You also cannot change the role of, deactivate or remove someone whose role has a permission you don't hold.",
        },
        { type: "h2", text: "Deactivate or remove someone" },
        {
          type: "steps",
          items: [
            'Click the "Active" badge in their row.',
            'Read the "Deactivate user" dialog and click "Deactivate".',
          ],
        },
        {
          type: "p",
          text: 'They are signed out at once and cannot sign back in. Any files they had checked out are released, and their files, parts, BOMs and ECOs stay as they are. To let them back in, click their "Inactive" badge. You cannot deactivate yourself or the last active person with full access.',
        },
        {
          type: "p",
          text: '"Remove from workspace", in the row\'s ⋯ menu, takes away their access, releases their check-outs, takes them out of approval groups and drops them from the user list. Their name stays on everything they did: files, parts, BOMs, ECOs, approvals and the audit log. To give them access again, invite them again; their earlier work is still theirs. For someone who has not accepted yet, the same menu item reads "Revoke invitation".',
        },
        { type: "h2", text: "The default roles" },
        {
          type: "p",
          text: 'Every workspace starts with four system roles. They are marked "System" and cannot be edited or deleted. Your workspace may have added its own: see [Custom roles](/help/workspace-admin/custom-roles).',
        },
        {
          type: "list",
          items: [
            "Admin holds every permission, including any added in later releases.",
            "Manager can do what Engineer can, and can also delete files and folders, manage folder access, approve ECOs, view the audit log, manage users and set up the project board. It cannot change workspace settings, roles, lifecycles or metadata fields.",
            "Engineer can view, upload, edit, check out, check in and change the state of files; create and edit folders; create and edit ECOs; create share links; update lead times; post updates; see and edit the project board; and manage issues.",
            "Viewer can view files and nothing else that needs a permission.",
          ],
        },
        {
          type: "note",
          text: "Some things need no permission at all: reading Updates, reading lead times, and reporting or commenting on an issue. A Viewer can do all of these.",
        },
      ],
      related: [
        "getting-started/invite-your-team",
        "workspace-admin/custom-roles",
        "workspace-admin/permissions",
        "vault/folder-access",
      ],
    },
    {
      slug: "custom-roles",
      title: "Custom roles",
      summary:
        "Make a role of your own by duplicating a default one or starting blank, and tick exactly the permissions it needs.",
      keywords: [
        "new role",
        "create role",
        "edit role",
        "duplicate role",
        "delete role",
        "role permissions",
        "privilege",
        "escalation",
      ],
      body: [
        {
          type: "p",
          text: 'Open your avatar menu, choose "Admin", then "Roles". Creating and editing roles needs the "Manage roles" permission. Each card on the "Roles & Permissions" page shows a role, how many users hold it and the first few of its permissions.',
        },
        { type: "h2", text: "Make a role" },
        {
          type: "steps",
          items: [
            'To start from a default role, click "View" on it and then "Duplicate", or click the copy button on any role card. The form opens with that role\'s permissions ticked and its name followed by "copy".',
            'To start blank, click "New Role".',
            'Fill in "Role Name" and, if you like, "Description".',
            'Tick the permissions under "Permissions". Each one says what it allows; the full list is in [What each permission allows](/help/workspace-admin/permissions).',
            'Click "Create".',
          ],
        },
        {
          type: "p",
          text: 'Then give the role to people from the Users page. Change a custom role later with "Edit", and save with "Update".',
        },
        { type: "h2", text: "You can only grant what you hold" },
        {
          type: "p",
          text: "A role you create or edit can only contain permissions your own role has. Anything else is greyed out with a lock and the line \"You can't grant a permission you don't hold.\" The same rule applies when you assign a role to someone, and when you choose the role for people who arrive through single sign-on. So nobody can hand out more than they have, themselves included.",
        },
        {
          type: "p",
          text: "Duplicating Admin gives you the permissions you hold, not a second Admin. Only someone with full access can make another full-access role. For the same reason you cannot edit or delete a role that has a permission you don't hold, and a full-access role cannot lose full access while every active admin holds it.",
        },
        {
          type: "note",
          text: 'Two permissions carry a warning sign: "Bypass folder access", which sees past every folder\'s access list, and "Manage roles", which is the route to every other permission. Grant them to as few roles as you can.',
        },
        { type: "h2", text: "Delete a role" },
        {
          type: "p",
          text: "Click the bin on the role's card and confirm. A role that anyone holds, including deactivated users, cannot be deleted: reassign them first. Nor can a role someone held when they were removed from the workspace, because their record keeps it. Role names are unique within the workspace.",
        },
      ],
      related: [
        "workspace-admin/permissions",
        "workspace-admin/users-and-roles",
        "vault/folder-access",
      ],
    },
    {
      slug: "permissions",
      title: "What each permission allows",
      summary:
        "Every permission a role can hold, with the description the role editor shows for it.",
      keywords: [
        "permission list",
        "access rights",
        "what can a role do",
        "file.edit",
        "audit.view",
        "admin.settings",
        "approve ECOs",
        "share links",
      ],
      body: [
        {
          type: "p",
          text: "These are the permissions in the role editor, with the description it gives each one. Default roles are covered in [Users and roles](/help/workspace-admin/users-and-roles). Folder access lists can narrow what a role sees in the vault: see [Folder access](/help/vault/folder-access).",
        },
        { type: "h2", text: "Files and folders" },
        {
          type: "list",
          items: [
            '"View files": open and download files the user has folder access to.',
            '"Upload files": add new files to a folder.',
            '"Edit files, BOMs, parts, and vendors": rename and edit metadata, and create or change BOMs, parts and vendors.',
            '"Delete files": move files to the recycle bin and restore them.',
            '"Permanently delete files": destroy a file in the recycle bin for good, including its stored contents. Cannot be undone. Only Admin holds it by default.',
            '"Check out files" and "Check in files": lock a file for editing, then upload a new version and release the lock.',
            '"Change lifecycle state": move a file between lifecycle states, subject to the workflow\'s approvals.',
            '"Create folders", "Edit folders" (rename and move) and "Delete folders" (remove a folder and everything in it).',
            '"Manage folder access": grant and revoke per-folder access for other users, across the workspace.',
            '"Bypass folder access": see and act on every folder regardless of its access list.',
          ],
        },
        { type: "h2", text: "Change orders and sharing" },
        {
          type: "list",
          items: [
            '"Create ECOs" and "Edit ECOs": raise a change order, change its contents and submit it.',
            '"Approve ECOs": marks the user as an approver for notifications. Who may sign a step is decided by the approval workflow and its groups.',
            '"Create share links": make public links to files and BOMs for people outside the workspace.',
          ],
        },
        { type: "h2", text: "Administration" },
        {
          type: "list",
          items: [
            '"Manage users": invite, deactivate and reassign users.',
            '"Manage roles": create and edit roles, limited to permissions the user already holds.',
            '"Manage workspace settings": workspace settings, SSO, approval workflows and approval groups.',
            '"Manage lifecycles": define lifecycle states and the transitions between them.',
            '"Manage metadata fields": define the custom fields available on files.',
            '"View the audit log": read the workspace\'s whole audit trail.',
          ],
        },
        { type: "h2", text: "Projects, lead times, updates and issues" },
        {
          type: "list",
          items: [
            '"See the project board": read every card, its weekly updates and history, and comment. Without it a person cannot be named on a card.',
            '"Edit project cards": create, change and archive cards, set their people and post weekly updates. Needs "See the project board".',
            '"Set up the project board": edit product lines, stages and the reporting schedule.',
            '"Update lead times", "Flag a lead time for review" and "Write lead-time notes". Everyone can read the lead-time page.',
            '"Post updates": tell the workspace what changed. Everyone can read Updates.',
            '"Manage issues": acknowledge an issue, set its owner, link the ECO or project that answers it, and close it. Everyone can report, read and comment.',
          ],
        },
      ],
      related: [
        "workspace-admin/custom-roles",
        "workspace-admin/users-and-roles",
        "vault/folder-access",
        "changes-and-approvals/approval-workflows",
      ],
    },
    {
      slug: "single-sign-on",
      title: "Single sign-on (SAML)",
      summary:
        "Send everyone with your company's email domain to your identity provider to sign in, set up from the SSO page without a support ticket.",
      keywords: [
        "SSO",
        "SAML",
        "identity provider",
        "IdP",
        "Okta",
        "Azure AD",
        "Entra",
        "JumpCloud",
        "DNS",
        "TXT record",
        "domain verification",
        "metadata",
      ],
      body: [
        {
          type: "p",
          text: 'PACE supports SAML single sign-on, set up per email domain. Open your avatar menu, choose "Admin", then "SSO". The page needs the "Manage workspace settings" permission. You need your identity provider\'s SAML metadata, and access to your domain\'s DNS.',
        },
        { type: "h2", text: "Set it up" },
        {
          type: "steps",
          items: [
            'Under "Add a domain", type the "Email domain" as a plain domain, such as acme.com.',
            'Choose the "Default role for new users", then click "Add domain".',
            'The domain\'s card shows a TXT record with a "Host" and a "Value". Add it at your DNS provider.',
            'Once the record has spread, usually a few minutes, click "Verify DNS".',
            'In your identity provider, create a SAML app and give it the "Entity ID" and "ACS URL" shown in Step 2 on the domain\'s card, each with a copy button. Some providers call them the Audience URI and the Reply URL.',
            'Export the SAML metadata from your identity provider. Paste its address into "Metadata URL", or paste the XML itself into "Metadata XML".',
            'Click "Activate SSO". The domain shows "Active".',
          ],
        },
        { type: "h2", text: "What changes for people" },
        {
          type: "p",
          text: 'From then on, anyone signing in with an address at that domain is sent to your identity provider. They can type their email on the sign-in page and click "Sign in with SSO", or sign in as usual and be redirected. People already in the workspace move over on their next sign-in; their history, approvals and check-outs stay. The page warns you how many before you activate.',
        },
        {
          type: "p",
          text: "Someone at the domain who signs in through your identity provider for the first time is added to the workspace with the default role you chose. You can change their role later on the Users page. Only a sign-in through your own identity provider adds someone: an account at the domain that uses a password is not added.",
        },
        {
          type: "note",
          text: "The default role is bounded like any role you assign: you can only pick one whose permissions you hold. If you pick a full-access role, the page warns you that everyone at the domain will be able to change roles, settings and approvals.",
        },
        { type: "h2", text: "Change or remove it" },
        {
          type: "p",
          text: "A domain can be used for SSO by one workspace only: the first to verify it. Adding a domain does not reserve it, so another workspace that types it in cannot keep you from verifying it. To change the metadata, remove the domain with the bin on its card and add it again. After removal, sessions already open keep working, and new sign-ins from that domain go back to passwords.",
        },
      ],
      related: [
        "workspace-admin/users-and-roles",
        "workspace-admin/custom-roles",
        "your-account/signing-in",
      ],
    },
    {
      slug: "metadata-fields",
      title: "Metadata fields",
      summary:
        "Add your own properties to every file, such as heat treatment or finish, and fill them in on the file's Properties tab. For issues only, see Workspace settings.",
      keywords: [
        "custom fields",
        "custom properties",
        "attributes",
        "file properties",
        "dropdown",
        "material",
        "finish",
        "units",
        "vendor",
        "project",
        "filter",
        "columns",
        "find by property",
      ],
      body: [
        {
          type: "p",
          text: 'Open your avatar menu, choose "Admin", then "Metadata". The page needs the "Manage metadata fields" permission. It lists every field with its type, and a dropdown\'s options or a number\'s unit. Metadata fields are for files only. Issues have up to two text fields of their own, such as a serial number, named in Admin, Settings, under "Issues".',
        },
        { type: "h2", text: "Add a field" },
        {
          type: "steps",
          items: [
            'Click "Add Field".',
            'Type a "Field name", for example Heat Treatment. Names are unique within the workspace.',
            'Choose a "Type": "Text", "Number", "Date", "Yes/No", "Dropdown", "Link", "Vendor" or "Project".',
            'For "Number", pick a "Unit" such as kg, mm or days, or type one the list lacks. It is shown beside every value.',
            'For "Dropdown", type each choice under "Options", using "Add option" for more.',
            'Click "Create".',
          ],
        },
        {
          type: "p",
          text: '"Vendor" picks from your Vendors list, and a vendor not on it yet can be added from the file by typing its name and choosing "Add". "Project" picks a project on the project board; someone who cannot open the board sees that a project is set, not which.',
        },
        {
          type: "p",
          text: "A new workspace starts with Material, Weight, Surface Finish, Tolerance Class, Drawing Number, Make/Buy, Project, Department and Notes. Each can be edited or deleted like any other field. Weight starts with no unit, so set the one your team uses.",
        },
        { type: "h2", text: "Fill them in" },
        {
          type: "p",
          text: 'Every field appears on each file in the vault, on the file panel\'s "Properties" tab under "Custom properties". Enter values and click "Save Properties". To clear a dropdown, vendor or project, choose "Not set" or "Clear". A value that does not fit its field, such as words in a number, is refused with a reason. Saving needs the "Edit files, BOMs, parts, and vendors" permission, and the values lock while the file is released or under review, or checked out by someone else.',
        },
        { type: "h2", text: "Find files by them" },
        {
          type: "p",
          text: 'On the search page, click "Filters", then "Property", and choose a field. Text and link fields take words the value contains; numbers and dates take a range, either end of which can be left open; dropdowns and Yes/No take one or more choices; Vendor and Project take one record. Any field can also be filtered on "has a value". Every property filter must hold, they search the whole vault, and while one is set only files are searched. Each result lists the values it matched on. Up to 50 files are listed, most recently changed first, with how many matched in all. "Save search" keeps property filters with the rest.',
        },
        {
          type: "p",
          text: "In the vault, \"Columns\" beside the search box shows up to four properties as columns in the file list; click a column's heading to sort by it. On a narrower screen, and on a phone, the values show under each file's name instead. The choice is kept in your browser, so each person picks their own. The vault's search box finds a file in the open folder by any property value as well as by its name.",
        },
        { type: "h2", text: "Change or delete a field" },
        {
          type: "p",
          text: "Click the pencil in a field's row to rename it, change a number's unit, or edit a dropdown's options. Renaming an option moves every file that chose it to the new name. Removing an option leaves it on the files that chose it until someone changes them. A number field with no unit can be given one at any time, but once a file holds a value in a unit, that unit is fixed: changing kg to lb would change what every value means. Add a new field in the new unit instead.",
        },
        {
          type: "p",
          text: "A field's type cannot change once it exists. To change it, delete the field with the bin in its row and add it again. Deleting a field removes it and its values from every file, and cannot be undone.",
        },
      ],
      related: [
        "vault/upload-files-and-folders",
        "vault/lifecycle-states",
        "workspace-admin/workspace-settings",
      ],
    },
    {
      slug: "workspace-settings",
      title: "Workspace settings",
      summary:
        "Your company name and logo, change control, part numbering, the optional sections, and notification email.",
      keywords: [
        "settings",
        "company name",
        "logo",
        "part number prefix",
        "numbering",
        "cost source",
        "ERP",
        "reopen released file",
        "sections",
        "turn off",
        "hide projects",
        "reply-to",
        "email notifications",
        "issue severity",
        "customer field",
        "issue fields",
        "serial number",
      ],
      body: [
        {
          type: "p",
          text: 'Open your avatar menu, choose "Admin", then "Settings". The page needs the "Manage workspace settings" permission. Once you change anything, a bar appears at the bottom of the screen and stays in view as you scroll: click "Save changes" to apply what you changed, or "Discard" to put everything back. Leaving the page with unsaved changes asks first. The logo is the exception and saves as soon as you pick it.',
        },
        { type: "h2", text: "Workspace" },
        {
          type: "p",
          text: '"Company Name" is the name shown across the app. Use "Upload logo" for a PNG, JPEG, WebP or GIF of up to 10 MB, shown beside the name for everyone, and on the share links your workspace sends. "Workspace ID" is fixed when the workspace is created.',
        },
        {
          type: "p",
          text: "\"Timezone\" is the workspace's clock. It decides what counts as today when PACE says a project is due or late, and when project reporting sends its reminders and digests. It is also the clock for anyone whose browser has not told PACE theirs. A new workspace starts with its creator's timezone. Each person can choose their own for how times are shown; see [Timezones](/help/your-account/timezones).",
        },
        { type: "h2", text: "File uploads" },
        {
          type: "p",
          text: 'Under "File Management", "Maximum Upload Size (MB)" is the largest file anyone can upload or check in, and "Allowed File Extensions" is a comma-separated list of the only types accepted, such as ".step, .pdf, .dwg". Both are checked before any bytes are sent, for new files and new versions alike, and the refusal names the limit. Leave either blank for no limit: every type, up to PACE\'s own 5 GB.',
        },
        { type: "h2", text: "Revisions" },
        {
          type: "p",
          text: "A revision continues in the scheme it starts in: A, B, C; 1, 2, 3; or R1, R2. To use numbers, give a file or part its starting revision when you create it. See [Revisions and versions](/help/vault/revisions-and-versions).",
        },
        { type: "h2", text: "Change control" },
        {
          type: "list",
          items: [
            '"Block self-approval" stops an approver from approving a change they raised. It is off by default. See [Self-approval](/help/changes-and-approvals/self-approval).',
            '"Released files can only be reopened from an ECO" stops the vault starting a new revision of a released file; the revision is started from the draft ECO instead. Either way a reopen asks for a reason.',
            '"Cost source" decides where unit cost is kept. Choose "External system" when an ERP owns cost: unit cost becomes read-only in PACE.',
          ],
        },
        { type: "h2", text: "Part numbering" },
        {
          type: "p",
          text: '"Numbering Mode" is "Auto", where PACE assigns the next number, or "Manual", where people type each one. "Prefix" and "Zero-Padding Width" shape the number, and the preview under them shows the first two, such as PRT-00001.',
        },
        { type: "h2", text: "Sections" },
        {
          type: "p",
          text: 'Turn off parts of the app your team does not use: "Projects", "Updates", "Lead Times" and "Issues". A section that is off is gone from the sidebar and search for everyone, sends no notifications, and its pages are closed. Nothing in it is deleted, and turning it back on brings it all back.',
        },
        { type: "h2", text: "Issues" },
        {
          type: "p",
          text: 'Shown while the Issues section is on. "Severities" is the list a report and triage offer, one per line, most severe first; up to 10, of up to 40 characters each. Leave it empty and issues are not ranked, so the field is not shown. An issue keeps a severity you later remove. Turn off "Ask which customer an issue came from" when your issues come from your own team: the field leaves the report and triage forms, and a customer already given still shows on its issue. Under "Issue fields", name up to two lines of text each issue can carry, such as "Serial number" or "Order number", of up to 120 characters each; they appear in the report, edit and triage forms and on the issue, and the search box on the Issues page finds an issue by them. Leave a name empty and that field is not shown. Renaming a field keeps what issues already hold in it; emptying its name hides those values until it is named again. These are separate from metadata fields: metadata fields are properties of files, set under Admin, Metadata, and never appear on an issue; issue fields appear only on issues.',
        },
        { type: "h2", text: "Notifications" },
        {
          type: "p",
          text: 'Turn off "Email notifications" to stop the workspace sending notification email. When it is on, each person chooses which kinds they get on their profile. "Reply-to address" is where replies to notification and invitation emails go; left empty, replies go nowhere.',
        },
        {
          type: "note",
          text: "Lifecycle states, approval workflows and approval groups have their own pages in Admin. See [Lifecycle states](/help/vault/lifecycle-states) and [Approval workflows](/help/changes-and-approvals/approval-workflows).",
        },
      ],
      related: [
        "getting-started/set-up-a-workspace",
        "changes-and-approvals/self-approval",
        "vault/lifecycle-states",
        "vault/revisions-and-versions",
      ],
    },
    {
      slug: "audit-log",
      title: "The audit log",
      summary:
        "Every change in the workspace, who made it and when, with search, filters and a CSV export.",
      keywords: [
        "audit trail",
        "history",
        "compliance",
        "who changed",
        "who downloaded",
        "export",
        "CSV",
        "ISO 9001",
        "activity log",
      ],
      body: [
        {
          type: "p",
          text: 'The audit log records every change to what the workspace can see: uploads, check-ins, state changes, ECOs and approvals, BOMs, parts, users, roles and settings. It also records downloads. Entries cannot be edited or removed. Open your avatar menu, choose "Admin", then "Audit Log".',
        },
        {
          type: "p",
          text: 'Reading it needs the "View the audit log" permission. Of the default roles, Admin and Manager hold it. Anyone who can open a file, part, ECO, BOM or issue can read that record\'s own history on its page without the permission; downloads appear only in the audit log.',
        },
        { type: "h2", text: "Reading an entry" },
        {
          type: "p",
          text: 'Each entry shows "When", "Who", the "Action", the "Record" with a link to it where it has a page, and "What happened" in a sentence. Changes PACE made by itself show "System" as the person. The newest entries come first; click "Load older entries" to go further back.',
        },
        { type: "h2", text: "Search and filter" },
        {
          type: "p",
          text: 'Type in "Search the log" to find a record by name or number. A search for a part number also finds the entries about the ECOs and BOMs that part is on and the files linked to it. Click "Filters" to narrow by "Action", "Entity", "User", "From" and "To". People who have since left the workspace are still in the "User" list. "Clear all" resets everything.',
        },
        { type: "h2", text: "Export" },
        {
          type: "p",
          text: 'Click "Export" to download a CSV of every entry that matches the current search and filters, not only the ones on screen. An export stops at the newest 10,000 entries and says so; narrow the dates to get the rest.',
        },
      ],
      related: [
        "workspace-admin/users-and-roles",
        "workspace-admin/permissions",
        "vault/revisions-and-versions",
      ],
    },
  ],
};
