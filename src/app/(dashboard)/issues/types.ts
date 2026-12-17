import type { ThreadComment } from "@/components/feed/comment-thread";
import type { IssueDisplayStatus, IssueTab, LinkState } from "@/lib/issues";
import type { Person } from "@/lib/joined-person";
import type { RecordRef } from "@/lib/record-refs";

/** An issue as the list and the routes that change one return it. */
export interface IssueSummary {
  id: string;
  number: number;
  title: string;
  body: string;
  /** The stored state. `display` is what it reads as. */
  status: string;
  display: IssueDisplayStatus;
  resolution: string | null;
  severity: string | null;
  customer: string | null;
  /** The workspace's own fields, named by `issueCustomFieldsOf`. */
  customField1?: string | null;
  customField2?: string | null;
  reporterId: string | null;
  reporter?: Person;
  ownerId: string | null;
  owner?: Person;
  createdAt: string;
  updatedAt: string;
  editedAt: string | null;
  closedAt: string | null;
  linkCount?: number;
  /** The part, file or release it is about, named as this reader may see them. */
  about?: RecordRef[];
}

export interface IssueList {
  issues: IssueSummary[];
  hasMore: boolean;
}

export type IssueCounts = Record<IssueTab, number>;

/** A piece of work that answers an issue. Unnamed for a reader who cannot see the board. */
export interface IssueLink {
  id: string;
  issueId: string;
  kind: "eco" | "project";
  targetId: string;
  state: LinkState;
  label: string | null;
  href: string | null;
  createdAt: string;
}

export interface IssueComment extends ThreadComment {
  issueId: string;
}

export interface IssueFile {
  id: string;
  issueId: string;
  fileName: string;
  sizeBytes: number | null;
  uploadedById: string | null;
  createdAt: string;
}

export interface IssueDetail extends IssueSummary {
  links: IssueLink[];
  comments: IssueComment[];
  attachments: IssueFile[];
}
