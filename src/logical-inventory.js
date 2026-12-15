// SPDX-License-Identifier: AGPL-3.0-only
// Trusted providers inspect captured metadata in the same execution and budget.
import { requireIncluded } from "./repository-selection.js";
import { createBorrowedValueSession } from "./value-session.js";
import { requireAsyncStream } from "./source-streams.js";
import { posix } from "node:path";

export function isLogicalContainer(
  /** @type {*} */ definition,
  /** @type {*} */ path,
) {
  return (
    typeof path === "string" &&
    (definition.containerPaths ?? []).some((/** @type {*} */ pattern) =>
      posix.matchesGlob(path, pattern),
    )
  );
}

export async function* logicalInventory(
  /** @type {*} */ core,
  /** @type {*} */ factory,
  /** @type {*} */ { definition, resources, signal, decide },
) {
  const values = createBorrowedValueSession(core);
  const /** @type {Array<keyof typeof values>} */ methods = [
      "capturedSource",
      "select",
      "describe",
      "children",
      "read",
      "readSource",
      "fragments",
      "sourceFragments",
      "materialize",
      "materializeControl",
    ];
  let /** @type {unknown} */ conflict;
  const access = Object.freeze({
    ...Object.fromEntries(
      methods.map((name) => [name, values[name].bind(values)]),
    ),
    capturedSource(/** @type {*} */ path) {
      if (!isLogicalContainer(definition, path))
        return Promise.reject(new Error("logical-container-scope"));
      try {
        requireIncluded(decide, path, "Logical container");
      } catch (error) {
        conflict = error;
        return Promise.reject(error);
      }
      return values.capturedSource(path);
    },
    resources: Object.freeze({
      admission: Object.freeze({ ...resources.admission }),
      runtime: Object.freeze({ ...resources.runtime }),
    }),
    signal,
  });
  try {
    signal?.throwIfAborted();
    const inventory = await factory(access);
    for await (const member of requireAsyncStream(
      inventory,
      "Logical inventory factory result",
    )) {
      if (conflict) throw conflict;
      if (!isLogicalContainer(definition, member?.containerPath))
        throw new Error("logical-container-scope");
      yield member;
    }
    // A provider cannot turn a refused required read into an empty success.
    if (conflict) throw conflict;
  } finally {
    await values.close();
  }
}
