import { ReleasesIcon } from "@/components/icons";
import type { HelpCategory } from "../types";

export const releases: HelpCategory = {
  slug: "releases",
  title: "Releases",
  blurb:
    "How work is released, how a released file is reopened, and how to share released documents outside the workspace.",
  icon: ReleasesIcon,
  articles: [
    {
      slug: "release-a-revision",
      title: "Release a revision",
      summary:
        "The ways a file, part or BOM becomes released in PACE, and what the Releases page records.",
      keywords: [
        "release",
        "released",
        "release changes",
        "implement",
        "implemented",
        "ECO",
        "release package",
        "ZIP",
        "manifest",
        "approve and release",
      ],
      body: [
        {
          type: "p",
          text: "Released means approved to build from. Files, parts and BOMs each have their own way there, and an ECO can release all three at once.",
        },
        { type: "h2", text: "A file on its own" },
        {
          type: "p",
          text: 'In the vault, move the file to Released through its lifecycle. By default that is "Approve & Release" from In Review, which needs approval. You need "Change lifecycle state". The file is then frozen, and its History tab records the release. See [Lifecycle states](/help/vault/lifecycle-states).',
        },
        { type: "h2", text: "Everything on an ECO" },
        {
          type: "steps",
          items: [
            'Open the approved ECO and click "Release changes". You need "Edit ECOs".',
            'Read the list under "This will release:". It names each part with the revision it will be released at, then each file and BOM. Anything already released and unchanged is left as it is.',
            'If something stops the release, such as a file still checked out, it is listed under "It cannot be released yet:" and the button stays disabled until it is fixed.',
            'Click "Release changes". Everything listed becomes Released and the ECO becomes Implemented.',
          ],
        },
        {
          type: "p",
          text: "This cannot be undone. A released revision stays released, and changing it again takes a new revision and a new ECO. A BOM on the ECO with lines that are not released is named in the dialog before you confirm.",
        },
        { type: "h2", text: "A BOM or a part" },
        {
          type: "p",
          text: 'A BOM can also be released from its own page, through its status badge, by someone with "Approve ECOs": see [Build a BOM](/help/parts-and-boms/build-a-bom). A part has no such route. Its revision and state change only when an ECO that carries it is released.',
        },
        { type: "h2", text: "The Releases page" },
        {
          type: "p",
          text: 'Each "Release changes" records a release, named after the ECO number, on the Releases page with its date, who released it and what it holds. A release is frozen: it keeps the parts, files and BOMs as they were released, and a later rename or deletion does not alter it. Open one to read why the change was made, taken from the ECO, and to "Download ZIP" or make a "Share link".',
        },
        {
          type: "note",
          text: "A file released on its own, without an ECO, is not on the Releases page. Its own History tab says when it was released.",
        },
      ],
      related: [
        "vault/lifecycle-states",
        "changes-and-approvals/raise-an-eco",
        "changes-and-approvals/approve-or-reject",
        "releases/share-outside-your-workspace",
      ],
    },
    {
      slug: "reopen-a-released-file",
      title: "Reopen a released file",
      summary:
        "Start the next revision of a released file, see what others keep seeing meanwhile, and take a reopen back.",
      keywords: [
        "reopen",
        "revise",
        "start a revision",
        "start revision",
        "unrelease",
        "cancel the reopen",
        "reason",
        "obsolete",
        "withdraw",
      ],
      body: [
        {
          type: "p",
          text: 'A released file is frozen. To change it, you reopen it for its next revision. You need "Change lifecycle state" and Edit access to the file\'s folder.',
        },
        { type: "h2", text: "From the vault" },
        {
          type: "steps",
          items: [
            'Open the file and choose "Start a revision…" from the ⋯ menu.',
            "Read the sentence at the top. It names the revision you are starting, the revision that stays released, the parts it is on, and how many share links keep serving it.",
            'Type a "Reason": what is changing, or the ECO it is for. It is required.',
            'Click "Start revision", then check the file out and make the change.',
          ],
        },
        {
          type: "p",
          text: "If your lifecycle needs approval to reopen, the request goes to the approvers with your reason, and the file stays Released until it is approved.",
        },
        { type: "h2", text: "From an ECO" },
        {
          type: "p",
          text: 'When your workspace has "Released files can only be reopened from an ECO" turned on, the vault refuses a reopen. Add the file to a draft ECO and click "Start revision" beside it there. The ECO\'s number and title stand in for the reason. This works in any workspace.',
        },
        { type: "h2", text: "What happens next" },
        {
          type: "list",
          items: [
            "The file keeps its released letter until the first check-in, which becomes the first version of the next revision. See [Revisions and versions](/help/vault/revisions-and-versions).",
            "The reason goes on the file's History tab, and everyone who can see the file's folder gets a \"Released file reopened\" notification.",
            "Share links and part packages keep handing out the released revision until the next one is released.",
            'Until something is checked in, "Cancel the reopen" puts the file back to Released at the same revision and release date. It needs no approval.',
          ],
        },
        {
          type: "note",
          text: 'Withdrawing a file is different. "Mark Obsolete" also asks for a reason, stops share links serving the file and drops it from part packages. The default lifecycle has no way back from Obsolete.',
        },
      ],
      related: [
        "vault/revisions-and-versions",
        "vault/lifecycle-states",
        "changes-and-approvals/raise-an-eco",
        "releases/share-outside-your-workspace",
      ],
    },
    {
      slug: "share-outside-your-workspace",
      title: "Share outside your workspace",
      summary:
        "Send a supplier a link to a part, file, BOM, release or a package of several, choose what it shows, and see who opened it.",
      keywords: [
        "share link",
        "supplier",
        "vendor",
        "external",
        "public link",
        "password",
        "expiry",
        "revoke",
        "warning",
        "out of date",
        "package",
        "RFQ",
        "several parts",
        "preliminary",
        "work in progress",
        "quote",
        "download",
      ],
      body: [
        {
          type: "p",
          text: 'A share link opens a read-only page that needs no PACE account. Creating and revoking links needs "Create share links".',
        },
        { type: "h2", text: "What you can share" },
        {
          type: "list",
          items: [
            'A part: "Share with supplier" in the "…" menu on the part\'s panel in the Parts Library. The page shows the part\'s released documents as they are when it is opened, so the link follows later revisions.',
            'A file: "Share link" in the file\'s ⋯ menu in the vault. It shows the last released version, and moves on only when a new revision is released.',
            'A BOM: "Share link" in the BOM\'s ⋯ menu. It shows the lines as they are when opened.',
            'A release: "Share link" on a release\'s page. It shows exactly what that ECO released, and never changes.',
          ],
        },
        {
          type: "p",
          text: 'On a part or release link, "View" on a document opens it over the page: a PDF, a picture, a 3D model or a text file. A SolidWorks document shows the preview picture saved in it, and only while the link shows its latest version. "View" works on view-only links too.',
        },
        { type: "h2", text: "Several parts in one link" },
        {
          type: "p",
          text: 'A package is a saved list of parts, files and BOMs that one link can carry, for a request for quote that covers many parts. Make one by ticking parts in the Parts Library or files in the vault and clicking "Share", or with "Add to package…" in the "…" menu on a part\'s panel. Add more to it the same way, choosing it instead of "New package".',
        },
        {
          type: "p",
          text: '"Packages" on the Shared page lists every package in the workspace. Open one to rename it, add a note the recipient sees, take items out, "Make a link", or "Delete package", which revokes its links. Make one link per supplier, so each has its own password, expiry and record of who opened it.',
        },
        {
          type: "p",
          text: 'The recipient sees each item as its own link would show it: a part with its released documents, a file at its released version, a BOM at the released revision. "Download all" gives one ZIP with a folder per part and a PACKAGE-CONTENTS.txt listing every part, revision and version. Anything you add to a package reaches every link to it at once, so if it already has links out, the warnings for what you add must be ticked first.',
        },
        { type: "h2", text: "Create a link" },
        {
          type: "steps",
          items: [
            "Open the share dialog from one of the places above. For a part, it says how many documents the link will include, and how many are withheld because they are not released or are obsolete.",
            'Pick the "Supplier (optional)" it is for from your Vendors, add a "Label (optional)" to tell links apart, choose an "Expiry" (Never, 24 hours, 7 days or 30 days), and set a "Password (optional)" if you want one.',
            'Leave "Allow viewers to download" ticked to show a download button: the file, the BOM as CSV, or the documents as a ZIP.',
            'Click "Create link". It is copied to your clipboard.',
          ],
        },
        { type: "h2", text: "Warnings before you create a link" },
        {
          type: "p",
          text: 'Above "Create link", the dialog says what is wrong with what you are about to send. A warning has to be ticked ("I have read this warning. Create the link anyway.") before the button works, and the audit log records what you were warned of.',
        },
        {
          type: "list",
          items: [
            "Nothing to show: a file or BOM with nothing released, or a part with no released documents. The recipient would open an empty page.",
            "Obsolete: the part, file or BOM has been made Obsolete.",
            "A change order that is approved or in review carries it, so what the link shows is about to change. This counts a change order on the part a file belongs to, and on a file that belongs to the part.",
            "A PDF or STEP that was checked in before the SOLIDWORKS drawing or model of the same name last changed. It may be an export of the older one.",
          ],
        },
        {
          type: "p",
          text: "Two things are mentioned without asking for a tick: a draft change order that lists what you are sharing, and a SOLIDWORKS drawing going out with no PDF, which a recipient without SOLIDWORKS cannot open. A release link has no warnings, because a release never changes.",
        },
        { type: "h2", text: "When something you shared is revised" },
        {
          type: "p",
          text: "A link shows the new revision as soon as it is released. Anyone who saved a copy before that is still working from the old one, so when a change order releases a new revision of something you shared, or makes it obsolete, you get a notification. It names what changed, says how many of your active links carry it and how many had already been opened, and opens the links that need attention on the Shared page.",
        },
        {
          type: "p",
          text: 'The recipient is told too. The next time they open the link, the page says "Revised since this link was last opened" with the date they last opened it, and on a part link each document released since then is marked "Revised". The page does not say why it changed.',
        },
        { type: "h2", text: "Restricted folders" },
        {
          type: "p",
          text: "A link never carries more than you can open. A part or release link leaves out any document in a folder you do not have access to, and the share dialog for a part says how many. This is checked every time the link is opened: if a document later moves into a folder you cannot open, the link stops showing it. If you leave the workspace or are deactivated, your links show only documents in folders without access rules.",
        },
        { type: "h2", text: "Work in progress" },
        {
          type: "p",
          text: 'A part or file link shows released work only, and a file never released reads as not available yet. To get a quote before release, tick "Include work in progress". Anything not released is then labelled PRELIMINARY on the page, and its downloaded filename starts with PRELIMINARY-. The choice is recorded in the audit log.',
        },
        { type: "h2", text: "Managing links" },
        {
          type: "p",
          text: '"Shared" in the sidebar lists every link you have made, with what it points at, when it was last opened, and buttons to copy, open or revoke it. "Expired or revoked" lists the ones that no longer work. If you can manage workspace settings, "Everyone\'s" lists every link in the workspace. A link sent to a supplier says "Sent to" and the supplier\'s name; click the name to list only the links sent to them. On a vendor\'s page in Vendors, "Links sent to this vendor" opens the same list.',
        },
        {
          type: "p",
          text: '"Needs attention" lists your links that need a look, and gives the reason on each:',
        },
        {
          type: "list",
          items: [
            '"Revised since last opened": something the link shows was released after it was last opened, so whoever has it may be working from an older copy.',
            '"Now obsolete": the part, file or BOM has been made Obsolete.',
            '"Not opened yet": nobody has opened it a week after it was made.',
            '"Expires soon": it stops working within a week.',
          ],
        },
        {
          type: "p",
          text: 'The share dialog lists a record\'s "Active share links" with their views, expiry and whether downloads are allowed. Click the view count to see each open, password attempt and download. "Revoke link" stops a link at once, and the recipient sees "Link revoked".',
        },
        {
          type: "note",
          text: "View only hides the download button, but a browser can still save a PDF, image or 3D model it displays. Do not rely on it to stop a file being copied.",
        },
      ],
      related: [
        "releases/release-a-revision",
        "releases/reopen-a-released-file",
        "parts-and-boms/create-a-part",
        "vault/lifecycle-states",
      ],
    },
  ],
};
