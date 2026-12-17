import { VendorsIcon } from "@/components/icons";
import type { HelpCategory } from "../types";

export const vendors: HelpCategory = {
  slug: "vendors",
  title: "Vendors and lead times",
  blurb: "Who supplies your parts, how to reach them, and the lead times your team quotes.",
  icon: VendorsIcon,
  articles: [
    {
      slug: "vendors",
      title: "Vendors",
      summary:
        "Keep a list of suppliers with their contact details, and link each one to the parts it supplies.",
      keywords: [
        "supplier",
        "manufacturer",
        "contact",
        "vendor part number",
        "unit cost",
        "primary vendor",
        "import",
        "csv",
        "logo",
        "delete vendor",
      ],
      body: [
        {
          type: "p",
          text: 'Open "Vendors" in the sidebar. The list shows each vendor\'s name, contact and website, and how many parts are linked to it. Click "Name" or "Parts" to sort, and use "Search vendors" to find one by name. Everyone can read the list. Adding, changing and deleting vendors needs the "Edit files, BOMs, parts, and vendors" permission.',
        },
        { type: "h2", text: "Add a vendor" },
        {
          type: "steps",
          items: [
            'Click "New Vendor".',
            'Fill in "Name". "Website", "Contact Name", "Contact Email", "Contact Phone" and "Notes" are optional.',
            "Add a logo if you have one.",
            'Click "Create".',
          ],
        },
        {
          type: "p",
          text: 'Two vendors cannot share a name. If a vendor has a website, "Get logo from website" in its "..." menu fetches the icon the site publishes.',
        },
        { type: "h2", text: "Import a list" },
        {
          type: "p",
          text: 'Click "Import CSV" and choose a file. The columns are name, website, contactName, contactEmail, contactPhone and notes, and only name is required. A name you do not have yet is created. A name you already have only gets its empty fields filled in, so importing the same file twice changes nothing.',
        },
        { type: "h2", text: "Link a vendor to a part" },
        {
          type: "p",
          text: 'Open the part and click + next to "Vendors". In "Add Vendor", pick the vendor or create one, and fill in "Vendor Part #", "Unit Cost ($)" and "Lead Time (days)" as you know them. Tick "Primary vendor (used for BOM cost rollup)" for the one whose cost counts in BOM totals. See [Create a part](/help/parts-and-boms/create-a-part).',
        },
        {
          type: "p",
          text: 'Click a vendor in the list to see its contact details and "Linked parts", with each part\'s vendor part number, cost and lead time.',
        },
        {
          type: "note",
          text: "A vendor that is linked to any part cannot be deleted. Remove it from those parts first. Renaming a vendor changes the name everywhere it is used.",
        },
      ],
      related: ["vendors/lead-times", "parts-and-boms/create-a-part", "parts-and-boms/build-a-bom"],
    },
    {
      slug: "lead-times",
      title: "Lead times",
      summary:
        "The Lead Times page lists the items you quote or order, their current lead time, who set it and when.",
      keywords: [
        "lead time",
        "delivery",
        "quote",
        "stale",
        "flag",
        "ask for a check",
        "needs attention",
        "export",
        "csv",
        "notes",
        "history",
        "options",
      ],
      body: [
        {
          type: "p",
          text: 'Open "Lead Times" in the sidebar. Each row is an item with its "Typical" and "Current" lead time, its notes, and when it was "Last updated" and by whom. Everyone in the workspace can read it, and the page updates by itself when someone else changes a value. If "Lead Times" is missing from the sidebar, an admin may have switched the section off (see [Workspace settings](/help/workspace-admin/workspace-settings)).',
        },
        {
          type: "note",
          text: "This page is separate from the lead time in days stored on a part's vendor link (see [Vendors](/help/vendors/vendors)). That one belongs to a part and a vendor. This page is the list your team quotes from.",
        },
        { type: "h2", text: "Find and export" },
        {
          type: "p",
          text: 'Search by item, description or notes. Under "Show", "Needs attention" narrows the list to lead times that are flagged for a check, never set, or older than 30 days. Click "Item", "Current" or "Last updated" to sort. "Export" downloads what is on screen as a CSV, filters included.',
        },
        { type: "h2", text: "Set a lead time" },
        {
          type: "p",
          text: 'With the "Update lead times" permission, pick a value from the "Typical" or "Current" dropdown on the row. Each change to the current lead time is stamped with your name and the time, kept in the row\'s "History", and sent to everyone in the workspace as a notification. To add a row, click "Add item" and fill in "Item", "Description" and "Typical lead time".',
        },
        {
          type: "p",
          text: 'The dropdowns offer a fixed list of values. To change it, click "Options", put one value per line, and click "Save". Removing a value leaves items that already use it unchanged. "Reset to defaults" puts the original list back.',
        },
        { type: "h2", text: "Notes and checks" },
        {
          type: "list",
          items: [
            'A note says why a lead time is what it is, such as a backorder or a special build. Open it from the row\'s "..." menu with "Add note" or "Notes". Writing one needs "Update lead times" or "Write lead-time notes".',
            'With "Flag a lead time for review", choose "Ask for a check" from the row\'s menu and say why if you like. Everyone who can update lead times is notified, and the flag stays on the row until one of them chooses "Checked, clear the flag" from the same menu.',
          ],
        },
      ],
      related: ["vendors/vendors", "projects/the-updates-feed", "workspace-admin/custom-roles"],
    },
  ],
};
