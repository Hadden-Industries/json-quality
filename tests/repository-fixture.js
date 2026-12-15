// SPDX-License-Identifier: AGPL-3.0-only
// Small independent repository fixtures can retain delivered event metadata.
import { openJsonRepositorySession } from "../src/index.js";

export async function* fixtureStream(...items) {
  yield* items;
}
/** Read the complete check, then forward any explicit rewrite options. */
export async function repositoryEvents(options, operation, rewriteOptions) {
  const session = await openJsonRepositorySession(options),
    events = [];
  try {
    for await (const event of session.check()) events.push(event);
    if (operation)
      for await (const event of session.rewrite(operation, rewriteOptions))
        events.push(event);
    return events;
  } finally {
    await session.close();
  }
}
