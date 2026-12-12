// SPDX-License-Identifier: AGPL-3.0-only
import options from "./json-format-options.json" with { type: "json" };

const layout = Object.freeze({ ...options });
export const indentWidth = layout.tabWidth;

/** Describe the fixed writer layout. Callers receive an independent snapshot. */
export async function jsonFormatOptions() {
  return { ...layout };
}
