export declare const limitFlag: (/** @type {*} */ name: any) => any;
export declare const RESOURCE_OPTIONS: any;
export declare const RUNTIME_OPTIONS: any;
/** Report malformed control JSON without including parser excerpts. */
export declare function parseCliControlJson(
  /** @type {string | undefined} */ encoded: string | undefined,
  /** @type {string} */ control: string,
): any;
/** Decode one schema resource scalar, including the unlimited sentinel. */
export declare function resourceValue(
  /** @type {string} */ value: string,
  /** @type {string} */ flag: string,
): number | null;
export declare function resourceCliLimits(
  /** @type {*} */ values: any,
  encoded?: string | undefined,
): any;
export declare function runtimeCliControls(
  /** @type {*} */ values: any,
  encoded?: string | undefined,
): any;
export declare function resourceCliControls(
  /** @type {*} */ values: any,
  encoded?: string | undefined,
): {
  capacityLimits: any;
  runtimeControls: any;
};
/** The same public operations drive discovery, help and dispatch. */
export declare const COMMANDS: Readonly<{
  check: "Check a repository, named physical files or stdin.";
  format: "Format strict JSON without changing strings or number tokens.";
  normalize: "Apply NFC to keys and string values, refusing key collisions.";
}>;
export declare const CLI_OPTIONS: any;
export declare function transformCliControls(/** @type {*} */ values: any): any;
/** Describe scope, delivery and control syntax without inspecting the environment. */
export declare function commandHelp(
  /** @type {string | undefined} */ command?: string | undefined,
): string;
/** Resolve one operation before a context factory or any input reader runs. */
export declare function admitCommand(
  /** @type {string} */ command: string,
  /** @type {*} */ values: any,
  /** @type {string[]} */ files: string[],
  terminated?: boolean,
): "raw" | "repository" | "selected" | "virtual";
