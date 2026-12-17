import { AlertTriangle } from "@/components/icons";
import type { HelpCategory } from "../types";

export const troubleshooting: HelpCategory = {
  slug: "troubleshooting",
  title: "Troubleshooting",
  blurb: "What the app's refusals and error messages mean, and what to do about each one.",
  icon: AlertTriangle,
  articles: [
    {
      slug: "file-wont-open",
      title: "A file will not preview",
      summary:
        "What the preview messages mean, which formats show in the browser, and how to open the rest.",
      keywords: [
        "preview not available",
        "couldn't render",
        "no preview",
        "blank preview",
        "viewer error",
        "DWG",
        "SolidWorks",
        "PDF",
        "corrupted",
        "thumbnail",
      ],
      body: [
        {
          type: "p",
          text: "The preview shows 3D models (STEP, IGES, STL, OBJ), PDFs, common images and plain text. Everything else is opened by downloading it. The full list is in [The 3D viewer and previews](/help/vault/the-cad-viewer).",
        },
        { type: "h2", text: "The messages" },
        {
          type: "list",
          items: [
            '"Preview not available for .xyz files": the format has no preview. Click "Download file" and open it in its own program.',
            '"In-browser preview isn\'t supported for .dwg files" (or .dxf): the same. Download it.',
            '"No preview extracted yet for this file": a SolidWorks file whose saved preview picture has not been read. Click "Try auto-extract", or "Upload thumbnail" to set a picture yourself.',
            '"No preview for this version": an older version of a SolidWorks file. The saved picture belongs to the current version, so download that version to open it.',
            '"This browser cannot show the PDF here.": click "Open the PDF" to open it in its own tab.',
            '"This file could not be loaded.": a text file failed to load. Close the panel, open it again, and download the file if it still fails.',
          ],
        },
        { type: "h2", text: "Couldn't render this model" },
        {
          type: "p",
          text: 'The 3D viewer read the file and could not draw it. Under the heading it gives the reason, or "The file could be empty, corrupted, or a format variant the viewer doesn\'t recognize." "File parsed, but contained no renderable meshes." means the file opened but held no geometry to draw.',
        },
        {
          type: "steps",
          items: [
            "Download the file and open it in your CAD program to check it is sound.",
            "Export it again as STEP. Some exporters write variants the viewer cannot read, and a fresh export usually fixes it.",
            "Check the new export in as a new version. See [Check out and check in](/help/vault/check-out-and-check-in).",
          ],
        },
        {
          type: "note",
          text: "A native SolidWorks file never shows in 3D in the browser. Upload a STEP export beside it so people, and anyone you share it with, can turn the model around.",
        },
      ],
      related: ["vault/the-cad-viewer", "vault/upload-files-and-folders"],
    },
    {
      slug: "upload-refused",
      title: "An upload was refused",
      summary: "The messages an upload stops with, from names and sizes to access, and what to do.",
      keywords: [
        "upload failed",
        "upload error",
        "too large",
        "file size",
        "storage limit",
        "file name",
        "already exists",
        "duplicate",
        "interrupted",
        "expired",
        "revision",
        "forbidden",
      ],
      body: [
        {
          type: "p",
          text: "The upload dialog shows the reason a file was refused. Find it below. The limits themselves are in [Upload files and folders](/help/vault/upload-files-and-folders).",
        },
        { type: "h2", text: "Name and revision" },
        {
          type: "list",
          items: [
            '"File names can be at most 255 characters", "File names cannot contain / or \\" and "File names cannot contain control characters": rename the file on your computer and upload it again.',
            '"A file with this name already exists in this folder": a folder holds one file per name. Upload it as the next version when the dialog offers to, or rename it.',
            'A starting revision that "uses a letter drawing standards reserve": I, O, Q, S, X and Z cannot be used. Pick the nearest permitted letter.',
            'A starting revision that "is not in a format that can be sequenced": use letters (A, B, C), a number (1, 2, 3) or a prefixed number (R1, R2).',
          ],
        },
        { type: "h2", text: "Size and connection" },
        {
          type: "list",
          items: [
            "A file can be up to 5 GB.",
            '"... is larger than N MB, the largest file this workspace accepts": your workspace sets its own limit. Upload a smaller file, or ask an admin to raise "Maximum Upload Size (MB)". See [Workspace settings](/help/workspace-admin/workspace-settings#file-uploads).',
            '"This workspace accepts only ... files": your workspace allows only the types it lists. Upload one of those, or ask an admin to change "Allowed File Extensions".',
            '"... is larger than PACE can store right now": nothing was uploaded. Write to us from the [help center](/help) and we will raise the limit.',
            '"The upload was interrupted. Check your connection and try again.": the connection dropped. Upload it again.',
            '"This upload expired. Upload the file again." and "The file has not finished uploading. Upload it again.": start the upload again from the dialog.',
          ],
        },
        { type: "h2", text: "Access and state" },
        {
          type: "list",
          items: [
            '"Forbidden": you can see the folder but do not have Edit access to it. See [Folder access](/help/vault/folder-access).',
            '"Forbidden: requires file.upload": your role does not include "Upload files". See [A permission was refused](/help/troubleshooting/permission-refused).',
            '"File is checked out by another user": you tried to add a version to a file someone else holds. Wait for them to check it in.',
            '"Cannot create a new version of a released/frozen file. Revise it first.": a released file does not take new versions until it is revised. See [Revisions and versions](/help/vault/revisions-and-versions).',
          ],
        },
      ],
      related: [
        "vault/upload-files-and-folders",
        "vault/folder-access",
        "troubleshooting/permission-refused",
      ],
    },
    {
      slug: "cant-find-a-file",
      title: "You cannot find a file",
      summary:
        "Why a file or folder is missing from the vault or from search: folder access, the trash, search terms and switched-off sections.",
      keywords: [
        "missing file",
        "file disappeared",
        "can't see folder",
        "hidden folder",
        "search",
        "no results",
        "deleted",
        "trash",
        "restore",
        "not found",
        "switched off",
      ],
      body: [
        { type: "h2", text: "It is in a folder you cannot see" },
        {
          type: "p",
          text: "A restricted folder is hidden from everyone without access, with its files. Search leaves its files out too, and says nothing about them. If a colleague can see a file and you cannot, ask someone who manages folder access to add you. See [Folder access](/help/vault/folder-access).",
        },
        { type: "h2", text: "It was deleted" },
        {
          type: "p",
          text: 'Deleted files go to the trash. Nothing in the trash is removed on a schedule. In the vault, click "Trash" in the toolbar to see deleted files, newest first, and restore one to the folder it came from. The "Trash" button shows only for people with the "Delete files" permission, so ask one of them if you do not see it. Deleted files do not appear in search.',
        },
        { type: "h2", text: "Search did not find it" },
        {
          type: "p",
          text: 'Search looks at the name, part number and description of files, folders, ECOs, parts and BOMs, at the number, title, customer and issue fields (such as a serial number) of issues, at projects by name and customer, and at vendors by name and contact. It does not read inside files, or what an issue\'s report says. An exact number (a part number, ISS-0042, a whole serial number) comes first. Press Ctrl+K (⌘K on a Mac) for quick search: it shows the four kinds that match best. Choose "See all results" for every match, on the search page. "No results found" with filters set usually means a filter is too narrow: clear the category or state and try again. Issues, projects and vendors are not searched while a category or state filter is set.',
        },
        { type: "h2", text: "The page is not there" },
        {
          type: "p",
          text: '"This page is not here" means the record was removed, or it belongs to a part of the app your workspace has switched off. Projects, Updates, Lead Times and Issues can each be switched off. A refusal such as "Issues is switched off for this workspace. An admin can turn it on under Admin → Settings." says which. See [Workspace settings](/help/workspace-admin/workspace-settings).',
        },
      ],
      related: ["vault/folder-access", "troubleshooting/permission-refused"],
    },
    {
      slug: "permission-refused",
      title: "A permission was refused",
      summary:
        'What "Forbidden: requires ..." means, which setting it names, and who can change your role.',
      keywords: [
        "forbidden",
        "403",
        "not allowed",
        "access denied",
        "permission denied",
        "requires",
        "role",
        "button missing",
        "greyed out",
      ],
      body: [
        {
          type: "p",
          text: 'What you can do in PACE is set by your role. Buttons for things your role does not allow are usually hidden. When an action is refused anyway, the message names the missing permission by its code, for example "Forbidden: requires file.upload".',
        },
        { type: "h2", text: "What the codes mean" },
        {
          type: "p",
          text: "Each code matches a permission on the role screen. The common ones:",
        },
        {
          type: "list",
          items: [
            'file.upload is "Upload files". file.edit is "Edit files, BOMs, parts, and vendors". file.delete is "Delete files".',
            'file.checkout and file.checkin are "Check out files" and "Check in files". file.transition is "Change lifecycle state".',
            'eco.create, eco.edit and eco.approve are "Create ECOs", "Edit ECOs" and "Approve ECOs".',
            'share.create is "Create share links". audit.view is "View the audit log".',
            'project.view is "See the project board".',
          ],
        },
        {
          type: "p",
          text: 'A bare "Forbidden" with no code is usually folder access: your role allows the action, but the folder gives you only View, or no access. See [Folder access](/help/vault/folder-access).',
        },
        { type: "h2", text: "Getting it changed" },
        {
          type: "p",
          text: 'Ask an admin. The built-in roles are Admin, Manager, Engineer and Viewer, and a workspace can add its own. A Viewer can open and download files but not change them. People with "Manage users" (Manager and Admin by default) can move you to another role. Changing what a role allows needs "Manage roles", which only Admin has by default. Nobody can give a role more than they hold themselves. See [Users and roles](/help/workspace-admin/users-and-roles) and [Custom roles](/help/workspace-admin/custom-roles).',
        },
        {
          type: "note",
          text: "Approving your own change is a separate rule. See [Self-approval](/help/changes-and-approvals/self-approval).",
        },
      ],
      related: [
        "vault/folder-access",
        "workspace-admin/users-and-roles",
        "workspace-admin/custom-roles",
      ],
    },
  ],
};
