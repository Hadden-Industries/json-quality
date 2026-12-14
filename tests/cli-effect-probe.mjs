// SPDX-License-Identifier: AGPL-3.0-only
// Interrupt only after the actual guarded rename and readback. This disposable
// child owns the monkey patches and exits after one CLI invocation.
import { NativeSession } from "../src/native-session.js";
import { runJsonQualityCli } from "../src/cli.js";

const fault = process.argv[2];
const { command, close } = NativeSession.prototype;
let writer;
NativeSession.prototype.command = async function (name, args) {
  if (name === "rewrite-written") {
    writer = this;
    if (fault === "interrupt") {
      process.emit("SIGINT");
      throw new Error("Acknowledgement interrupted");
    }
  }
  return command.call(this, name, args);
};
NativeSession.prototype.close = async function () {
  await close.call(this);
  if (this === writer && fault === "cleanup")
    throw new Error("Fixture refused final cleanup");
};
process.exitCode = await runJsonQualityCli([
  "format",
  "--write",
  "--ndjson",
  "--request-id",
  "recovery",
  "--",
  "a.json",
]);
