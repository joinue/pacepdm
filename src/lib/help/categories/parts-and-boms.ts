import { PartsIcon } from "@/components/icons";
import type { HelpCategory } from "../types";

export const partsAndBoms: HelpCategory = {
  slug: "parts-and-boms",
  title: "Parts and BOMs",
  blurb: "The parts library, bills of materials, where-used, cost rollups and CSV imports.",
  icon: PartsIcon,
  articles: [
    {
      slug: "create-a-part",
      title: "Create a part",
      summary:
        "Add a part to the Parts Library with its number, starting revision and documents, and see what stays editable once it is released.",
      keywords: [
        "new part",
        "part number",
        "numbering",
        "prefix",
        "auto number",
        "manual number",
        "unit cost",
        "estimated cost",
        "category",
        "link file",
        "end item",
        "locked",
      ],
      body: [
        {
          type: "p",
          text: 'Parts live in the Parts Library. Click "New Part", fill in the form and click "Create Part". Creating and editing parts needs "Edit files, BOMs, parts, and vendors".',
        },
        { type: "h2", text: "Part numbers" },
        {
          type: "p",
          text: 'An admin sets how numbers are given in Admin, Settings, under "Part Numbering". In "Auto (server assigns next number)" mode, "Part Number" is optional: leave it blank and the next number is built from the "Prefix" and "Zero-Padding Width", such as PRT-00001. You can still type your own. In "Manual (user types each number)" mode a number is required. A number already in use is refused either way.',
        },
        { type: "h2", text: "The fields" },
        {
          type: "list",
          items: [
            '"Name" is required. "Description", "Material", "Unit" (EA if left blank) and "Notes" are optional.',
            '"Category" is Manufactured, Purchased, Standard Hardware, Raw Material or Sub-Assembly.',
            '"Unit Cost ($)" is what the part costs. "Est. Cost ($)" is an engineer\'s figure, used in BOM totals only where there is no unit cost. If an admin has set "Cost source" to an external system, Unit Cost is read-only and you use Est. Cost.',
            '"Revision" is where the part\'s revisions start. Leave it at A for new work, or type the revision the part already has elsewhere, such as D or 3. Later revisions continue in the same scheme.',
            "Click the image at the top of the form to give the part a thumbnail.",
          ],
        },
        { type: "h2", text: "Attaching documents" },
        {
          type: "p",
          text: 'On a new part, "Attach file (optional)" either uploads a file from your computer to the vault root ("Upload") or picks one already in the vault ("Link from Vault"). Give it a role: Drawing, 3D Model, Spec Sheet, Datasheet or Other. For an existing part, open it from the list and click + beside "Files". Each linked file shows its own revision and state, because a part and its drawing can sit at different revisions.',
        },
        { type: "h2", text: "Once a part is released" },
        {
          type: "p",
          text: "A new part starts at WIP. Its revision and state are set only when an ECO that carries the part releases its changes, never by hand. After a part leaves WIP, its number, name, description, category, material, weight, unit and end-item flag are locked for everyone except admins. Cost and notes stay editable. To change the design, raise an ECO for the part: see [Raise an ECO](/help/changes-and-approvals/raise-an-eco).",
        },
        {
          type: "note",
          text: 'Tick "End item" on the part\'s panel for anything you sell or ship on its own. Its BOM is then listed as a product on the Bill of Materials page, even if the part is also used inside another assembly.',
        },
      ],
      related: [
        "parts-and-boms/build-a-bom",
        "parts-and-boms/where-used",
        "parts-and-boms/import-a-bom",
        "vault/revisions-and-versions",
      ],
    },
    {
      slug: "build-a-bom",
      title: "Build a BOM",
      summary:
        "Create a bill of materials, add lines from the parts library or as sub-assemblies, and move it from Draft to Released.",
      keywords: [
        "bill of materials",
        "new BOM",
        "add item",
        "line",
        "quantity",
        "sub-assembly",
        "status",
        "draft",
        "in review",
        "baseline",
        "next revision",
        "compare",
      ],
      body: [
        {
          type: "p",
          text: 'BOMs live on the Bill of Materials page. Creating and editing them needs "Edit files, BOMs, parts, and vendors".',
        },
        {
          type: "image",
          shot: "bom-editor",
          alt: "A released BOM at Rev A with two lines, each showing its item number, part, quantity, unit and source revision, its status badge beside the name, and Add item in the header.",
        },
        { type: "h2", text: "Create the BOM" },
        {
          type: "steps",
          items: [
            'Click "New BOM".',
            'Under "Part it builds", search the parts library and pick the part this BOM makes. It is optional, but a BOM without a part cannot be listed as a product. A part is built by one BOM only.',
            'Give it a "Name" and click "Create BOM". It starts in Draft at Rev A.',
          ],
        },
        { type: "h2", text: "Add lines" },
        {
          type: "p",
          text: 'Click "Add item". The dialog has three tabs:',
        },
        {
          type: "image",
          shot: "bom-add-item",
          alt: 'The Add item dialog on its "From library" tab: a part search, then "Item #", "Qty", "Cost override" and "Vendor override".',
        },
        {
          type: "list",
          items: [
            '"From library": an existing part. If that part has a BOM of its own, the line becomes a sub-assembly linked to it.',
            '"New part": creates the part in the library and adds the line in one step, with "Create and add".',
            '"Sub-assembly": another BOM. BOMs that would make a loop are not offered.',
          ],
        },
        {
          type: "p",
          text: 'Set "Item #" (the next free number is filled in) and "Qty". "Cost override" and "Vendor override" are optional: left blank, the line follows the part\'s cost and vendor as they change. Edit a line in place with its pencil. Lines can be added and edited only while the BOM is Draft or In Review, and not while an ECO in progress carries it.',
        },
        { type: "h2", text: "Statuses" },
        {
          type: "p",
          text: "A BOM goes Draft, In Review, Approved, Released, then Obsolete: click its status badge, beside the name, and pick where it goes next. In Review and Approved can go back to Draft.",
        },
        {
          type: "list",
          items: [
            'Sending a BOM for review is refused while any line is linked to neither a part nor a sub-assembly. Use "Link to a part" on that line.',
            'Moving to Released or Obsolete needs "Approve ECOs". Releasing lists any lines that are not released. "Go back", or choose "Release anyway"; either way the list is kept on the BOM\'s history.',
            'Each release captures a baseline, a fixed snapshot of the lines, under "Baselines". "Capture baseline" takes one by hand.',
            "An ECO that carries the BOM releases it when the ECO's changes are released, from Draft, In Review or Approved.",
          ],
        },
        { type: "h2", text: "Revising a released BOM" },
        {
          type: "p",
          text: 'A released BOM is locked. Choose "Create next revision" from its ⋯ menu to make a Draft copy at the next revision. When that revision is released it supersedes the old one. Parent BOMs still in Draft move to the new revision; released parents keep the revision they were released with, and their line says a newer one is released.',
        },
        {
          type: "note",
          text: '"Compare" in the page header shows the lines added, removed and changed between any two BOMs.',
        },
      ],
      related: [
        "parts-and-boms/create-a-part",
        "parts-and-boms/cost-and-quantity-rollups",
        "parts-and-boms/import-a-bom",
        "changes-and-approvals/raise-an-eco",
      ],
    },
    {
      slug: "where-used",
      title: "Where a part or file is used",
      summary:
        "See every BOM, parent assembly and ECO that uses a part or a file before you change it.",
      keywords: [
        "where-used",
        "used in",
        "parent assembly",
        "references",
        "impact",
        "superseded",
        "related ECOs",
      ],
      body: [
        {
          type: "p",
          text: 'Open a part in the Parts Library and scroll to "Where used". It lists:',
        },
        {
          type: "list",
          items: [
            '"Used in BOMs": every BOM with a line for this part.',
            '"Parent assemblies": the assemblies above those BOMs, all the way up, with how many levels up each one sits.',
            '"Related ECOs": the change orders that have carried the part.',
          ],
        },
        {
          type: "p",
          text: 'Click a row to open that BOM, part or ECO. A part nothing references reads "Not used anywhere yet." If the list could not be loaded, the panel says so in red. Do not read that as unused: reopen the part to try again.',
        },
        { type: "h2", text: "Current and superseded revisions" },
        {
          type: "p",
          text: 'The BOM revisions in effect are listed. Older revisions of a BOM that has been revised sit behind "Show 2 superseded revisions" (with the real count). A part that appears only on superseded revisions reads "Not on any BOM in effect."',
        },
        { type: "h2", text: "For a file" },
        {
          type: "p",
          text: 'In the vault, a file\'s Properties tab has the same section. It adds "Represents BOM" when a BOM is linked to the file itself, and "Used in BOMs, through its parts" for the BOMs that use the parts the file documents. A drawing therefore shows up wherever its part does.',
        },
        {
          type: "note",
          text: "Check where-used before you raise an ECO. A released BOM keeps the revision of each line it was released with, and changes only through its own next revision.",
        },
      ],
      related: [
        "parts-and-boms/build-a-bom",
        "parts-and-boms/create-a-part",
        "changes-and-approvals/raise-an-eco",
      ],
    },
    {
      slug: "cost-and-quantity-rollups",
      title: "Cost and quantity rollups",
      summary:
        "How a BOM's flat total and its rollup through sub-assemblies are worked out, and what the warnings under them mean.",
      keywords: [
        "cost",
        "total cost",
        "rollup",
        "roll-up",
        "extended cost",
        "estimate",
        "cost override",
        "missing cost",
        "quantity",
        "options",
        "base cost",
        "export",
      ],
      body: [
        { type: "h2", text: "Where a line's cost comes from" },
        {
          type: "p",
          text: "Each line takes the first cost it finds, in this order:",
        },
        {
          type: "list",
          items: [
            'A "Cost override" typed on the line.',
            'The part\'s "Unit Cost".',
            "The part's \"Est. Cost\", an engineer's figure.",
          ],
        },
        {
          type: "p",
          text: 'A line with none of these has no cost. In the items table a cost taken from an estimate is marked "est.", and "Ext." is the unit cost times "Qty".',
        },
        { type: "h2", text: "The flat total" },
        {
          type: "p",
          text: 'The figure in the BOM\'s header and "Flat total" under the items table add up the lines on this BOM only. They do not open sub-assemblies.',
        },
        { type: "h2", text: "The rollup" },
        {
          type: "p",
          text: 'Open "Rollup (with sub-assemblies)" to walk the whole structure. Each sub-assembly line is expanded into its own BOM\'s lines, and quantities multiply down the tree: 2 of a sub-assembly that holds 4 screws counts as 8 screws. A path such as 1.2.3 shows where each line sits. Above the lines are "Total cost", "Leaf items", "Total lines" and "Max depth".',
        },
        { type: "h2", text: "Warnings" },
        {
          type: "list",
          items: [
            "Items missing unit cost: the total leaves those lines out, so it is too low.",
            "Items priced from an engineering estimate: part of the total is a guess, so it is not a figure to quote.",
            'Configurable options, such as a 110V and a 220V motor where one ships: the panel shows "Base cost" without them, and says what every variant would add.',
            'A line whose sub-assembly BOM has been deleted shows as "(missing sub-BOM)".',
          ],
        },
        {
          type: "p",
          text: '"Export" on a BOM writes its lines to CSV with "Unit Cost", "Cost Basis" (where each cost came from) and "Ext. Cost".',
        },
        {
          type: "note",
          text: 'If an admin sets "Cost source" to an external system in Admin, Settings, unit cost cannot be typed in PACE. It stays empty until a sync fills it, so totals lean on estimates and say so.',
        },
      ],
      related: [
        "parts-and-boms/build-a-bom",
        "parts-and-boms/create-a-part",
        "parts-and-boms/import-a-bom",
      ],
    },
    {
      slug: "import-a-bom",
      title: "Import a BOM from CSV",
      summary:
        "Add lines to one BOM from a spreadsheet, create many BOMs at once from a QuickBooks build list, or load the parts library.",
      keywords: [
        "import",
        "CSV",
        "spreadsheet",
        "Excel",
        "QuickBooks",
        "build list",
        "item master",
        "bulk",
        "upload BOM",
        "export",
      ],
      body: [
        {
          type: "p",
          text: 'Every import here needs "Edit files, BOMs, parts, and vendors".',
        },
        { type: "h2", text: "Lines into one BOM" },
        {
          type: "steps",
          items: [
            'Open a BOM in Draft or In Review and click "Import CSV".',
            'Pick a CSV. The first row that is not blank is read as headers. It needs a "Name" or a "Part Number" column. "Item #", "Qty", "Unit", "Description", "Material", "Vendor", "Unit Cost" and "Level" are read too, under common spellings such as "Qty." or "PN". Other columns are ignored.',
            "Check the preview. Nothing has been added yet. Rows that cannot be read, such as a quantity that is not a number, are listed by row number and will be skipped.",
            'Click "Import 12 lines" (with your count). Lines whose part number is in the parts library are linked to that part.',
          ],
        },
        {
          type: "p",
          text: 'A "Unit Cost" lands as a cost override on its line. A BOM\'s own "Export" file can be read back in, and its "Cost Basis" column stops the part\'s live cost being frozen onto every line.',
        },
        { type: "h2", text: "Many BOMs from a build list" },
        {
          type: "steps",
          items: [
            'On the Bill of Materials page, click "Import" and choose a QuickBooks build list CSV of up to 5 MB.',
            "The preview counts the BOMs, lines, parts and option lines, and lists rows that cannot be imported. Nothing is saved yet.",
            'Click "Import".',
          ],
        },
        {
          type: "p",
          text: "One file can define many BOMs. A line whose part number matches another BOM in the file becomes a sub-assembly of it. A BOM whose name already exists is skipped, so importing the same file twice is safe. Parts are matched by part number and updated, not duplicated. Imported BOMs start in Draft with no costs: the build list carries structure only.",
        },
        {
          type: "note",
          text: 'Imported BOMs are listed under "Top level" until someone ticks "End item" on the parts they build.',
        },
        { type: "h2", text: "Parts from a spreadsheet" },
        {
          type: "p",
          text: 'In the Parts Library, "Import CSV" adds or updates parts by part number. Each row needs a part number and a name. A QuickBooks item export is read too, with its costs and preferred vendors. "Import results" then lists what happened to each row. "Export CSV" writes the library out.',
        },
        {
          type: "p",
          text: 'A new part takes its "Revision" and "Lifecycle State" from the sheet, which is how a library already released in another system comes in. The state must be WIP, Released or Obsolete, in any capitalisation; a row with anything else is not imported, and a blank cell means WIP. A part already in the library keeps its revision and state, which change only by implementing an ECO. The audit log records how many new parts came in at each state other than WIP, and each part\'s history shows the import: a new part as created, and an existing one with what changed, from what to what.',
        },
      ],
      related: [
        "parts-and-boms/build-a-bom",
        "parts-and-boms/create-a-part",
        "parts-and-boms/cost-and-quantity-rollups",
      ],
    },
  ],
};
