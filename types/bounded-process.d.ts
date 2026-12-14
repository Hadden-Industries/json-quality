export declare function runBoundedTool(
  /** @type {*} */ executable: any,
  /** @type {*} */ args: any,
  /** @type {*} */ {
    input,
    signal,
    timeout,
    maximumOutputBytes,
    maximumStdoutBytes,
    terminationGraceMs,
    acceptedExitCodes,
    cwd,
    captureOutput,
    discardStderr,
    env,
  }: any,
): Promise<any>;
