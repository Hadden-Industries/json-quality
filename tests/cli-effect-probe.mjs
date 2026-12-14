// SPDX-License-Identifier: AGPL-3.0-only
// Inject one failure at an observed delivery or acknowledgement boundary.
// This disposable child owns the patches and exits after one CLI invocation.
import { NativeSession } from "../src/native-session.js";
import { runJsonQualityCli } from "../src/cli.js";

const fault = process.argv[2];
const { command, close } = NativeSession.prototype;
let writer;
NativeSession.prototype.command = async function (name, args) {
  if (name === "rewrite-select" && fault === "late-cancellation") writer = this;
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
  if (this === writer && fault === "late-cancellation") process.emit("SIGINT");
  if (this === writer && fault === "cleanup")
    throw new Error("Fixture refused final cleanup");
};
if (fault === "--help" || fault === "--version") {
  const { runJsonQualificationCli } =
    await import("../src/qualification-cli.js");
  process.stdout.write = (_bytes, callback) => {
    const error = new Error("Discovery sink closed");
    queueMicrotask(() => {
      callback(error);
      process.stdout.emit("error", error);
    });
    return false;
  };
  process.exitCode = await runJsonQualificationCli([fault]);
} else
  process.exitCode = await runJsonQualityCli([
    "format",
    "--write",
    "--ndjson",
    "--request-id",
    "recovery",
    "--",
    "a.json",
  ]);
