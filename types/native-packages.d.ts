export declare const distribution: Readonly<{
  layout: "embedded-v2";
  cohortVersion: number;
  platforms: "assets/native-packages.json";
}>;
/** Only the two supported direct-child directories and binary basenames
 * may cross the language-neutral discovery boundary. A map is data, never a
 * search path. Reject unexpected keys even when their platform is inactive.
 */
export declare function validateNativePlatforms(
  /** @type {*} */ map: any,
): void;
/** @type {Readonly<Record<string, {directory: string, os: string[], cpu: string[], libc?: string[], executable: string, engine: string}>>} */
export declare const nativePlatforms: Readonly<
  Record<
    string,
    {
      directory: string;
      os: string[];
      cpu: string[];
      libc?: string[];
      executable: string;
      engine: string;
    }
  >
>;
/** Exact filenames shared by installation, startup and release inventories. */
export declare function nativeArtifactNames(
  /** @type {{engine: string, executable: string}} */ spec: {
    engine: string;
    executable: string;
  },
): string[];
export declare function nativePlatformSpec(): {
  platform: string;
  spec: {
    directory: string;
    os: string[];
    cpu: string[];
    libc?: string[];
    executable: string;
    engine: string;
  };
};
/** Resolve through regular ancestors under this installation only. */
export declare function resolveNativeComponent(
  /** @type {string} */ coreRoot: string,
): {
  platform: string;
  spec: {
    directory: string;
    os: string[];
    cpu: string[];
    libc?: string[];
    executable: string;
    engine: string;
  };
  directory: any;
};
