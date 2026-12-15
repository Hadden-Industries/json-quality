/** Quotas for the complete package, including both native components. */
export declare function installationResources(
  /** @type {*} */ selected: any,
): any;
/** Query the selected npm CLI's cache under installation-specific controls. */
export declare function nativeQualityCachePath(
  /** @type {*} */ toolingRoot: any,
  /** @type {*} */ npmCliPath: any,
  /** @type {*} */ selected?: any,
): string;
