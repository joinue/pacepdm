import type { Person } from "./people";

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
  attachments: Attachment[];
  comments: Comment[];
  readBy: { userId: string; reader: Person }[];
  readByMe: boolean;
}

export interface Feed {
  posts: Post[];
  /** False until migration 078 is live: posts cannot name a project yet. */
  projectLinks?: boolean;
  /** The project the feed is narrowed to, when it is. */
  project?: ProjectRef | null;
}
