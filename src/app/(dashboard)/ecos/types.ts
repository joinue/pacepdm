import type { EcoSignOff } from "@/lib/eco-sign-off";
import type { PartChanges } from "@/lib/eco-part-changes";

// Types for the ECOs page and its sub-components.

export interface ECO {
  id: string;
  ecoNumber: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  reason: string | null;
  changeType: string | null;
  costImpact: string | null;
  disposition: string | null;
  /** Free-text note. Kept for the caveats that never fit a schema. */
  effectivity: string | null;
  /** Typed effectivity — see ./effectivity.ts. Null on ECOs predating migration 046. */
  effectivityType: "IMMEDIATE" | "DATE" | "SERIAL" | "USE_UP" | null;
  effectiveFrom: string | null;
  effectiveSerial: string | null;
  createdAt: string;
  updatedAt: string;
  /** The `tenant_users` id of whoever raised it. */
  createdById?: string | null;
  createdBy?: { fullName: string; email: string };
}

export interface ECOItem {
  id: string;
  ecoId: string;
  // Exactly one of partId/fileId is set — XOR enforced in DB + API.
  partId: string | null;
  fileId: string | null;
  bomId: string | null;
  changeType: string;
  reason: string | null;
  fromRevision: string | null;
  toRevision: string | null;
  /** The design fields this item changes on its part, with their new values. */
  changes?: PartChanges;
  /** The item can be given field changes. Absent on an older response. */
  changesSupported?: boolean;
  part: {
    id: string;
    partNumber: string;
    name: string;
    revision: string;
    lifecycleState: string;
    category: string;
    description?: string | null;
    material?: string | null;
    weight?: number | null;
    weightUnit?: string | null;
    unit?: string | null;
  } | null;
  file: {
    id: string;
    name: string;
    partNumber: string | null;
    lifecycleState: string;
    currentVersion: number;
  } | null;
  /** Set when the ECO governs a BOM revision as well as its item. */
  bom: {
    id: string;
    name: string;
    revision: string;
    status: string;
  } | null;
}

export interface SearchPart {
  id: string;
  partNumber: string;
  name: string;
  revision: string;
  lifecycleState: string;
  category: string;
}

export interface ApprovalData {
  id: string;
  title: string;
  status: string;
  currentStepOrder: number;
  createdAt: string;
  completedAt: string | null;
  requestedBy: { fullName: string; email: string };
  workflow: { name: string } | null;
  decisions: ApprovalDecision[];
  timeline: ApprovalTimelineEntry[];
}

/**
 * `GET /api/ecos/[ecoId]/approval`: the workflow request for the ECO when one
 * has handled it, and the record of decisions made on the ECO directly.
 */
export interface EcoApprovalResponse {
  request: ApprovalData | null;
  signOff: EcoSignOff;
}

export interface ApprovalDecision {
  id: string;
  status: string;
  signatureLabel: string | null;
  approvalMode: string | null;
  comment: string | null;
  decidedAt: string | null;
  deadlineAt: string | null;
  group: { name: string };
  decider: { fullName: string } | null;
  step: { stepOrder: number; signatureLabel: string } | null;
}

export interface ApprovalTimelineEntry {
  id: string;
  event: string;
  details: string | null;
  createdAt: string;
  user: { fullName: string } | null;
}

export interface SearchFile {
  id: string;
  name: string;
  partNumber: string | null;
  lifecycleState: string;
}

/**
 * Form fields for the Create ECO dialog. Stored as strings so the inputs
 * stay controlled and we don't have to do conversion until submit.
 */
export interface NewEcoForm {
  title: string;
  description: string;
  priority: string;
  reason: string;
  changeType: string;
}

export const EMPTY_NEW_ECO: NewEcoForm = {
  title: "",
  description: "",
  priority: "MEDIUM",
  reason: "",
  changeType: "",
};

export type { EcoSignOff, EcoDirectDecision } from "@/lib/eco-sign-off";
