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
    onStdout,
    env,
  }: any,
): Promise<any>;
