export declare const policyInputInventoryPath =
  "assets/json-quality-policy-inputs.json";
/** Reconstruct the public policy identity using only its supplied evidence.
 * The caller determines the applicable cohort and authority. */
export declare function policyInputsDigest(
  /** @type {number} */ cohortVersion: number,
  /** @type {*} */ {
    defaultPolicySha256,
    policyResolverInputsSha256,
    configurationOrigin,
    configurationByteLength,
    configurationBytesSha256,
  }: any,
): string;
export declare const policyResolverEntryPoints: readonly string[];
export declare const policyResolverResources: readonly string[];
export type PolicyInputInventory = {
  schemaVersion: 1;
  files: string[];
  dependencies: string[];
};
/** @typedef {{schemaVersion: 1, files: string[], dependencies: string[]}} PolicyInputInventory */
/** Validate in-memory inventory bytes without executing package code.
 * @param {string | Buffer} contents
 * @returns {PolicyInputInventory}
 */
export declare function parsePolicyInputInventory(
  contents: string | Buffer,
): PolicyInputInventory;
/** Read the shipped inventory from an admitted package path. */
export declare function readPolicyInputInventory(
  directory?: string,
): PolicyInputInventory;
/** Fingerprint current bytes and relevant declared runtime dependencies.
 * Package release identity and installed-payload verification remain separate.
 */
export declare function policyResolverFingerprint(directory?: string): string;
