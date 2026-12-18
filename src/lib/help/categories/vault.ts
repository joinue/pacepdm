import { VaultIcon } from "@/components/icons";
import type { HelpCategory } from "../types";

export const vault: HelpCategory = {
  slug: "vault",
  title: "Vault",
  blurb: "Files and folders: uploading, check-out and check-in, revisions, states and access.",
  icon: VaultIcon,
  articles: [
    {
      slug: "upload-files-and-folders",
      title: "Upload files and folders",
      summary:
        "Add one file with its part number and revision, or drop in many files or a whole folder at once.",
      keywords: [
        "add file",
        "import",
        "drag and drop",
        "bulk upload",
        "duplicate",
        "file size",
        "limit",
        "5 GB",
        "starting revision",
        "category",
      ],
      body: [
        {
          type: "p",
          text: 'Open a folder in the vault and click "Upload", or drag files from your computer onto the folder listing. You need the "Upload files" permission and Edit access to the folder (see [Folder access](/help/vault/folder-access)).',
        },
        { type: "h2", text: "One file" },
        {
          type: "steps",
          items: [
            'Click "Upload" and pick a file, or drop it on the dialog.',
            'Leave "Category" alone and it is set from the extension. The placeholder shows what it will pick, for example "Auto-detect: 3D Model".',
            'Fill in "Part Number (optional)" and "Description (optional)" if you want them.',
            'Leave "Revision" at A for new work. For a drawing that already exists at a later revision elsewhere, type that revision (D, 3, R2) and the file starts there.',
            'To attach the file to a part, tick "Link this file to a part", pick an "Existing Part" or make a "New Part", and choose its "File Role".',
            'Click "Upload".',
          ],
        },
        {
          type: "p",
          text: 'Admins also see "Initial State". Choosing Released stores the file as released with no approval, for drawings already released somewhere else. The choice is recorded in the audit log.',
        },
        { type: "h2", text: "Several files or a folder" },
        {
          type: "p",
          text: "Pick several files, or drag a folder onto the vault, and the dialog becomes a queue with a line per file. Subfolders in a dropped folder are created under the current folder as needed. System files such as .DS_Store, Thumbs.db, desktop.ini and Office lock files are left out. Part numbers, descriptions and part links are only on the single-file form.",
        },
        { type: "h2", text: "When the name already exists" },
        {
          type: "p",
          text: 'A folder holds one file per name. Uploading a file whose name is taken offers to add it as the next version instead, with "Upload as Version 4" (or "Upload as version 4" and "Skip" in the queue). This needs no check-out, but it is refused when the existing file is released or checked out by someone else.',
        },
        { type: "h2", text: "Limits" },
        {
          type: "list",
          items: [
            "A file can be up to 5 GB. Storage can set a lower limit, and a file over it stops with a message naming the file and its size.",
            "A file name can be up to 255 characters and cannot contain / or \\.",
            "A starting revision cannot use I, O, Q, S, X or Z, and has to be letters, a number or a prefixed number such as R2.",
          ],
        },
        {
          type: "note",
          text: 'Uploading a SolidWorks file shows "This file will not preview in 3D". Upload a STEP export next to it so people can open the model. See [The 3D viewer and previews](/help/vault/the-cad-viewer).',
        },
      ],
      related: [
        "getting-started/your-first-upload",
        "vault/check-out-and-check-in",
        "vault/revisions-and-versions",
        "vault/the-cad-viewer",
      ],
    },
    {
      slug: "check-out-and-check-in",
      title: "Check out and check in",
      summary:
        "Check a file out to lock it while you edit, then check it in as a new version or undo the check-out.",
      popular: true,
      keywords: [
        "checkout",
        "checkin",
        "lock",
        "unlock",
        "locked",
        "edit a file",
        "new version",
        "undo checkout",
        "checked out by",
        "stale",
      ],
      body: [
        {
          type: "p",
          text: 'A check-out locks the file to you. Others can still open and download it, but they cannot check it out, and its properties are read-only for them until you check it in. The folder list shows "Checked out by you" or the name of whoever holds it.',
        },
        { type: "h2", text: "Check out and check in" },
        {
          type: "image",
          shot: "vault-file-menu",
          alt: "A folder in the vault with the menu of a WIP drawing open, listing Details, Download, Check Out, Change State, Rename, Move and Delete.",
        },
        {
          type: "steps",
          items: [
            'Open the file\'s ⋯ menu, in the folder list or on the file panel, and choose "Check Out". Checking out does not download the file.',
            "Download the file and make your changes.",
            'Back in the ⋯ menu, choose "Check In".',
            'Drop the changed file into the "Check In File" dialog, or click to browse.',
            'Add a "Comment" on what changed. Type @ to mention someone and they are notified.',
            'Click "Check In New Version". The file gets its next version number and the check-out is released.',
          ],
        },
        {
          type: "p",
          text: 'To give up a check-out without changes, open "Check In", leave the file box empty and click "Undo Check-Out". No version is written. The first check-in after a release also starts the next revision: see [Revisions and versions](/help/vault/revisions-and-versions).',
        },
        {
          type: "image",
          shot: "vault-checkin-dialog",
          alt: 'The Check In File dialog with no file dropped in yet, so its button reads "Undo Check-Out", and a box for a comment on what changed.',
        },
        { type: "h2", text: "Finding your check-outs" },
        {
          type: "p",
          text: 'The Home page has a "My checked-out files" card. It opens a list of every file you have checked out, across all folders, oldest first. Check-outs older than 7 days are counted as stale.',
        },
        { type: "h2", text: "When it is refused" },
        {
          type: "list",
          items: [
            '"File is already checked out": someone else holds it. Ask them, or an admin, to release it.',
            'A released or obsolete file cannot be checked out. Use "Start a revision…" first (see [Lifecycle states](/help/vault/lifecycle-states)).',
            "If the file was released while you held it, the check-in is refused. Undo your check-out instead.",
            "A file waiting on an approval, or listed on an ECO that is submitted, in review or approved, cannot be checked out or given a new version until that is decided.",
            "A checked-out file cannot change lifecycle state. Check it in first.",
          ],
        },
        { type: "h2", text: "Releasing someone else's check-out" },
        {
          type: "p",
          text: 'People with "Manage workspace settings" see "Unlock" on a file someone else has checked out. It cancels that check-out, discards anything not checked in, and notifies the person who held it.',
        },
        {
          type: "note",
          text: 'Checking out and in needs the "Check out files" and "Check in files" permissions and Edit access to the folder. Engineer, Manager and Admin have both permissions by default. Viewer does not.',
        },
      ],
      related: [
        "vault/revisions-and-versions",
        "vault/lifecycle-states",
        "vault/folder-access",
        "changes-and-approvals/raise-an-eco",
      ],
    },
    {
      slug: "revisions-and-versions",
      title: "Revisions and versions",
      summary:
        "A version is every check-in and a revision is a released step. How PACE numbers each, and when the revision moves.",
      keywords: [
        "rev",
        "revision letter",
        "version history",
        "restore",
        "roll back",
        "previous version",
        "reopen",
        "cancel reopen",
        "ASME Y14.35",
        "correct revision",
      ],
      body: [
        {
          type: "p",
          text: 'Every check-in adds a version (1, 2, 3). A revision (A, B, C) is a released step, and several versions are usually checked in under one revision before it is released. Lists show both as "Rev B · v3".',
        },
        { type: "h2", text: "When the revision moves" },
        {
          type: "p",
          text: 'A file released at Rev B and then reopened stays Rev B until something is checked in. The Properties tab says "Reopened for the next revision." The first version checked in after the release is the first version of Rev C. Restoring an older version counts as a check-in here.',
        },
        {
          type: "p",
          text: 'Until that first check-in, "Cancel the reopen" puts the file back to Released at Rev B, with its original release date. It needs no approval. Once a version is checked in, the reopen can no longer be cancelled.',
        },
        { type: "h2", text: "While the next revision is in work" },
        {
          type: "p",
          text: 'The Properties tab names the released revision and version. "Open released" previews it and "Download released" downloads it. The panel\'s main download button reads "Download work in progress" with the version number. Share links keep serving the released revision until the next one is released.',
        },
        { type: "h2", text: "How revisions count" },
        {
          type: "list",
          items: [
            "Letters skip I, O, Q, S, X and Z, which drawing standards reserve. After Y comes AA.",
            "Numbers count up and keep their zero padding, so 09 is followed by 10.",
            "A prefix with a number, such as R1, continues as R2.",
          ],
        },
        {
          type: "p",
          text: 'A file stays in the scheme it starts in, and there is no workspace-wide setting. To start at a later revision, type it in "Revision" when you upload. People with "Manage workspace settings" can fix a wrong revision with "Correct revision…" in the ⋯ menu, but only until the file is first released.',
        },
        { type: "h2", text: "Earlier versions" },
        {
          type: "p",
          text: 'The Versions tab lists every version with who uploaded it and when, and any of them can be downloaded. "Restore" makes an earlier version current by adding it as a new version, so nothing is overwritten. It is not offered while the file is checked out or released.',
        },
        {
          type: "note",
          text: "A part's revision and its documents' revisions are separate. A drawing can move to Rev C while its part stays at Rev B.",
        },
      ],
      related: [
        "vault/check-out-and-check-in",
        "vault/lifecycle-states",
        "changes-and-approvals/raise-an-eco",
      ],
    },
    {
      slug: "lifecycle-states",
      title: "Lifecycle states",
      summary:
        "The states a file moves through on its way to release, what each allows, and how to move a file between them.",
      keywords: [
        "WIP",
        "work in progress",
        "in review",
        "released",
        "obsolete",
        "frozen",
        "read-only",
        "change state",
        "transition",
        "revise",
        "release a file",
      ],
      body: [
        {
          type: "p",
          text: 'Each workspace starts with a lifecycle called "Standard". People with "Manage lifecycles" can change it under Admin, Lifecycle: add states, add transitions, and mark a transition "Requires approval". What follows are the defaults.',
        },
        { type: "h2", text: "The default states and moves" },
        {
          type: "list",
          items: [
            "WIP: where new files start. Files can be checked out and edited.",
            'In Review: reached with "Submit for Review", and sent back with "Return to WIP".',
            'Released: reached with "Approve & Release", which needs approval. A released file is frozen: it cannot be checked out, renamed or moved, and its properties are locked. It cannot be deleted either.',
            'Obsolete: reached from Released with "Mark Obsolete". Also frozen, and marked "Obsolete. Do not build from this." The default lifecycle has no way back.',
          ],
        },
        {
          type: "note",
          text: "The freeze, the released version and reopening all look for the states named Released, Obsolete and WIP. Keep those names if you edit the lifecycle.",
        },
        { type: "h2", text: "Moving a file" },
        {
          type: "p",
          text: 'Open the file. The moves out of its current state appear as buttons under the header, or use "Change State" in the ⋯ menu. A checked-out file cannot move. You need "Change lifecycle state".',
        },
        {
          type: "p",
          text: 'A move that needs approval says from whom. The file stays where it is and the panel shows "Waiting for approval" with an "Open Approvals" link. The file cannot be changed until the request is decided. A move whose approval workflow has been switched off does not run at all until someone turns it back on or removes it from the move. A move marked "Requires approval" with no workflow does not run until someone assigns one. See [Approval workflows](/help/changes-and-approvals/approval-workflows).',
        },
        { type: "h2", text: "Reopening or withdrawing a released file" },
        {
          type: "p",
          text: 'To change a released file, choose "Start a revision…" from the ⋯ menu. To withdraw it, use "Mark Obsolete" in "Change State". Both ask for a reason. The reason goes on the file\'s History tab and is sent to everyone who can see the file\'s folder. How the revision letter moves is in [Revisions and versions](/help/vault/revisions-and-versions).',
        },
        {
          type: "p",
          text: 'A workspace can turn on "Released files can only be reopened from an ECO" in Admin, Settings. The vault then refuses a reopen, and you start the revision from the ECO that changes the file. See [Raise an ECO](/help/changes-and-approvals/raise-an-eco).',
        },
      ],
      related: [
        "vault/revisions-and-versions",
        "changes-and-approvals/approval-workflows",
        "changes-and-approvals/approve-or-reject",
        "changes-and-approvals/raise-an-eco",
      ],
    },
    {
      slug: "the-cad-viewer",
      title: "The 3D viewer and previews",
      summary:
        "Which files open as a 3D model in the browser, what else previews, and why SolidWorks files show only a picture.",
      keywords: [
        "CAD viewer",
        "STEP",
        "STP",
        "IGES",
        "STL",
        "OBJ",
        "SolidWorks",
        "SLDPRT",
        "SLDASM",
        "SLDDRW",
        "DWG",
        "DXF",
        "PDF",
        "thumbnail",
        "rotate",
        "3D model",
        "section",
        "measure",
        "assembly",
      ],
      body: [
        {
          type: "p",
          text: 'Click a file to open its panel. The preview fills the left side; on a phone it is the "Preview" tab.',
        },
        { type: "h2", text: "What previews" },
        {
          type: "list",
          items: [
            "3D model: STEP (.step, .stp), IGES (.iges, .igs), STL and OBJ.",
            "PDF, in the page.",
            "Images: PNG, JPG, GIF, WebP, SVG and BMP.",
            "Text: TXT, CSV, MD, JSON and XML.",
            "SolidWorks (.sldprt, .sldasm, .slddrw): the preview picture saved in the file.",
            "DWG and DXF have no in-browser preview. Neither does anything not listed here: download it to open it.",
          ],
        },
        { type: "h2", text: "Using the 3D viewer" },
        {
          type: "p",
          text: 'Drag to turn the model, scroll to zoom and right-drag to pan. On a touch screen, one finger turns it and two fingers zoom and pan. The view fits the model when it loads. The expand button opens it in a full window. If a file cannot be read, the viewer says "Couldn\'t render this model" and gives the reason.',
        },
        {
          type: "list",
          items: [
            '"Front", "Top", "Right" and "Iso" turn the model to that view, and "Fit" brings all of it back into view.',
            '"Edges" draws the model\'s edges over it. It is on to begin with.',
            '"Section" cuts the model along X, then Y, then Z, then turns the cut off. The slider moves the cut.',
            '"Parts" lists the parts of a STEP or IGES assembly. The eye shows or hides a part, and "Only" shows it alone. "Show all" brings everything back.',
            '"Measure" (with a mouse) measures between two points. Each point snaps to the nearest corner of the model\'s surface, and the distance is approximate.',
          ],
        },
        {
          type: "p",
          text: "The overall size is shown in the top corner. STEP and IGES files give it in millimetres and inches. STL and OBJ files carry no unit, so their size is shown as numbers in an unknown unit.",
        },
        {
          type: "p",
          text: 'On a phone the preview shows the model\'s thumbnail and "View in 3D", which opens the model in a full window.',
        },
        {
          type: "p",
          text: "When a 3D file in work has no thumbnail, the first view saves a picture of the model as its thumbnail in the folder list.",
        },
        { type: "h2", text: "SolidWorks files" },
        {
          type: "p",
          text: 'A native SolidWorks file cannot be shown in 3D in a browser. PACE shows the preview picture SolidWorks saved in it. If there is none (the file was saved with "Save preview picture" off), use "Try auto-extract" or "Upload thumbnail" to set one. Thumbnails need the "Edit files" permission.',
        },
        {
          type: "p",
          text: "To make the model viewable, upload a STEP export alongside the SolidWorks file. The upload dialog reminds you. This matters for suppliers too: a share link shows the same previews.",
        },
        { type: "h2", text: "Exported copies" },
        {
          type: "p",
          text: 'PACE looks for the PDF of a SolidWorks drawing, and the STEP, IGES or STL of a part or assembly. A copy has the same name with a different extension, or is a document of the same part. A drawing with one PDF of the same name in its own folder shows that PDF in its preview. The line above it names the file shown, its revision and where it came from. Any other copy is a button above the preview, and "SOLIDWORKS preview" goes back to the saved picture.',
        },
        {
          type: "p",
          text: 'If a copy was checked in more than 30 minutes before the latest version of the SolidWorks file, it is marked "out of date". Export it again and check it in, or the PDF people read may not match the drawing.',
        },
        {
          type: "note",
          text: "A copy is its own file. It is offered only if you can open the folder it is in.",
        },
        {
          type: "note",
          text: "For an older version of a SolidWorks file there is no preview, because the saved thumbnail shows the current version. Download that version to open it.",
        },
      ],
      related: [
        "vault/upload-files-and-folders",
        "vault/revisions-and-versions",
        "getting-started/your-first-upload",
      ],
    },
    {
      slug: "folder-access",
      title: "Folder access",
      summary:
        "Restrict a folder to certain roles or people, and how levels, deny rules and sub-folders work.",
      keywords: [
        "permissions",
        "restrict",
        "private folder",
        "hide folder",
        "ACL",
        "deny",
        "allow",
        "contractor",
        "expires",
        "manage access",
        "lock icon",
      ],
      body: [
        {
          type: "p",
          text: "Folders are open by default: everyone in the workspace can see them, and what they can do is set by their role. Adding a rule to a folder restricts it to the roles and people you list.",
        },
        {
          type: "p",
          text: 'Rules can be set by people with "Manage folder access" (Manager and Admin by default) on any folder, and by anyone given the Admin level on a restricted folder.',
        },
        { type: "h2", text: "Add a rule" },
        {
          type: "steps",
          items: [
            'In the vault, open the folder\'s ⋯ menu and choose "Manage access".',
            'Under "Add rule", set "Principal type" to Role or User, then pick the role or person.',
            'Choose a "Level" and an "Effect".',
            'Optionally set "Expires" and a "Note". Leave "Apply to sub-folders" ticked to cover every folder below.',
            'Click "Add rule". The first rule on a folder asks "Restrict this folder?", because from then on everyone without a matching Allow rule loses access.',
          ],
        },
        {
          type: "image",
          shot: "folder-access-dialog",
          alt: "A folder's Manage access dialog with no rules yet: a note that the folder is public, and the Add rule form with principal type, role, level, effect, expiry and note.",
        },
        { type: "h2", text: "Levels and effects" },
        {
          type: "list",
          items: [
            "View: see the folder's files and download them.",
            "Edit: also upload, check out, check in, change state, rename and move.",
            "Admin: also manage this folder's own rules.",
            "Deny overrides Allow.",
            "A rule past its expiry date stops applying.",
          ],
        },
        {
          type: "note",
          text: 'Folder access only narrows what a role allows. Edit access does not let a Viewer upload, because the Viewer role lacks "Upload files".',
        },
        { type: "h2", text: "What people see" },
        {
          type: "p",
          text: "A restricted folder shows a lock on its icon. People without access do not see the folder or its files at all, in the vault, in a part's documents, in a release or in a ZIP. The Admin role sees every folder regardless of rules. A share link carries only what the person who made it can open (see [Share outside your workspace](/help/releases/share-outside-your-workspace)).",
        },
        {
          type: "p",
          text: '"Manage access" lists only the rules set on that folder. A folder with none can still be restricted by a rule on a parent folder.',
        },
      ],
      related: [
        "getting-started/invite-your-team",
        "vault/upload-files-and-folders",
        "vault/check-out-and-check-in",
      ],
    },
  ],
};
