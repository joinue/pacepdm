/**
 * Readable names for audit actions ("eco.status_change" → "ECO Status
 * Change"). Shared by the audit log and the dashboard's activity feed, so an
 * action has one name wherever it is shown.
 */
const ACTION_LABELS: Record<string, string> = {
  "file.upload": "File Upload",
  "file.delete": "File Delete",
  "file.checkout": "File Checkout",
  "file.checkin": "File Check-in",
  "file.undo_checkout": "Undo Checkout",
  "file.rename": "File Rename",
  "file.move": "File Move",
  "file.metadata_update": "Metadata Update",
  "file.revision_corrected": "Revision Corrected",
  "file.reopen_cancelled": "Reopen Cancelled",
  "file.transition": "State Transition",
  "file.transition.requested": "Transition Requested",
  "file.transition.approved": "Transition Approved",
  "file.bulk_transition": "Bulk Transition",
  "folder.create": "Folder Create",
  "folder.rename": "Folder Rename",
  "folder.delete": "Folder Delete",
  "part.create": "Part Create",
  "part.update": "Part Update",
  "part.delete": "Part Delete",
  "part.vendor_add": "Vendor Added",
  "part.vendor_remove": "Vendor Removed",
  "part.file_link": "File Linked",
  "part.file_unlink": "File Unlinked",
  "vendor.create": "Vendor Create",
  "vendor.import": "Vendor Import",
  "bom.create": "BOM Create",
  "bom.update": "BOM Update",
  "bom.delete": "BOM Delete",
  "bom.item.add": "BOM Item Add",
  "bom.item.update": "BOM Item Update",
  "bom.item.delete": "BOM Item Remove",
  "eco.create": "ECO Create",
  "eco.status_change": "ECO Status Change",
  "eco.delete": "ECO Delete",
  "eco.item.added": "ECO Item Added",
  "eco.item.removed": "ECO Item Removed",
  "leadtime.add": "Lead Time Added",
  "leadtime.update": "Lead Time Update",
  "leadtime.flag": "Lead Time Flagged",
  "leadtime.flag_cleared": "Lead Time Flag Cleared",
  "changelog.post": "Update Posted",
  "changelog.edit": "Update Edited",
  "changelog.withdraw": "Update Withdrawn",
  "changelog.attach": "Update Attachment",
  "changelog.comment": "Update Reply",
  "changelog.comment_edit": "Update Reply Edited",
  "changelog.comment_withdraw": "Update Reply Withdrawn",
  "project.create": "Project Created",
  "project.edit": "Project Edit",
  "project.archive": "Project Archived",
  "project.restore": "Project Restored",
  "project.stage_change": "Project Stage Change",
  "project.health_change": "Project Health Change",
  "project.date_change": "Project Target Date Change",
  "project.date_correct": "Project Target Date Corrected",
  "project.members": "Project Contributors",
  "project.update": "Project Weekly Update",
  "project.update_edit": "Project Weekly Update Edit",
  "project.reminders_pause": "Project Reminders Paused",
  "project.reminders_resume": "Project Reminders Resumed",
  "projectline.add": "Product Line Added",
  "projectline.edit": "Product Line Edit",
  "projectline.archive": "Product Line Archived",
  "projectstage.add": "Project Stage Added",
  "projectstage.edit": "Project Stage Edit",
  "projectstage.archive": "Project Stage Archived",
  "projecttype.add": "Project Type Added",
  "projecttype.edit": "Project Type Edit",
  "projecttype.archive": "Project Type Archived",
  "projectsettings.edit": "Project Reporting Settings",
  "projectsettings.reporting_on": "Project Reporting Switched On",
  "projectsettings.reporting_off": "Project Reporting Switched Off",
  "user.invite": "User Invite",
  "user.invite_resend": "Invitation Resent",
  "user.invite_accepted": "Invitation Accepted",
  "user.activate": "User Activate",
  "user.deactivate": "User Deactivate",
  "user.password_change": "Password Changed",
  "user.name_change": "Name Changed",
  "role.create": "Role Create",
  "role.update": "Role Update",
  "role.delete": "Role Delete",
  "approval.approved": "Approved",
  "approval.rejected": "Rejected",
  "approval.step.approved": "Step Approved",
  "approval.completed": "Approval Complete",
  "approval_group.create": "Group Create",
  "approval_group.delete": "Group Delete",
  "approval_group.member_add": "Member Added",
  "approval_group.member_remove": "Member Removed",
  "workflow.create": "Workflow Create",
  "workflow.update": "Workflow Update",
  "workflow.delete": "Workflow Delete",
  "workflow_step.create": "Step Added",
  "workflow_step.delete": "Step Removed",
  "workflow_assignment.create": "Assignment Create",
  "workflow_assignment.delete": "Assignment Delete",
  "lifecycle.create": "Lifecycle Create",
  "lifecycle.update": "Lifecycle Update",
  "lifecycle.delete": "Lifecycle Delete",
  "lifecycle_state.create": "State Create",
  "lifecycle_state.update": "State Update",
  "lifecycle_state.delete": "State Delete",
  "lifecycle_transition.create": "Transition Create",
  "lifecycle_transition.delete": "Transition Delete",
  "transition_rule.create": "Rule Create",
  "transition_rule.delete": "Rule Delete",
  "metadata_field.create": "Field Create",
  "metadata_field.delete": "Field Delete",
  "settings.update": "Settings Update",
};

/** Every action with a name here, for a filter that cannot list what it has not loaded. */
export const KNOWN_AUDIT_ACTIONS: readonly string[] = Object.keys(ACTION_LABELS).sort();

/** Entity prefixes that are acronyms, so the fallback does not write "Eco". */
const ACRONYMS: Record<string, string> = { eco: "ECO", bom: "BOM", sso: "SSO" };

function titleWord(word: string): string {
  return ACRONYMS[word] ?? word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * The label for an audit action. An action nobody has named yet is spelled
 * out from its key ("bom.eco_released" → "BOM ECO Released") rather than
 * shown raw, so a new action never puts a dotted key in front of a user.
 */
export function auditActionLabel(action: string): string {
  const known = ACTION_LABELS[action];
  if (known) return known;
  return action.split(/[._]/).filter(Boolean).map(titleWord).join(" ");
}
