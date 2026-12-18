import { Compass } from "@/components/icons";
import type { HelpCategory } from "../types";

export const gettingStarted: HelpCategory = {
  slug: "getting-started",
  title: "Getting started",
  blurb: "Create a workspace, bring your team in, and get the first files into the vault.",
  icon: Compass,
  articles: [
    {
      slug: "set-up-a-workspace",
      title: "Set up a workspace",
      summary:
        "Sign up, confirm your email, and PACE creates a workspace with you as its Admin and a working release process already in place.",
      keywords: [
        "sign up",
        "register",
        "create account",
        "new company",
        "tenant",
        "confirmation email",
        "admin settings",
        "company name",
        "logo",
      ],
      popular: true,
      body: [
        {
          type: "p",
          text: "A workspace holds your company's files, parts, BOMs and ECOs. Whoever creates it becomes its first Admin. If your team already uses PACE, don't create a second one: ask someone there to invite you.",
        },
        { type: "h2", text: "Create the workspace" },
        {
          type: "steps",
          items: [
            'On the sign-up page, fill in "Your name", "Work email", "Company name" and "Password", then click "Create workspace". Your workspace is named after the company, and you can rename it later.',
            'Open the confirmation email and click its link. It works on any device. If it hasn\'t arrived, click "Send it again" and check your spam folder.',
            'Click "Confirm email" on the page the link opens. The workspace is then set up for you, which takes a few seconds; the page lists what it is creating, says when your workspace is ready, and takes you to Home. If setting up fails or takes too long, the page shows the details you signed up with and a "Try again" button. Trying again never creates a second workspace.',
          ],
        },
        { type: "h2", text: "What a new workspace already has" },
        {
          type: "list",
          items: [
            "The four default roles: Admin, Manager, Engineer and Viewer. You hold Admin.",
            'An empty vault, with a root folder named "Vault".',
            'A lifecycle named "Standard" with the states WIP, In Review, Released and Obsolete. See [Lifecycle states](/help/vault/lifecycle-states).',
            'An approval group named "Approvers", with you as its only member.',
            'Two approval workflows, "Standard Release Approval" and "Standard ECO Approval". Each is one step that any member of Approvers can decide. See [Approval workflows](/help/changes-and-approvals/approval-workflows).',
            "A starter set of file properties, such as Material, Weight and Drawing Number.",
          ],
        },
        {
          type: "note",
          text: 'Because you are the only member of Approvers, you approve every release and ECO until you add people to the group. Do that in Admin, under "Approval Groups".',
        },
        { type: "h2", text: "Settings worth a look first" },
        {
          type: "p",
          text: 'Open your avatar menu, choose "Admin", then "Settings". The page covers the workspace name and logo, file upload limits and allowed extensions, revision and release naming, change control, and part numbering. A new workspace starts with Projects, Updates, Lead Times and Issues switched off; turn on the ones your team wants under "Sections". Nothing in a switched-off section is deleted. Click "Save All Settings" when you\'re done.',
        },
        {
          type: "p",
          text: 'Home greets a new workspace by name with a "Getting started" checklist and a progress bar: choose your sections (Admins only), upload a file, release it, create a part, build a BOM, submit an ECO and invite a teammate (for people who can invite). Each step opens the action itself, and the ? beside it opens the article that walks through it. Opening "Sections" from the checklist ticks that step, even if you leave every section off. The card stays until every step is done or you close it with the ×, which it remembers on your account.',
        },
      ],
      related: [
        "getting-started/invite-your-team",
        "getting-started/your-first-upload",
        "changes-and-approvals/approval-workflows",
      ],
    },
    {
      slug: "invite-your-team",
      title: "Invite your team",
      summary:
        "Invite people from the Users page in Admin. Each person gets an email with a link to set a password.",
      keywords: [
        "add user",
        "add teammate",
        "invitation",
        "resend invite",
        "revoke invite",
        "change role",
        "deactivate",
        "remove user",
        "accept invitation",
      ],
      popular: true,
      body: [
        {
          type: "p",
          text: "Inviting people needs a role with permission to manage users. Of the default roles, Admin and Manager have it. Anyone else won't see the Users page.",
        },
        { type: "h2", text: "Send an invitation" },
        {
          type: "steps",
          items: [
            'Open your avatar menu, choose "Admin", then "Users".',
            'Click "Invite User".',
            'Fill in "Full Name" and "Email", choose a "Role", and click "Invite".',
          ],
        },
        {
          type: "p",
          text: 'The person shows as "Invited" until they open the email, set a password on the "Accept your invitation" page and click "Accept and continue". If they already have a PACE account, they are added straight away and the email tells them how to sign in.',
        },
        {
          type: "note",
          text: "You can only give someone a role whose permissions you hold yourself. A Manager can invite Engineers and Viewers, but not an Admin.",
        },
        { type: "h2", text: "When the link doesn't arrive or has expired" },
        {
          type: "p",
          text: 'Open the person\'s row menu on the Users page and choose "Resend invitation". Inviting the same address again does the same thing. To cancel an invitation, choose "Revoke invitation" from the same menu.',
        },
        { type: "h2", text: "Changing roles and access later" },
        {
          type: "p",
          text: 'Change someone\'s role from the "Role" column. Click their "Active" badge to deactivate them: they are signed out at once and can\'t sign back in. "Remove from workspace" is in the row menu. Every one of these changes is written to the audit log.',
        },
        {
          type: "note",
          text: "An account can be active in one workspace at a time. Someone still active in another company's workspace has to be deactivated there before they can join yours.",
        },
        {
          type: "p",
          text: "Folder permissions can narrow what a role sees in the vault. See [Folder access](/help/vault/folder-access).",
        },
      ],
      related: [
        "getting-started/set-up-a-workspace",
        "vault/folder-access",
        "changes-and-approvals/approval-workflows",
      ],
    },
    {
      slug: "your-first-upload",
      title: "Your first upload",
      summary:
        "Put a file in the vault, give it a part number and revision, and optionally link it to a part as you go.",
      keywords: [
        "upload file",
        "add file",
        "import drawings",
        "drag and drop",
        "new folder",
        "part number",
        "starting revision",
        "existing drawings",
        "migrate",
      ],
      body: [
        {
          type: "p",
          text: "Uploading needs a role that can upload files. Engineer, Manager and Admin can by default; Viewer can't, and won't see the \"Upload\" button.",
        },
        {
          type: "steps",
          items: [
            'Open Vault from the sidebar. Click "New folder" first if you want somewhere other than the root.',
            'Click "Upload", or drag files from your desktop onto the vault.',
            'For a single file, fill in what you know: "Part Number", "Category", "Description" and "Revision". Leave "Revision" at A for new work.',
            'To tie the file to a part, tick "Link this file to a part", pick an "Existing Part" or make a "New Part", and choose its "File Role", such as Drawing or 3D Model.',
            'Click "Upload".',
          ],
        },
        {
          type: "p",
          text: "The file starts as version 1 in WIP, checked in. To change it, check it out, edit, and check a new version in. See [Check out and check in](/help/vault/check-out-and-check-in).",
        },
        { type: "h2", text: "Bringing in drawings you already have" },
        {
          type: "p",
          text: 'A drawing that is already at Rev D elsewhere can start at D: type it in "Revision". Several files or a whole folder go up as a queue, and subfolders are created under the current folder as needed. The queue skips the per-file fields, so set part numbers and links afterwards from each file\'s panel.',
        },
        {
          type: "p",
          text: "Uploading a file whose name already exists in the folder offers to add it as the next version instead.",
        },
        {
          type: "note",
          text: "SolidWorks files only show their saved thumbnail. Upload a STEP export alongside each one if you want it to open in the 3D viewer. See [The CAD viewer](/help/vault/the-cad-viewer).",
        },
      ],
      related: [
        "vault/upload-files-and-folders",
        "vault/check-out-and-check-in",
        "vault/lifecycle-states",
      ],
    },
    {
      slug: "how-it-fits-together",
      title: "How files, parts, BOMs, ECOs and releases fit together",
      summary:
        "Files hold the documents, parts carry the numbers, BOMs list parts, and an ECO releases changes to any of them as one package.",
      keywords: [
        "data model",
        "overview",
        "relationships",
        "part files",
        "sub-assembly",
        "affected items",
        "release package",
        "release changes",
        "workflow",
      ],
      body: [
        { type: "h2", text: "Files and parts" },
        {
          type: "p",
          text: "Files live in the vault, each with its own versions, revision and lifecycle state. A part is a record in Parts with a part number, revision and cost. A part can have several files linked to it, each with a role such as Drawing, 3D Model or Spec Sheet. A part and its files can sit at different revisions.",
        },
        { type: "h2", text: "BOMs" },
        {
          type: "p",
          text: 'A BOM\'s lines are parts from your library. "Add item" lets you pick an existing part, create a new one, or add another BOM as a sub-assembly. The same sub-assembly BOM can sit under several top-level BOMs. Renaming a part or releasing a new revision of it shows on every BOM that uses it.',
        },
        { type: "h2", text: "ECOs" },
        {
          type: "p",
          text: "An ECO lists its affected items, and each one is a part, a BOM or a file. It moves from Draft through Submitted and In Review to Approved, with the approval decided by the workspace's ECO workflow. While it is out for approval, the BOMs it carries are locked against edits. See [Raise an ECO](/help/changes-and-approvals/raise-an-eco).",
        },
        { type: "h2", text: "Releases" },
        {
          type: "p",
          text: 'On an approved ECO, "Release changes" shows what will be released, then releases it. Parts move to the revision the ECO names, along with their linked files that are in WIP and checked in. Files on the ECO are released, and so are its BOMs. The ECO becomes Implemented, and the release is listed under Releases with a ZIP you can download.',
        },
        {
          type: "note",
          text: "A file can also be released on its own from its panel in the vault, through its lifecycle. That release shows in the file's History but not under Releases. See [Lifecycle states](/help/vault/lifecycle-states).",
        },
      ],
      related: [
        "changes-and-approvals/raise-an-eco",
        "vault/lifecycle-states",
        "vault/revisions-and-versions",
      ],
    },
    {
      slug: "keyboard-shortcuts",
      title: "Keyboard shortcuts",
      summary: "Every keyboard shortcut in PACE, and how to bring up the list inside the app.",
      keywords: [
        "hotkeys",
        "keys",
        "command k",
        "ctrl k",
        "cmd k",
        "search shortcut",
        "hide sidebar",
        "keyboard",
      ],
      body: [
        {
          type: "p",
          text: 'Press ? anywhere, or choose "Keyboard shortcuts" from your avatar menu, to see the list in the app. On a Mac, "Mod" below means ⌘. Everywhere else it means Ctrl.',
        },
        { type: "h2", text: "Anywhere" },
        {
          type: "list",
          items: [
            "Mod+K or /: search, or jump to a page.",
            "Mod+\\: show or hide the sidebar.",
            "?: show the shortcuts list.",
          ],
        },
        {
          type: "note",
          text: "/ and ? do nothing while you are typing in a field, so you can still type those characters.",
        },
        { type: "h2", text: "In search" },
        {
          type: "list",
          items: [
            "↑ and ↓: move through results.",
            "Enter: open the result.",
            "Mod+Enter: open the result in a new tab.",
            "Esc: close search.",
          ],
        },
        { type: "h2", text: "Forms and comments" },
        {
          type: "list",
          items: ["Enter: save a pop-up form.", "Mod+Enter: save or post from a text box."],
        },
        { type: "h2", text: "Image viewer" },
        {
          type: "list",
          items: ["← and →: previous or next image.", "Esc: close the viewer."],
        },
      ],
      related: ["getting-started/how-it-fits-together", "vault/the-cad-viewer"],
    },
    {
      slug: "your-home-page",
      title: "Your Home page",
      summary:
        "Home lists what is waiting on you and your team, what came back on what you asked, what you were working on, your projects, where changes stand, what is new, and what other people did to your work.",
      keywords: [
        "home",
        "dashboard",
        "needs you",
        "waiting on me",
        "what's new",
        "recent activity",
        "your work",
        "start page",
        "team queues",
        "your reports",
        "pick up where you left off",
        "recent files",
        "your projects",
        "change pipeline",
        "eco status",
        "customize home",
        "hide a section",
        "reorder",
        "start something",
        "quick actions",
        "getting started",
        "skip a step",
        "checklist",
      ],
      body: [
        {
          type: "p",
          text: "Home is built for the person reading it. What appears depends on what you are part of: the approval groups you are in, the work you own, and the sections your workspace has switched on. A section with nothing in it for you doesn't appear.",
        },
        { type: "h2", text: "Start something" },
        {
          type: "p",
          text: "A row of buttons at the top for the things people most often come to Home to begin: Upload files, New ECO and Report an issue. Each opens straight into its dialog. You see only the ones you are allowed to do, and Report an issue only when your workspace has Issues switched on.",
        },
        { type: "h2", text: "Getting started" },
        {
          type: "p",
          text: 'A new account sees one line above everything else: how many first steps are done and a link to the next one. "Show all" lists every step. A step your team will not use, such as ECOs, can be skipped from that list, and it no longer counts; "Bring back" under the list returns it. The line goes away by itself once every step is done or skipped, or when you close it with the X. To bring it back, switch Getting started on in Customize Home, which also returns any steps you skipped.',
        },
        { type: "h2", text: "Customize Home" },
        {
          type: "p",
          text: 'Click "Customize Home" at the bottom of the page to choose which sections you see and in what order. Switch a section off to hide it, and use the arrows to move it up or down. Getting started and Start something can be hidden but always stay at the top. Your choices are saved to your account, so they follow you to another browser. "Reset to default" puts Home back as it came.',
        },
        { type: "h2", text: "Needs you" },
        {
          type: "p",
          text: "Everything waiting on you, most urgent first and oldest first within each kind. Each row says how long it has waited and opens the place where you act on it.",
        },
        {
          type: "list",
          items: [
            "Approvals for an approval group you are in, and ECOs waiting for a decision when your workspace approves ECOs without a workflow and you can approve them. The same ones the Approvals page shows.",
            "Your ECOs that were sent back, or approved and waiting to be implemented, if you can edit ECOs.",
            "Files you have had checked out for a week or more. Teammates can't change them until you check them in.",
            "Open issues you own.",
            "Projects you lead that are due within two weeks or past their target date.",
          ],
        },
        {
          type: "p",
          text: 'The list shows twelve rows. When there are more, a link under it says how many and opens the full list. When nothing is waiting, Home says "Nothing is waiting on you."',
        },
        { type: "h2", text: "Team queues" },
        {
          type: "p",
          text: "Work that waits on a team rather than on one person. Each line gives a count and names the one that has waited longest. A line shows only if you can work that queue and something is in it:",
        },
        {
          type: "list",
          items: [
            "New issues nobody has picked up, if you can manage issues.",
            "Lead times someone asked to have checked, if you can edit lead times.",
            "ECOs approved two weeks ago or more and still not implemented, if you can edit ECOs.",
            "Files anyone has had checked out for 30 days or more, if you can check in someone else's file. Only files in folders you can open are counted.",
          ],
        },
        { type: "h2", text: "Your reports and requests" },
        {
          type: "p",
          text: "What came back on things you asked of others. An issue you reported shows here when there is news you haven't read, such as a reply, someone picking it up or it being closed. Opening the issue reads that news, and the issue drops off Home. A lead time you asked to have checked shows while it waits for an answer, and for a week after someone answers it.",
        },
        { type: "h2", text: "Pick up where you left off" },
        {
          type: "p",
          text: "The last six files, parts, BOMs and ECOs you changed in the last 30 days, newest first, each with the last thing you did to it. Anything deleted since, or in a folder you can no longer open, is left out.",
        },
        { type: "h2", text: "Your projects" },
        {
          type: "p",
          text: "Projects you lead or are a member of, soonest target date first, with their stage and how far the target date is from today. Archived projects and projects in a finished stage aren't listed. It shows when your workspace has Projects switched on and you can view projects. Six are listed; a link under them opens the board when there are more.",
        },
        { type: "h2", text: "Change pipeline" },
        {
          type: "p",
          text: "How many of your workspace's ECOs are in draft, submitted, in review, approved and rejected, and the one that has waited longest for a decision. It shows if you are in an approval group or created an ECO in the last 90 days. Click the counts to open the ECO list.",
        },
        { type: "h2", text: "What's new" },
        {
          type: "p",
          text: "Posts in Updates from the last 30 days that you haven't read, and releases from the last 30 days. Your own posts aren't listed. Click \"Mark as read\" on a post in Updates and it drops off Home.",
        },
        { type: "h2", text: "Recent activity" },
        {
          type: "p",
          text: 'Neither tab lists your own actions. "Your work" shows what other people did in the last 30 days to things you created, own, reported or lead. "Everyone else" shows the latest work by your teammates on files, parts, BOMs, ECOs, issues and projects. Changes to workspace settings aren\'t listed here; people who can view the audit log find them there. If nobody has touched your work, Home opens on "Everyone else". Home remembers your choice in the page address, so a reload keeps it.',
        },
        {
          type: "note",
          text: "A file in a folder you can't open is never named on Home.",
        },
      ],
      related: ["getting-started/set-up-a-workspace", "changes-and-approvals/approval-workflows"],
    },
  ],
};
