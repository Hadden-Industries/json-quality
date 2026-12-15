export { stdinContract } from "./stdin-contract.js";
/** Check existing ancestors without opening virtual target contents. */
export declare function assertVirtualSourcePath(
  /** @type {*} */ root: any,
  /** @type {*} */ path: any,
): import("node:fs").BigIntStats | undefined;
/** Internal CLI source operation. It returns source bytes only after cleanup. */
export declare function executeStdinOperation(
  /** @type {*} */ options: any,
  /** @type {*} */ { emit, ready, admitCheck }?: any,
): Promise<
  | {
      message?: undefined;
      qualityPassed?: undefined;
      findingCount?: undefined;
      terminal: import("../types/schemas/event.js").JsonQualityEvent;
      refused?: undefined;
      output?: undefined;
    }
  | {
      qualityPassed?: undefined;
      findingCount?: undefined;
      terminal?: undefined;
      refused: boolean;
      message: string;
      output?: undefined;
    }
  | {
      message?: undefined;
      terminal?: undefined;
      refused?: undefined;
      output: Buffer<any>;
      qualityPassed: any;
      findingCount: any;
    }
>;
