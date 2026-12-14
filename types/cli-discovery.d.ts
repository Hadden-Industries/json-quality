export declare function packageVersion(): string;
/** Retain native token boundaries even on malformed requests. This lets
 * failure delivery distinguish a switch from a consumed value or a literal. */
declare function tokenize(
  /** @type {string[]} */ args: string[],
  /** @type {*} */ options: any,
): {
  values:
    | {
        [longOption: string]: string | boolean | undefined;
      }
    | ({
        [longOption: string]: string | boolean | undefined;
      } & {
        [x: string]: (string | boolean | (string | boolean)[] | undefined) &
          (string | boolean | (string | boolean)[]);
      });
  positionals: string[];
  tokens: (
    | {
        kind: "positional";
        index: number;
        value: string;
      }
    | {
        kind: "option-terminator";
        index: number;
      }
    | (
        | {
            kind: "option";
            index: number;
            name: string;
            rawName: string;
            value: string;
            inlineValue: boolean;
          }
        | {
            kind: "option";
            index: number;
            name: string;
            rawName: string;
            value: undefined;
            inlineValue: undefined;
          }
      )
  )[];
};
/** Qualification shares the main command's syntactic admission. */
export declare function parseCliArguments(
  /** @type {string[]} */ args: string[],
  /** @type {*} */ options: any,
  allowPositionals?: boolean,
  /** @type {(parsed:ReturnType<typeof tokenize>)=>void} */ onTokens?: (
    parsed: ReturnType<typeof tokenize>,
  ) => void,
): {
  values:
    | {
        [longOption: string]: string | boolean | undefined;
      }
    | ({
        [longOption: string]: string | boolean | undefined;
      } & {
        [x: string]: (string | boolean | (string | boolean)[] | undefined) &
          (string | boolean | (string | boolean)[]);
      });
  positionals: string[];
  tokens: (
    | {
        kind: "positional";
        index: number;
        value: string;
      }
    | {
        kind: "option-terminator";
        index: number;
      }
    | (
        | {
            kind: "option";
            index: number;
            name: string;
            rawName: string;
            value: string;
            inlineValue: boolean;
          }
        | {
            kind: "option";
            index: number;
            name: string;
            rawName: string;
            value: undefined;
            inlineValue: undefined;
          }
      )
  )[];
};
/** Recover only an unambiguous correlation token before admission. A string
 * option consumes its following value even if that value resembles a switch. */
export declare function cliRequestId(
  /** @type {ReturnType<typeof tokenize>} */ parsed: ReturnType<
    typeof tokenize
  >,
): string | undefined;
/** Invalid resource authority never relaxes the independent failure allowance. */
export declare function failureCliResources(
  /** @type {string[]} */ args: string[],
  /** @type {*} */ options?: any,
  /** @type {ReturnType<typeof tokenize>} */ parsed?: ReturnType<
    typeof tokenize
  >,
): {
  capacityLimits: any;
  runtimeControls: any;
};
/** Keep valid finite reporting limits even if another option invalidated the
 * profile. An ambiguous control cannot enable unlimited failure output. */
export declare function failureBudget(
  /** @type {string[]} */ args: string[],
  /** @type {*} */ options?: any,
  /** @type {ReturnType<typeof tokenize>} */ parsed?: ReturnType<
    typeof tokenize
  >,
): {
  admission: any;
  runtime: any;
  wire: Readonly<{
    admission: Readonly<{
      [k: string]: string | null;
    }>;
    runtime: Readonly<{
      [k: string]: string | null;
    }>;
  }>;
  native: {
    [x: string]: string | null;
  };
};
/** Resolve an invocation to exactly one command, input and preflight scope. */
export declare function discoverCli(
  /** @type {string[]} */ args: string[],
  /** @type {(parsed:ReturnType<typeof tokenize>)=>void} */ onTokens?: (
    parsed: ReturnType<typeof tokenize>,
  ) => void,
):
  | {
      command: string;
      values: Record<string, any>;
      positionals: never[];
      discovery: string;
      route?: undefined;
      controls?: undefined;
      transformControls?: undefined;
    }
  | {
      discovery?: undefined;
      command: string;
      values: Record<string, any>;
      positionals: string[];
      route: string;
      controls: {
        capacityLimits: any;
        runtimeControls: any;
      };
      transformControls: any;
    };
export {};
