// SPDX-License-Identifier: AGPL-3.0-only
// The installed command echoes this identity in every record. Readers rebuild
// it from the expected layout and runtime, independently of the reported argv.
import { createHash } from "node:crypto";
import { encodeNativeControl } from "../src/native-control.js";

function digest(fields) {
  return createHash("sha256").update(encodeNativeControl(fields)).digest("hex");
}

export function installedRunId(context, phase) {
  return digest([
    "installed-qualification-v1",
    context.sourceCommit,
    context.archiveSha256,
    context.installSource,
    context.layout,
    context.platform,
    context.node,
    context.npm,
    phase,
  ]);
}

export function gitRequestId(context, phase, expected, trusted, candidate) {
  return (
    "packed-qualification-" +
    digest([installedRunId(context, phase), expected, trusted, candidate])
  );
}
