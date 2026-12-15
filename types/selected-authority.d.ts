/** A nested worktree or administration directory owns its own write policy,
 * even when a wider repository inventory happened to find the file. */
export declare function crossesGitBoundary(
  /** @type {string} */ root: string,
  /** @type {string} */ path: string,
): boolean;
/** Retain one observation per selection. Changes invalidate any pending effect. */
export declare function selectedAuthority(
  /** @type {*} */ owner: any,
  /** @type {string[]} */ files: string[],
): Promise<{
  standalone: boolean;
  tracked: (/** @type {string} */ path: string) => boolean;
  recheck(): Promise<void>;
}>;
