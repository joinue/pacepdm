import type { Person } from "@/lib/joined-person";
import type { RecordRef } from "@/lib/record-refs";

export interface Attachment {
  id: string;
  fileName: string;
  sizeBytes: number | null;
}

/** A project as a post names it. Only ever present for a reader who can see the board. */
export interface ProjectRef {
  id: string;
  name: string;
  archivedAt?: string | null;
}

export interface Comment {
  id: string;
  postId: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  authorId: string | null;
  author: Person;
}

export interface Post {
  id: string;
  body: string;
  category: string;
  createdAt: string;
  editedAt: string | null;
  authorId: string | null;
  author: Person;
  projectId: string | null;
  project: ProjectRef | null;
  /** The part, file, ECO or release it is about, named as this reader may see them. */
  about?: RecordRef[];
  attachments: Attachment[];
  comments: Comment[];
  readBy: { userId: string; reader: Person }[];
  readByMe: boolean;
}

export interface Feed {
  posts: Post[];
  /** The project the feed is narrowed to, when it is. */
  project?: ProjectRef | null;
}
