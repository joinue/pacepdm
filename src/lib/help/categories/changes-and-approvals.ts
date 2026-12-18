import { EcosIcon } from "@/components/icons";
import type { HelpCategory } from "../types";

export const changesAndApprovals: HelpCategory = {
  slug: "changes-and-approvals",
  title: "Changes and approvals",
  blurb:
    "Report an issue, raise an ECO, route it to the right people, and release what it changes.",
  icon: EcosIcon,
  articles: [
    {
      slug: "issues",
      title: "Report and follow up an issue",
      summary:
        "Report a problem or a customer complaint to engineering, see who has it, and hear what was done about it.",
      keywords: [
        "issue",
        "problem report",
        "complaint",
        "customer complaint",
        "field failure",
        "defect",
        "bug",
        "PR",
        "NCR",
        "pick up",
        "won't fix",
        "reopen",
        "severity",
        "ISS",
      ],
      body: [
        {
          type: "p",
          text: "An issue is a problem reported to engineering: a customer complaint, a part that failed in the field, a drawing that is wrong. It does not change anything itself. It points at the ECO or project that does, and it is not done until someone says what happened.",
        },
        {
          type: "p",
          text: 'Anyone in the workspace can report an issue, read issues and reply on them. Picking one up, setting its owner, linking work and closing it need the "Manage issues" permission, which Engineer, Manager and Admin have by default.',
        },
        { type: "h2", text: "Report an issue" },
        {
          type: "steps",
          items: [
            'Open Issues in the sidebar and click "Report an issue".',
            'Write "What is wrong, in a line" and "What happened": what the customer said or what you saw, which machine or part, and how often.',
            'If you know it, pick the part, file or release it is about under "What it is about, if you know". Fill in "Customer" if it came from one, and a severity if your workspace uses them.',
            'Attach photos or files if they help, then click "Report".',
          ],
        },
        {
          type: "p",
          text: "Everyone who can manage issues is told straight away. The issue gets a number (ISS-0001) and shows as New. Until someone picks it up you can still edit or withdraw it from its page. After that your words stand as written, and more detail goes in a reply.",
        },
        { type: "h2", text: "Pick it up" },
        {
          type: "p",
          text: 'On a New issue, "Pick up" makes you its owner and marks it Acknowledged. "Change", beside "Who has it", sets the owner, the severity, the customer and what it is about. Naming an owner on an issue nobody had picked up does the same as "Pick up". Either way, the person who reported it is told that someone has it.',
        },
        { type: "h2", text: "Link the work that answers it" },
        {
          type: "p",
          text: 'Under "Work that answers this", "Link work" attaches an existing ECO or a project on the board. "Start an ECO" and "Start a project" open that record\'s own form filled in from the issue, and link it back when it is saved.',
        },
        {
          type: "p",
          text: "The issue stays open while the work goes on, and reads In progress while linked work is live. When the work finishes or stops, the issue's owner is told, so they can close the issue. Unlinking work does not change the work itself.",
        },
        { type: "h2", text: "Close it" },
        {
          type: "list",
          items: [
            '"Resolve" asks "What was done". The person who reported it is sent exactly what you write, so say it in words they can pass on to a customer.',
            '"Won\'t fix" asks "Why it will not be fixed", and sends that the same way.',
          ],
        },
        {
          type: "p",
          text: 'The reporter, or anyone who can manage issues, can "Reopen" a closed issue with a reason. It goes back to its owner, and the reason is added as a reply. A closed issue takes no new replies until it is reopened.',
        },
        { type: "h2", text: "Finding issues" },
        {
          type: "p",
          text: 'The list has five tabs: "New", "Being handled", "Closed", "Reported by me" and "Assigned to me". "Search every issue" looks across all of them, by number, title, customer and your workspace\'s own issue fields. Issues also turn up in the search at the top of every page.',
        },
        { type: "h2", text: "Setting issues up" },
        {
          type: "p",
          text: 'An admin sets what a report asks for in Admin, then "Settings", under "Issues": the severities to choose from (one per line, most severe first), whether to ask which customer an issue came from, and up to two fields of your own, such as a serial number or an order number. A workspace that does not use Issues can switch the section off on the same page.',
        },
      ],
      related: [
        "changes-and-approvals/raise-an-eco",
        "projects/the-board",
        "workspace-admin/workspace-settings",
      ],
    },
    {
      slug: "raise-an-eco",
      title: "Raise an ECO",
      summary:
        "Create a change order, list the parts, files and BOMs it changes, submit it, and release the changes once it is approved.",
      keywords: [
        "engineering change order",
        "change request",
        "ECR",
        "affected items",
        "submit for review",
        "release changes",
        "implement",
        "ECO status",
      ],
      popular: true,
      body: [
        { type: "h2", text: "Create the ECO" },
        {
          type: "steps",
          items: [
            'Open ECOs from the sidebar and click "New ECO".',
            'Give it a "Title". "Description", "Reason for Change", "Change Type" and "Priority" are optional and can be filled in later.',
            'Click "Create ECO". It gets the next number (ECO-0001, ECO-0002 and so on) and opens on its "Affected Items" tab.',
          ],
        },
        {
          type: "p",
          text: 'Creating an ECO needs the "Create ECOs" permission. Editing one, adding items and submitting it need "Edit ECOs". The Engineer, Manager and Admin roles have both; Viewer has neither.',
        },
        { type: "h2", text: "Add the affected items" },
        {
          type: "p",
          text: 'Click "Add Item" and pick a "Part", a "BOM" or a "File". A part is the better choice when there is one: its linked drawings, models and specs are released with it. Set what the ECO does to the item ("Add", "Modify" or "Remove") and, if you like, a reason. For a part you can name the "To Revision", or leave it blank and PACE fills in the next revision when you submit.',
        },
        {
          type: "p",
          text: 'Make the change before you submit. Start the new revision, check in the new version, then submit. A released file on a draft ECO shows a "Start revision" button that reopens it for this ECO. See [Check out and check in](/help/vault/check-out-and-check-in).',
        },
        {
          type: "note",
          text: "Fields and items can only be changed while the ECO is a Draft. Submitting locks its files and any BOM it carries until it is released or rejected.",
        },
        { type: "h2", text: "Submit it" },
        {
          type: "p",
          text: 'Click "Submit for Review". PACE refuses an ECO with no items, one where nothing has changed since the last release, and one with a file that is checked out, in the trash or otherwise not ready. Each problem is listed on the ECO so you can fix it and try again. Where it goes next depends on your workspace: see [Approval workflows](/help/changes-and-approvals/approval-workflows).',
        },
        { type: "h2", text: "Statuses" },
        {
          type: "list",
          items: [
            '"Draft": being written. Can be edited or deleted.',
            '"Submitted" and "In Review": waiting for a decision.',
            '"Approved": ready to release. Nothing has changed in the vault yet.',
            '"Rejected": sent back. "Reopen as Draft" makes it editable again, or you can delete it.',
            '"Implemented": its changes are released.',
            '"Closed": done. A closed ECO stays as the record of what it released, so it cannot be deleted. A draft or a rejected ECO can be.',
          ],
        },
        {
          type: "p",
          text: 'On an approved ECO, "Release changes" lists the parts (with the revision each becomes), files and BOMs it will release. Confirming moves them to Released, records a release, and marks the ECO "Implemented". It cannot be undone: changing a released revision again takes a new revision and a new ECO. The release holds only Released files: a drawing linked to a part but still in work, or obsolete, is left out. If the release record could not be built, the changes are still released and a warning says so; "Rebuild release" at the top of the ECO builds it from the files as they are now. Click "Close" when you are finished with it.',
        },
      ],
      related: [
        "changes-and-approvals/approval-workflows",
        "changes-and-approvals/approve-or-reject",
        "vault/revisions-and-versions",
        "vault/lifecycle-states",
      ],
    },
    {
      slug: "approval-workflows",
      title: "Approval workflows",
      summary:
        "How an admin decides who approves ECOs and file releases: approval groups, ordered steps, approval modes and deadlines.",
      keywords: [
        "approval group",
        "approval step",
        "approvers",
        "sign off",
        "signature",
        "routing",
        "majority",
        "deadline",
        "workflow trigger",
      ],
      body: [
        {
          type: "p",
          text: 'Workflows and approval groups are under Admin, in "Workflows" and "Approval Groups". Both need the "Manage workspace settings" permission, which only the Admin role has by default.',
        },
        {
          type: "p",
          text: 'A new workspace starts with a group called "Approvers", holding the person who created the workspace, and a workflow called "Standard ECO Approval" that sends every submitted ECO to that group. Add your approvers to the group before anyone submits an ECO.',
        },
        { type: "h2", text: "Set up a group" },
        {
          type: "steps",
          items: [
            'In "Approval Groups", click "New Group" and give it a "Group Name".',
            'Use "Add Member" to add each person who signs for it.',
          ],
        },
        {
          type: "p",
          text: "A group that a workflow step uses is archived instead of deleted, so past approvals still name it. You can restore it later.",
        },
        { type: "h2", text: "Build a workflow" },
        {
          type: "steps",
          items: [
            'In "Workflows", click "New Workflow" and name it.',
            'Click "Add Step". Pick the "Approval Group", the "Approval Mode", a "Signature Label" (what the approver signs as, such as "Design Verified") and, if you want one, a "Deadline (hours, optional)".',
            "Add more steps if you need them. They run in order: step 2 opens when step 1 is approved.",
            'Click "Assign" and choose what starts the workflow. "ECO Event" offers "ECO Submitted" and "ECO In Review". "File Transition" attaches it to a lifecycle transition in the vault.',
          ],
        },
        {
          type: "image",
          shot: "admin-workflows",
          alt: "Admin, Approval Workflows: a workflow with one step, Approvers on Any one member, assigned to the file transition from In Review to Released.",
        },
        {
          type: "list",
          items: [
            '"Any one member": the first approval completes the step.',
            '"All members": everyone in the group has to approve.',
            '"Majority": half the group, rounded up, has to approve.',
          ],
        },
        {
          type: "p",
          text: "For the last two, PACE counts the group's members when the request starts. Adding someone to the group later does not change a request already open. One rejection on any step rejects the whole request.",
        },
        {
          type: "p",
          text: 'When a step passes its deadline, its approvers get an overdue reminder. A workflow marked inactive with "Deactivate" is not used until you activate it again. A lifecycle move it approves does not run while it is inactive: turn it back on, or remove it from that move. A workflow still assigned to a move cannot be deleted, and neither can the move, until you remove the workflow from it, so taking away the approval on a move is always a step someone chooses.',
        },
        { type: "h2", text: "With no ECO workflow" },
        {
          type: "p",
          text: 'If no active workflow is assigned to ECOs, anyone with the "Approve ECOs" permission decides an ECO on the ECO itself, in one step. Everyone holding that permission is notified when one is submitted. The ECO\'s "Approval" tab says which of the two ways your workspace works.',
        },
      ],
      related: [
        "changes-and-approvals/approve-or-reject",
        "changes-and-approvals/self-approval",
        "vault/lifecycle-states",
        "getting-started/invite-your-team",
      ],
    },
    {
      slug: "approve-or-reject",
      title: "Approve, reject or send back for rework",
      summary:
        "What a reviewer sees on the Approvals page, and what Approve, Reject and Rework each do to the ECO.",
      keywords: [
        "reviewer",
        "sign off",
        "needs my review",
        "my requests",
        "recall",
        "resubmit",
        "approval request",
        "decline",
      ],
      body: [
        {
          type: "p",
          text: 'Open Approvals from the sidebar. "Needs My Review" lists what is waiting for you, one entry per request, and the sidebar badge counts it. Once you have decided a step, it leaves your list, even while others in your group still have to. "My Requests" lists what you have submitted.',
        },
        { type: "h2", text: "Deciding a request" },
        {
          type: "p",
          text: 'Each request names the group you are signing for ("Group"), what you sign as ("Signs as"), and a due date if the step has one. You can decide it if you are a member of that group. Each person gets one decision per step.',
        },
        {
          type: "list",
          items: [
            '"Approve": a comment is optional, and you can @mention someone in it. If the step needs only one approval it is done, and the next step opens or, on the last step, the ECO becomes "Approved".',
            '"Reject": a reason is required. It rejects the whole request at once and the ECO becomes "Rejected". Its author can reopen it as a draft.',
            '"Rework": a comment saying what to change is required. The ECO goes back to "Draft" and its author is told. Submitting it again starts a fresh approval from step 1.',
          ],
        },
        {
          type: "p",
          text: "File release requests from the vault appear in the same list and work the same way.",
        },
        { type: "h2", text: "Deciding on the ECO itself" },
        {
          type: "p",
          text: 'If your workspace has no workflow assigned to ECOs, a submitted ECO appears in "Needs My Review" with "Open to decide", and you decide it on the ECO. "Approve" and "Reject" appear there for anyone with the "Approve ECOs" permission, as soon as the ECO is submitted. Approving asks for an optional comment and rejecting asks for a reason. The ECO\'s "Approval" tab then shows who decided it, when, and what they wrote.',
        },
        { type: "h2", text: "Your own requests" },
        {
          type: "p",
          text: 'Under "My Requests", "Recall" withdraws a request that is still pending. A recalled ECO goes back to "Draft". An ECO sent back for rework is changed and submitted again from the ECO itself.',
        },
        {
          type: "note",
          text: 'An approved ECO has not changed anything yet. Its changes are released when someone clicks "Release changes" on it. An approver can still reject it before then, which sends it back to its author.',
        },
      ],
      related: [
        "changes-and-approvals/raise-an-eco",
        "changes-and-approvals/approval-workflows",
        "changes-and-approvals/self-approval",
      ],
    },
    {
      slug: "self-approval",
      title: "Approving your own change",
      summary:
        "Whether the person who raised an ECO can approve it, and how an admin turns that off.",
      keywords: [
        "self-approval",
        "approve my own ECO",
        "separation of duties",
        "four eyes",
        "block self-approval",
        "author approval",
      ],
      body: [
        {
          type: "p",
          text: "By default, yes. If you hold the right to approve, you can approve an ECO you raised. On a small team the author is often the only approver at their desk, and a hard block would leave the change waiting.",
        },
        {
          type: "p",
          text: 'It is never hidden. When you approve your own ECO, the dialog says so before you confirm, and the ECO\'s "Approval" tab records that the approver is also the person who raised it.',
        },
        {
          type: "image",
          shot: "eco-approval",
          alt: "An implemented ECO's Approval tab: approved by the person who raised it, with a note that no approval workflow is assigned to ECOs.",
        },
        { type: "h2", text: "Turning it off" },
        {
          type: "steps",
          items: [
            'Go to Admin, then "Settings". This needs the "Manage workspace settings" permission.',
            'Under "Change Control", turn on "Block self-approval".',
          ],
        },
        {
          type: "p",
          text: 'With it on, the author of a request is refused when they try to approve or reject it, and the message names the setting. That applies on the ECO page, where the author is whoever created the ECO, and on the Approvals page, where it is whoever submitted the request. It also stops an author sending their own request back for rework. On an "All members" or "Majority" step the author is not counted at all, so the step needs everyone else in its group, or a majority of them. If the author is the only member of a step\'s group, the request is refused when it is submitted, saying so.',
        },
        {
          type: "p",
          text: "Turn it on once there are reliably two people who can decide a change.",
        },
        { type: "h2", text: "What still applies either way" },
        {
          type: "list",
          items: [
            'Deciding an ECO on the ECO itself needs the "Approve ECOs" permission.',
            "Deciding a step in a workflow needs membership of that step's approval group.",
            'Each person gets one decision per step. On an "All members" or "Majority" step with self-approval allowed, the author fills one seat at most, so other people still have to approve.',
          ],
        },
        {
          type: "p",
          text: 'The setting matters most on "Any one member" steps and on workspaces with no ECO workflow, where a single approval decides the ECO.',
        },
      ],
      related: [
        "changes-and-approvals/approval-workflows",
        "changes-and-approvals/approve-or-reject",
      ],
    },
  ],
};
