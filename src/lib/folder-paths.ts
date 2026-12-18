/**
 * A folder's `path` is its ancestors' names joined with "/", root first:
 * "/", "/Projects", "/Projects/Gearbox". It is stored, not derived, so a
 * rename has to rewrite it for the folder and everything below it.
 *
 * Until 2026-12-17 a rename rewrote only the folder's own path. Its
 * subfolders kept the old name, so search and the trash showed paths that no
 * longer existed, and because `(tenantId, path)` is unique, recreating the old
 * name and then one of its old subfolders failed with "already exists".
 */

export interface FolderPathRow {
  id: string;
  parentId: string | null;
  name: string;
  path: string;
}

/** The path of a folder named `name` inside a folder whose path is `parentPath`. */
export function childPath(parentPath: string, name: string): string {
  return (parentPath === "/" ? "/" : parentPath + "/") + name;
}

/**
 * Every folder below `rootId` whose stored path differs from the one its
 * ancestry gives it, once `rootId` sits at `rootPath`. Parents come before
 * their children. Paths are rebuilt from names and parent links, never by
 * string-replacing a prefix, so paths already stale from an earlier rename
 * are put right too.
 */
export function descendantPathChanges(
  rootId: string,
  rootPath: string,
  folders: readonly FolderPathRow[]
): Array<{ id: string; path: string }> {
  const children = new Map<string, FolderPathRow[]>();
  for (const f of folders) {
    if (!f.parentId) continue;
    const list = children.get(f.parentId);
    if (list) list.push(f);
    else children.set(f.parentId, [f]);
  }

  const changes: Array<{ id: string; path: string }> = [];
  const seen = new Set<string>([rootId]);
  const queue: Array<{ id: string; path: string }> = [{ id: rootId, path: rootPath }];
  while (queue.length > 0) {
    const parent = queue.shift()!;
    for (const child of children.get(parent.id) ?? []) {
      // A cycle in parentId cannot be created through the app, but a walk
      // over stored data should not be able to loop forever on one.
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      const path = childPath(parent.path, child.name);
      if (path !== child.path) changes.push({ id: child.id, path });
      queue.push({ id: child.id, path });
    }
  }
  return changes;
}
