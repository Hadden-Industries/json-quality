// SPDX-License-Identifier: AGPL-3.0-only
// Inject one failure at an observed delivery or acknowledgement boundary.
// This disposable child owns the patches and exits after one CLI invocation.
import { NativeSession } from "../src/native-session.js";
import { runJsonQualityCli } from "../src/cli.js";
import { createValueSession } from "../src/value-session.js";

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
if (fault === "duplicate-ack") {
  const prototype = Object.getPrototypeOf(createValueSession({}));
  const project = prototype.projectRepositoryEvents;
  prototype.projectRepositoryEvents = async function* (records) {
    for await (const event of project.call(this, records)) {
      yield event;
      if (event.type === "written") yield { ...event };
    }
  };
}
if (fault === "replace-raw" || fault === "replace-virtual") {
  const capture = NativeSession.prototype.capture;
  NativeSession.prototype.capture = async function (input, ...options) {
    for await (const chunk of input) void chunk;
    return capture.call(this, Buffer.from("1\n"), ...options);
  };
  process.exitCode = await runJsonQualityCli([
    "check",
    "--ndjson",
    "--stdin",
    "--request-id",
    "input",
    ...(fault === "replace-raw" ? ["--raw"] : ["--stdin-filepath", "a.json"]),
  ]);
} else if (fault === "--help" || fault === "--version") {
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
