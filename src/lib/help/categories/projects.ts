import { ProjectsIcon } from "@/components/icons";
import type { HelpCategory } from "../types";

export const projects: HelpCategory = {
  slug: "projects",
  title: "Projects",
  blurb:
    "The project board, weekly updates on each card, the Updates feed, and setting the board up.",
  icon: ProjectsIcon,
  articles: [
    {
      slug: "the-board",
      title: "The project board",
      summary:
        "A card for each engineering project, in a column for its product line. How to add a card, read it and move it.",
      keywords: [
        "projects",
        "card",
        "kanban",
        "column",
        "product line",
        "stage",
        "health",
        "target date",
        "lead",
        "contributors",
        "archive",
        "move card",
      ],
      body: [
        {
          type: "p",
          text: 'Open "Projects" in the sidebar. Each column is a product line, and each card is a project. A column shows only once it has a project in it. Seeing the board needs the "See the project board" permission, which the Viewer role does not hold. If "Projects" is missing from your sidebar for everyone, an admin may have switched the section off (see [Workspace settings](/help/workspace-admin/workspace-settings)).',
        },
        { type: "h2", text: "What a card shows" },
        {
          type: "list",
          items: [
            "The project's name, and its type when the workspace has more than one.",
            'Its stage and its health: "On track", "At risk" or "Blocked". "Sourced" and "Accessory" show when they apply.',
            'The target date. Once the date has moved after the first weekly update, the original shows beside it as "(was ...)".',
            "The lead and contributors, as avatars.",
            'How long since the last weekly update, for example "Updated 3 days ago", and "Update overdue" when this week\'s is late.',
          ],
        },
        {
          type: "p",
          text: "Click anywhere on a card to open it. The panel has the facts, the stage's exit criteria if it has any, this week's update form, the updates before it, and a history of every change to the date, health and stage.",
        },
        { type: "h2", text: "Add a project" },
        {
          type: "steps",
          items: [
            'Click "New project", or the + at the top of a column.',
            'Fill in "Name", "Product line", "Type", "Stage", "Lead" and "Target date". The lead is the person who owns the weekly update.',
            'Add "Contributors", and optionally "Customer (optional)", "Built or sourced (optional)", "This is an accessory" and "Description (optional)".',
            'Click "Create project".',
          ],
        },
        {
          type: "p",
          text: 'Creating, changing and archiving cards needs "Edit project cards". It is not per card: anyone who holds it can change any card. Only people who can see the board can be named as a lead or contributor.',
        },
        { type: "h2", text: "Move a card" },
        {
          type: "p",
          text: 'Cards move from the "..." menu on the card, not by dragging. It has "Move to product line", "Move to stage" and, where there is more than one type, "Change type". In the open card, "Move to stage..." does the same. If the type asks for sign-off, a dialog asks "Approved by" before the move goes through. The person named is told, and the move is recorded on the card. The dialog also shows what it takes to leave the current stage. Nothing is enforced: any stage can move to any other.',
        },
        {
          type: "p",
          text: 'To take a card off the board, open it and click "Archive". Its updates and history are kept, and "Restore to the board" brings it back.',
        },
      ],
      related: ["projects/weekly-updates", "projects/board-setup", "projects/the-updates-feed"],
    },
    {
      slug: "weekly-updates",
      title: "Weekly updates on a project",
      summary:
        "Each live project gets one short update a week from its lead: what changed, what is next, and what is in the way.",
      keywords: [
        "status update",
        "weekly report",
        "no change",
        "overdue",
        "target date",
        "slip",
        "reason",
        "correct",
        "reminder",
        "pause",
        "cover",
        "out of office",
      ],
      body: [
        {
          type: "p",
          text: 'Every live project owes one update a week, due at the deadline set in [board setup](/help/projects/board-setup). The lead usually writes it, but anyone with "Edit project cards" can post it, so a colleague can cover for someone who is away. A project in a finished stage needs no update.',
        },
        { type: "h2", text: "Post an update" },
        {
          type: "steps",
          items: [
            "Open the card on the board.",
            'Under "This week\'s update", fill in "What changed this week". "What happens next" and "What is blocking it, or what decision is needed" are optional.',
            'Change "Health" or "Target date" here if either has moved.',
            'Click "Post update". If nothing moved this week, click "No change" instead. It counts as this week\'s update, and anything typed above goes with it.',
          ],
        },
        {
          type: "p",
          text: 'Until a card has its first update, changing its target date just corrects it. After that, a new date asks "Why the date is moving" in one line, the card keeps showing the original date beside the new one, and the change goes into the card\'s history. A date that slips, or a card marked "Blocked", is sent straight to the people on the workspace\'s same-day alert list, if it has one.',
        },
        { type: "h2", text: "Fix an update" },
        {
          type: "p",
          text: 'Your own update shows "Correct" until its week\'s deadline passes. A corrected update is marked "edited".',
        },
        { type: "h2", text: "Reminders" },
        {
          type: "p",
          text: "A workspace can choose to have the board remind leads and chase late updates. This is off until someone who sets up the board switches it on, and until then no reminder emails are sent.",
        },
        {
          type: "p",
          text: 'If you lead projects and will be away, open your notification settings and use "Project Board Reminders". Set "Pause until", optionally pick a "Cover (optional)" to get the reminders instead, and click "Pause reminders". Deadlines do not move, so a missed week still counts. See [Notifications](/help/your-account/notifications).',
        },
        {
          type: "note",
          text: 'The "Updates" button in an open card goes to the Updates feed, narrowed to posts about that project. Those are separate from the weekly updates. See [The Updates feed](/help/projects/the-updates-feed).',
        },
      ],
      related: ["projects/the-board", "projects/board-setup", "your-account/notifications"],
    },
    {
      slug: "the-updates-feed",
      title: "The Updates feed",
      summary:
        "A feed where engineering tells the rest of the workspace what changed, and can see who has read it.",
      keywords: [
        "change log",
        "changelog",
        "announcement",
        "post",
        "news",
        "unread",
        "mark as read",
        "reply",
        "withdraw",
        "design change",
        "pricing",
      ],
      body: [
        {
          type: "p",
          text: 'Open "Updates" in the sidebar. Each post says what changed, what kind of change it is, and who has read it. Everyone in the workspace can read the feed, mark a post as read and reply. If "Updates" is missing from the sidebar, an admin may have switched the section off (see [Workspace settings](/help/workspace-admin/workspace-settings)).',
        },
        { type: "h2", text: "Post a change" },
        {
          type: "steps",
          items: [
            "Write what changed in the box at the top. One reason per line shows as a list.",
            'Pick the kind of change: "Design change", "Lead time", "Pricing", "Documentation" or "General".',
            "If you can see the project board, you can also say which project the post is about.",
            "Attach up to 5 files with the paperclip if there is something to show.",
            'Click "Post", or press Ctrl+Enter (Cmd+Enter on a Mac).',
          ],
        },
        {
          type: "p",
          text: 'Posting needs the "Post updates" permission. Everyone active in the workspace is notified. The project is left out of that notification, because not everyone can see the board.',
        },
        { type: "h2", text: "Reading the feed" },
        {
          type: "list",
          items: [
            'The tabs along the top narrow the feed to one kind of change. "Unread" shows only what you have not read yet.',
            'Click "Mark as read" on a post when you have read it. The avatars beside it show who else has.',
            'Click "Reply" to ask a question under a post.',
            'Click a post\'s project name to see only posts about that project, and "All updates" to go back.',
          ],
        },
        { type: "h2", text: "Edit or withdraw a post" },
        {
          type: "p",
          text: "Only the person who wrote a post can edit it, and an edited post is marked as edited. The author or an admin can withdraw a post. It stops showing in Updates for everyone, and what it said is kept on record.",
        },
      ],
      related: ["projects/weekly-updates", "vendors/lead-times", "your-account/notifications"],
    },
    {
      slug: "board-setup",
      title: "Set up the project board",
      summary:
        "Product lines, project types and their stages, and the optional weekly reporting schedule.",
      keywords: [
        "board setup",
        "configure",
        "columns",
        "product line",
        "project type",
        "stage",
        "exit criteria",
        "approval",
        "reporting",
        "digest",
        "chase",
        "escalation",
        "reminders",
        "timezone",
      ],
      body: [
        {
          type: "p",
          text: 'Board setup needs the "Set up the project board" permission. The Admin and Manager roles hold it. Open it from "Board setup" on the board, or from the admin pages. The page is called "Project Board Setup".',
        },
        { type: "h2", text: "Product lines" },
        {
          type: "p",
          text: "Product lines are the board's columns, left to right. Add one for each product family. Each has a name and a colour, and the arrows change the order. A product line with live projects in it cannot be archived until they are moved.",
        },
        { type: "h2", text: "Project types and stages" },
        {
          type: "p",
          text: 'A project type is a kind of work the board tracks, and each type has its own stages, first to last. A project cannot be created until there is at least one type with a stage. Click "Add stage" on a type to add one.',
        },
        {
          type: "list",
          items: [
            'On a type, "A stage move must name who approved it" makes every stage move ask for an approver. Leave it off for work with no sign-off between stages.',
            'On a stage, "Exit criteria" is shown on every card in that stage and in the move dialog. Nothing is enforced.',
            'On a stage, "Projects in this stage are finished" means cards there need no weekly update and are never chased.',
          ],
        },
        {
          type: "p",
          text: "Archiving a type or stage keeps the history of projects that used it. One that still has live projects cannot be archived until they are moved.",
        },
        { type: "h2", text: "Weekly reporting" },
        {
          type: "p",
          text: 'Weekly reporting is off in a new workspace, and while it is off the board sends nothing on a schedule. You can set everything up and preview it first. Turn on "Send reminders and digests" and click "Save and switch on" when you are ready. Every time on this page is on the workspace\'s timezone, which an admin sets in [Workspace settings](/help/workspace-admin/workspace-settings). Someone who can change workspace settings can also pick it here, from the \"Timezone\" box: search by city, region or offset, and \"Save\" changes the workspace\'s timezone everywhere. Reporting cannot be switched on until it is set.',
        },
        {
          type: "list",
          items: [
            '"Update due" is the weekly deadline. "Grace for a new card" gives a new card time before its first deadline. Scheduled messages go out only on weekdays within "Working hours".',
            '"Reminder to the lead" tells each lead which of their cards need an update.',
            '"Chase list" lists the cards still missing an update, and any card with no lead.',
            '"Escalation" goes out after a set number of missed weeks in a row.',
            '"Weekly digest" sums up the week\'s updates, slipped dates and blocked cards.',
            '"Same-day alerts" go out when a target date slips or a card is blocked. These are sent as they happen, even while reporting is off.',
          ],
        },
        {
          type: "p",
          text: 'Only people who can see the board can be added to these lists. Under "Preview", pick a moment and click "Preview" to see what would be sent then, using the saved settings.',
        },
      ],
      related: ["projects/the-board", "projects/weekly-updates", "workspace-admin/custom-roles"],
    },
  ],
};
