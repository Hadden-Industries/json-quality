// SPDX-License-Identifier: AGPL-3.0-only
// Observe accepted work at the actual NativeSession adapter without wrapping
// source streams or inspecting user payloads.
const measure = () => ({ count: 0, bytes: 0 });
const add = (counter, identity) => {
  counter.count++;
  counter.bytes += Number(identity.byteLength);
};

export function observeNativeWork(NativeSession, watchedPaths) {
  const { capture, command } = NativeSession.prototype;
  const paths = new Set(watchedPaths);
  let current;
  NativeSession.prototype.capture = async function (input, contract, options) {
    const observation = current;
    if (observation) observation.captureAttempts++;
    const result = await capture.call(this, input, contract, options);
    if (!observation) return result;
    const candidate = options?.transformOf !== undefined;
    add(
      candidate
        ? observation.transformedCaptures
        : observation.originalCaptures,
      result,
    );
    if (
      (options?.retainValues ?? options?.includeValueEvents ?? false) ||
      candidate
    ) {
      let sources = observation.captured.get(this);
      if (!sources) observation.captured.set(this, (sources = new Map()));
      sources.set(result.source, {
        sha256: result.sha256,
        byteLength: result.byteLength,
        retained: options?.retainValues ?? options?.includeValueEvents ?? false,
      });
    }
    return result;
  };
  NativeSession.prototype.command = async function (name, fields) {
    const observation = current;
    const result = await command.call(this, name, fields);
    if (!observation) return result;
    if (name === "census-provider") {
      const byKind = observation.providerRegistrations;
      byKind[fields.kind] = (byKind[fields.kind] ?? 0) + 1;
    } else if (name === "census-bind" || name === "rewrite-bind") {
      const bound = observation.captured.get(this)?.get(fields.source);
      if (bound) observation.captured.get(this).delete(fields.source);
      if (bound?.retained && name === "census-bind") {
        // census-bind is also used for external members. Read the actual kind
        // from the closed census below rather than inferring it from a suffix.
        let admissions = observation.retainedBindings.get(this);
        if (!admissions)
          observation.retainedBindings.set(this, (admissions = new Map()));
        admissions.set(fields.path, bound);
      } else if (name === "rewrite-bind" && bound) {
        add(observation.boundCandidates, bound);
        if (paths.has(fields.path))
          observation.candidateIdentities[fields.path] = publicIdentity(bound);
      }
    } else if (
      name === "census-status" &&
      result.result.complete &&
      !observation.closedSessions.has(this)
    ) {
      observation.closedSessions.add(this);
      const { result: status } = result;
      let admissions = observation.retainedBindings.get(this);
      // The registry below classifies the paths admitted by physical providers.
      if (admissions) {
        for (const [path, bound] of admissions) {
          if (!observation.physicalPaths.get(this)?.has(path)) continue;
          add(observation.retainedPhysical, bound);
          if (paths.has(path))
            observation.retainedIdentities[path] = publicIdentity(bound);
        }
        admissions.clear();
      }
      observation.closedCensuses++;
      observation.closedCensusMembers += Number(status.inventoryMemberCount);
    } else if (name === "census-add") {
      // The actual physical Git/tree/selection registrations may share the
      // same path namespace. Record only admitted providers of kind physical.
      if (observation.physicalProviders.get(this)?.has(fields.provider)) {
        let members = observation.physicalPaths.get(this);
        if (!members)
          observation.physicalPaths.set(this, (members = new Set()));
        members.add(fields.path);
      }
    } else if (name === "rewrite-written") {
      observation.nativeAcknowledgements++;
      if (
        paths.has(fields.path) &&
        observation.candidateIdentities[fields.path]
      )
        observation.acknowledgedBoundIdentities[fields.path] =
          observation.candidateIdentities[fields.path];
    }
    if (name === "census-provider" && fields.kind === "physical") {
      let providers = observation.physicalProviders.get(this);
      if (!providers)
        observation.physicalProviders.set(this, (providers = new Set()));
      providers.add(fields.id);
    }
    return result;
  };
  return {
    start() {
      current = {
        captureAttempts: 0,
        originalCaptures: measure(),
        transformedCaptures: measure(),
        retainedPhysical: measure(),
        boundCandidates: measure(),
        nativeAcknowledgements: 0,
        closedCensuses: 0,
        closedCensusMembers: 0,
        providerRegistrations: Object.create(null),
        retainedIdentities: Object.create(null),
        candidateIdentities: Object.create(null),
        acknowledgedBoundIdentities: Object.create(null),
        captured: new WeakMap(),
        physicalPaths: new WeakMap(),
        physicalProviders: new WeakMap(),
        retainedBindings: new WeakMap(),
        closedSessions: new WeakSet(),
      };
      return current;
    },
    finish() {
      const summary = Object.fromEntries(
        Object.entries(current).filter(
          ([, value]) =>
            !(value instanceof WeakMap || value instanceof WeakSet),
        ),
      );
      current = undefined;
      return summary;
    },
    restore() {
      current = undefined;
      NativeSession.prototype.capture = capture;
      NativeSession.prototype.command = command;
    },
  };
}

function publicIdentity({ sha256, byteLength }) {
  return { sha256, byteLength };
}
