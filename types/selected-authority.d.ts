/** Retain one observation per selection. Changes invalidate any pending effect. */
export declare function selectedAuthority(
  /** @type {*} */ owner: any,
  /** @type {string[]} */ files: string[],
): Promise<{
  standalone: boolean;
  tracked: (/** @type {string} */ path: string) => boolean;
  recheck(): Promise<void>;
}>;
