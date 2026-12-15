// Extracted from Universal Ontology 015a356e1fac8bcea3fcfb213954a191ab6f6851.
// SPDX-License-Identifier: AGPL-3.0-only
/** Bounded lexical guard: JSON serialization is not a semantic identity.
 * ESLint owns parsing and scopes; consumers retain permutation regression tests.
 */
const EQUALITY = new Set(["==", "!=", "===", "!=="]);
const ASSERTIONS = new Set([
  "equal",
  "notEqual",
  "strictEqual",
  "notStrictEqual",
  "deepEqual",
  "notDeepEqual",
  "deepStrictEqual",
  "notDeepStrictEqual",
]);
const MATCHERS = new Set(["toBe", "toEqual", "toStrictEqual"]);
const SERIALIZER_ROOTS = new Set(["JSON", "globalThis", "global", "window"]);
const ROOT_ROLES = new Map([
  ["JSON", "json"],
  ["Object", "object"],
  ["Set", "set-constructor"],
  ["Map", "map-constructor"],
  ["Buffer", "buffer"],
  ["expect", "expect"],
  ["String", "string"],
  ["globalThis", "global"],
  ["global", "global"],
  ["window", "global"],
]);
const INSTANCE_ROLES = new Map([
  ["set-constructor", "set"],
  ["map-constructor", "map"],
]);
const CONTRACT =
  /^json-identity-contract: (bytes|digest|ordered-tuple); owner: ([^;\r\n]+); reason: (\S[^\r\n]*)$/u;
const DEFAULT_LIMITS = Object.freeze({ maxFrames: 64, maxSteps: 100_000 });
const LIMIT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: Object.fromEntries(
    Object.keys(DEFAULT_LIMITS).map((name) => [
      name,
      {
        anyOf: [
          { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
          { const: false },
        ],
      },
    ]),
  ),
};

function propertyName(/** @type {*} */ node) {
  if (!node.computed && node.property?.type === "Identifier")
    return node.property.name;
  if (node.property?.type === "Literal") return String(node.property.value);
  return null;
}

/** @type {import("eslint").Rule.RuleModule} */
const rule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Reject raw JSON serialization used as equality or identity.",
    },
    schema: [{ anyOf: [LIMIT_SCHEMA, { const: false }] }],
    messages: {
      identity:
        "JSON.stringify is order-sensitive. Compare structured data or use a reviewed canonical identity; declare an intentional byte/digest/ordered-tuple contract locally.",
      contract:
        "Use one immediately preceding line: json-identity-contract: bytes|digest|ordered-tuple; owner: OWNER; reason: REASON.",
      unused:
        "Unused JSON identity contract: attach it immediately before the serializer used by an identity operation.",
      analysisLimit:
        "JSON identity analysis exceeded {{maxFrames}} lexical frames or {{maxSteps}} steps; simplify the alias graph or explicitly adjust its resource limits.",
    },
  },
  create(/** @type {*} */ context) {
    const source = context.sourceCode;
    const contracts = source
      .getAllComments()
      .filter((/** @type {*} */ comment) =>
        comment.value.trim().startsWith("json-identity-contract:"),
      );
    // ESLint's scope facts include decoded names for escaped identifiers.
    function possibleRoot(/** @type {*} */ reference) {
      const id = reference.identifier;
      if (!SERIALIZER_ROOTS.has(id.name)) return false;
      const member = id.parent;
      if (
        id.name !== "JSON" ||
        member.type !== "MemberExpression" ||
        member.object !== id
      )
        return true;
      const key = propertyName(member);
      return key === null || key === "stringify";
    }
    const maySerialize = source.scopeManager.scopes.some(
      (/** @type {*} */ scope) =>
        scope.through.some(possibleRoot) ||
        scope.variables.some(
          (/** @type {*} */ bound) =>
            SERIALIZER_ROOTS.has(bound.name) &&
            !bound.defs.length &&
            bound.references.some(possibleRoot),
        ),
    );
    if (!maySerialize && !contracts.length) return {};
    const options = context.options[0];
    const limit = (/** @type {keyof typeof DEFAULT_LIMITS} */ name) =>
      options === false || options?.[name] === false
        ? Infinity
        : (options?.[name] ?? DEFAULT_LIMITS[name]);
    const limits = {
      maxFrames: limit("maxFrames"),
      maxSteps: limit("maxSteps"),
    };
    const used = new Set();
    const reported = new Set();
    const contractsByLine = new Map();
    for (const comment of contracts) {
      const line = comment.loc.end.line;
      const entries = contractsByLine.get(line) ?? [];
      entries.push(comment);
      contractsByLine.set(line, entries);
    }
    const /** @type {any[]} */ sinks = [];
    /** @type {WeakMap<object, {node: any, path: string[]}[]>} */
    const valuesByBinding = new WeakMap();
    const pathsByPattern = new WeakMap();
    const directBindings = new WeakSet();
    const propertiesByObject = new WeakMap();
    let remainingAnalysisSteps = limits.maxSteps;
    let analysisLimited = false;

    function withinBudget(/** @type {*} */ seen) {
      if (seen.size >= limits.maxFrames || --remainingAnalysisSteps < 0) {
        analysisLimited = true;
        return false;
      }
      return true;
    }

    // AST indexes contain only direct, context-independent facts. Recursive
    // alias results still use the caller's cycle guard and global allowance.
    function bindingPath(/** @type {*} */ pattern, /** @type {*} */ target) {
      // A plain identifier has just one node and no projection. Charge its
      // first visit like the full index, without building a map per variable.
      if (pattern.type === "Identifier") {
        if (!directBindings.has(pattern)) {
          directBindings.add(pattern);
          if (--remainingAnalysisSteps < 0) analysisLimited = true;
        }
        return pattern === target ? [] : null;
      }
      let paths = pathsByPattern.get(pattern);
      if (!paths) {
        paths = new WeakMap();
        pathsByPattern.set(pattern, paths);
        const pending = [
          { node: pattern, path: /** @type {string[]} */ ([]), depth: 0 },
        ];
        while (pending.length) {
          const { node, path, depth } = /** @type {any} */ (pending.pop());
          if (!node) continue;
          if (depth >= limits.maxFrames || --remainingAnalysisSteps < 0) {
            analysisLimited = true;
            break;
          }
          paths.set(node, path);
          if (node.type === "AssignmentPattern")
            pending.push({ node: node.left, path, depth: depth + 1 });
          else if (node.type === "ObjectPattern") {
            for (const property of node.properties)
              if (--remainingAnalysisSteps < 0) {
                analysisLimited = true;
                break;
              } else if (property.type === "Property" && !property.computed)
                pending.push({
                  node: property.value,
                  path: [
                    ...path,
                    property.key.name ?? String(property.key.value),
                  ],
                  depth: depth + 1,
                });
          } else if (node.type === "ArrayPattern") {
            for (const [index, element] of node.elements.entries())
              if (--remainingAnalysisSteps < 0) {
                analysisLimited = true;
                break;
              } else
                pending.push({
                  node: element,
                  path: [...path, String(index)],
                  depth: depth + 1,
                });
          }
        }
      }
      return paths.get(target) ?? null;
    }

    function selectedValue(/** @type {*} */ node, /** @type {string} */ name) {
      if (node?.type === "ArrayExpression") return node.elements[Number(name)];
      if (node?.type !== "ObjectExpression") return null;
      let properties = propertiesByObject.get(node);
      if (!properties) {
        properties = new Map();
        propertiesByObject.set(node, properties);
        for (const property of node.properties) {
          if (--remainingAnalysisSteps < 0) {
            analysisLimited = true;
            break;
          }
          if (property.type !== "Property" || property.computed) continue;
          const key = property.key.name ?? String(property.key.value);
          if (!properties.has(key)) properties.set(key, property.value);
        }
      }
      return properties.get(name);
    }

    function variable(/** @type {*} */ node) {
      for (let scope = source.getScope(node); scope; scope = scope.upper) {
        const bound = scope.set.get(node.name);
        if (bound) return bound;
      }
      return null;
    }

    function values(/** @type {*} */ node, bound = variable(node)) {
      if (!bound) return [];
      // ESLint has finished scope analysis before listeners run. Cache only
      // direct writes; recursive results depend on the caller's cycle guard.
      const cached = valuesByBinding.get(bound);
      if (cached) return cached;
      const /** @type {any[]} */ entries = [];
      for (const definition of bound.defs) {
        if (definition.type === "Variable" && definition.node.init) {
          entries.push({
            node: definition.node.init,
            path: bindingPath(definition.node.id, definition.name) ?? [],
          });
        }
      }
      for (const reference of bound.references) {
        if (reference.isWrite() && reference.writeExpr && !reference.init) {
          let parent = reference.identifier.parent;
          while (
            parent &&
            ![
              "AssignmentExpression",
              "VariableDeclarator",
              "FunctionDeclaration",
              "FunctionExpression",
              "ArrowFunctionExpression",
            ].includes(parent.type)
          )
            parent = parent.parent;
          entries.push({
            node: reference.writeExpr,
            path:
              parent?.type === "AssignmentExpression"
                ? (bindingPath(parent.left, reference.identifier) ?? [])
                : [],
          });
        }
      }
      valuesByBinding.set(bound, entries);
      return entries;
    }

    // Each synchronous walk tracks only its active ancestors. Always pop on
    // return so sibling projections can revisit the same binding independently.
    /** @returns {*} */ function projectedValues(
      /** @type {*} */ node,
      /** @type {*} */ path,
      /** @type {Set<object>} */ seen,
    ) {
      if (!node || seen.has(node) || !withinBudget(seen)) return [];
      if (!path.length) return [node];
      const entries = node.type === "Identifier" ? values(node) : null;
      if (entries && !entries.length) return [];
      seen.add(node);
      try {
        if (entries) {
          if (entries.length === 1 && !entries[0].path.length)
            return projectedValues(entries[0].node, path, seen);
          return entries.flatMap((entry) =>
            projectedValues(
              entry.node,
              entry.path.length ? [...entry.path, ...path] : path,
              seen,
            ),
          );
        }
        const selected = selectedValue(node, path[0]);
        if (selected) return projectedValues(selected, path.slice(1), seen);
        if (node.type === "MemberExpression") {
          const name = propertyName(node);
          if (name !== null)
            return projectedValues(node.object, [name, ...path], seen);
        }
        return [];
      } finally {
        seen.delete(node);
      }
    }

    /** @returns {*} */ function rolesAt(
      /** @type {*} */ node,
      /** @type {*} */ path,
      /** @type {*} */ seen,
    ) {
      if (!path.length) return roles(node, seen);
      const selected = projectedValues(node, [path[0]], seen);
      if (selected.length === 1 && path.length === 1)
        return roles(selected[0], seen);
      if (selected.length)
        return selected.flatMap((/** @type {*} */ value) =>
          rolesAt(value, path.slice(1), seen),
        );
      const candidates = roles(node, seen);
      if (!candidates.length) return [];
      if (candidates.length === 1 && path.length === 1) {
        const role = memberRole(candidates[0], path[0]);
        return role ? [role] : [];
      }
      return path.reduce(
        (/** @type {*} */ current, /** @type {*} */ name) =>
          current
            .map((/** @type {*} */ role) => memberRole(role, name))
            .filter(Boolean),
        candidates,
      );
    }

    function memberRole(/** @type {*} */ role, /** @type {*} */ name) {
      if (
        ["stringify", "compare", "expect", "matcher", "hash-factory"].includes(
          role,
        ) &&
        name === "bind"
      )
        return `${role}-bound`;
      if (role === "global") return ROOT_ROLES.get(name) ?? null;
      if (role === "buffer-module" && name === "Buffer") return "buffer";
      if (role === "json" && name === "stringify") return "stringify";
      if (role === "object" && name === "is") return "compare";
      if (role === "assert" && ASSERTIONS.has(name)) return "compare";
      if (role === "assert" && name === "strict") return "assert";
      if (role === "buffer" && name === "from") return "buffer-from";
      if (role === "crypto" && ["createHash", "createHmac"].includes(name))
        return "hash-factory";
      if (role === "stringify" && ["call", "apply"].includes(name))
        return "stringify";
      if (
        role === "expect-result" &&
        ["not", "resolves", "rejects"].includes(name)
      )
        return role;
      if (role === "expect-result" && MATCHERS.has(name)) return "matcher";
      return null;
    }

    /** @returns {*} */ function roles(
      /** @type {*} */ node,
      seen = new Set(),
    ) {
      if (!node || seen.has(node) || !withinBudget(seen)) return [];
      if (node.type === "Literal") return [];
      if (node.type === "ArrayExpression") return ["array"];
      const bound = node.type === "Identifier" ? variable(node) : null;
      if (node.type === "Identifier" && !bound?.defs.length) {
        const role = ROOT_ROLES.get(node.name);
        return role ? [role] : [];
      }
      seen.add(node);
      try {
        if (node.type === "ChainExpression")
          return roles(node.expression, seen);
        if (node.type === "Identifier") {
          const imported = bound.defs.find(
            (/** @type {*} */ definition) =>
              definition.type === "ImportBinding",
          );
          if (imported) {
            const from = imported.parent.source.value;
            const name = imported.node.imported?.name;
            if (["@jest/globals", "vitest"].includes(from) && name === "expect")
              return ["expect"];
            if (/^(?:node:)?buffer$/u.test(from))
              return name === "Buffer"
                ? ["buffer"]
                : imported.node.type === "ImportSpecifier"
                  ? []
                  : ["buffer-module"];
            if (/^(?:node:)?assert(?:\/strict)?$/u.test(from))
              return name && ASSERTIONS.has(name) ? ["compare"] : ["assert"];
            if (/^(?:node:)?crypto$/u.test(from))
              return ["createHash", "createHmac"].includes(name)
                ? ["hash-factory"]
                : ["crypto"];
            return [];
          }
          const entries = values(node, bound);
          if (!entries.length) return [];
          if (entries.length === 1)
            return rolesAt(entries[0].node, entries[0].path, seen);
          return entries.flatMap((entry) =>
            rolesAt(entry.node, entry.path, seen),
          );
        }
        if (node.type === "MemberExpression")
          return rolesAt(node.object, [propertyName(node)], seen);
        if (node.type === "NewExpression")
          return roles(node.callee, seen)
            .map((/** @type {*} */ role) => INSTANCE_ROLES.get(role))
            .filter(Boolean);
        if (node.type === "CallExpression") {
          const /** @type {any} */ called = roles(node.callee, seen);
          const /** @type {any} */ boundRole = called.find(
              (/** @type {*} */ role) => role.endsWith("-bound"),
            );
          if (boundRole) return [boundRole.slice(0, -6)];
          if (called.includes("expect")) return ["expect-result"];
          if (called.includes("hash-factory")) return ["hash"];
          if (
            node.callee.type === "MemberExpression" &&
            propertyName(node.callee) === "update" &&
            roles(node.callee.object, seen).includes("hash")
          )
            return ["hash"];
          if (
            node.callee.type === "Identifier" &&
            node.callee.name === "require" &&
            !variable(node.callee)?.defs.length
          ) {
            const from = node.arguments[0]?.value;
            if (
              typeof from === "string" &&
              /^(?:node:)?assert(?:\/strict)?$/u.test(from)
            )
              return ["assert"];
            if (typeof from === "string" && /^(?:node:)?crypto$/u.test(from))
              return ["crypto"];
            if (typeof from === "string" && /^(?:node:)?buffer$/u.test(from))
              return ["buffer-module"];
          }
        }
        return [];
      } finally {
        seen.delete(node);
      }
    }

    // Visit origins in depth-first order. Report each one as it is found
    // so the caller does not need to collect intermediate result arrays.
    function inspect(/** @type {*} */ node, /** @type {Set<object>} */ seen) {
      if (!node || seen.has(node) || !withinBudget(seen)) return;
      if (node.type === "Literal") return;
      seen.add(node);
      try {
        switch (node.type) {
          case "ChainExpression":
            inspect(node.expression, seen);
            break;
          case "Identifier":
            for (const entry of values(node))
              for (const value of projectedValues(entry.node, entry.path, seen))
                inspect(value, seen);
            break;
          case "MemberExpression": {
            const name = propertyName(node);
            if (name !== null)
              for (const value of projectedValues(node.object, [name], seen))
                inspect(value, seen);
            break;
          }
          case "CallExpression": {
            const called = roles(node.callee);
            if (called.includes("stringify")) inspectOrigin(node);
            else if (
              called.includes("buffer-from") ||
              called.includes("string")
            )
              inspect(node.arguments[0], seen);
            else if (
              node.callee.type === "MemberExpression" &&
              [
                "toString",
                "trim",
                "trimStart",
                "trimEnd",
                "normalize",
                "replace",
                "replaceAll",
              ].includes(propertyName(node.callee))
            )
              inspect(node.callee.object, seen);
            break;
          }
          case "TemplateLiteral":
            for (const expression of node.expressions)
              inspect(expression, seen);
            break;
          case "BinaryExpression":
          case "LogicalExpression":
            if (node.type === "LogicalExpression" || node.operator === "+") {
              inspect(node.left, seen);
              inspect(node.right, seen);
            }
            break;
          case "ConditionalExpression":
            inspect(node.consequent, seen);
            inspect(node.alternate, seen);
            break;
          case "SequenceExpression":
            inspect(node.expressions.at(-1), seen);
            break;
          case "AssignmentExpression":
            inspect(node.right, seen);
            break;
          case "AwaitExpression":
            inspect(node.argument, seen);
            break;
        }
      } finally {
        seen.delete(node);
      }
    }

    function inspectOrigin(/** @type {*} */ origin) {
      if (reported.has(origin)) return;
      reported.add(origin);
      if (!contracts.length)
        return context.report({ node: origin, messageId: "identity" });
      const starts = new Set([origin.loc.start.line]);
      for (let parent = origin.parent; parent; parent = parent.parent) {
        if (
          [
            "VariableDeclaration",
            "ExpressionStatement",
            "ReturnStatement",
            "IfStatement",
          ].includes(parent.type)
        ) {
          starts.add(parent.loc.start.line);
          break;
        }
        if (
          [
            "BlockStatement",
            "ArrowFunctionExpression",
            "FunctionExpression",
            "FunctionDeclaration",
          ].includes(parent.type)
        )
          break;
      }
      let attached;
      let attachedCount = 0;
      for (const line of starts) {
        const entries = contractsByLine.get(line - 1);
        attachedCount += entries?.length ?? 0;
        if (entries?.length) attached = entries[0];
        if (attachedCount > 1) break;
      }
      if (
        attachedCount === 1 &&
        attached.type === "Line" &&
        !used.has(attached) &&
        !source.lines[attached.loc.start.line - 1]
          .slice(0, attached.loc.start.column)
          .trim() &&
        CONTRACT.exec(attached.value.trim())?.[2].trim()
      ) {
        used.add(attached);
      } else context.report({ node: origin, messageId: "identity" });
    }

    function collectExpectArguments(/** @type {*} */ node) {
      while (node?.type === "MemberExpression") node = node.object;
      if (
        node?.type === "CallExpression" &&
        roles(node.callee).includes("expect")
      )
        for (const argument of node.arguments) sinks.push(argument);
    }

    function collectMatcherArguments(/** @type {*} */ node, seen = new Set()) {
      if (!node || seen.has(node) || !withinBudget(seen)) return;
      seen.add(node);
      try {
        if (node.type === "ChainExpression")
          return collectMatcherArguments(node.expression, seen);
        if (
          node.type === "CallExpression" &&
          node.callee.type === "MemberExpression" &&
          propertyName(node.callee) === "bind"
        )
          return collectMatcherArguments(node.callee.object, seen);
        if (node.type === "Identifier") {
          for (const entry of values(node))
            for (const value of projectedValues(entry.node, entry.path, seen))
              collectMatcherArguments(value, seen);
        } else if (node.type === "MemberExpression")
          collectExpectArguments(node.object);
      } finally {
        seen.delete(node);
      }
    }

    function collectionElements(
      /** @type {*} */ node,
      /** @type {*} */ map,
      seen = new Set(),
    ) {
      if (!node || seen.has(node) || !withinBudget(seen)) return;
      seen.add(node);
      try {
        if (node.type === "Identifier") {
          for (const entry of values(node))
            for (const value of projectedValues(entry.node, entry.path, seen))
              collectionElements(value, map, seen);
        } else if (node.type === "ArrayExpression") {
          for (const entry of node.elements)
            sinks.push(map ? selectedValue(entry, "0") : entry);
        } else if (
          node.type === "CallExpression" &&
          node.callee.type === "MemberExpression" &&
          propertyName(node.callee) === "map"
        ) {
          const callback = node.arguments[0];
          if (
            callback?.type === "ArrowFunctionExpression" &&
            callback.body.type !== "BlockStatement"
          ) {
            sinks.push(map ? selectedValue(callback.body, "0") : callback.body);
          }
        }
      } finally {
        seen.delete(node);
      }
    }

    const listeners = {
      BinaryExpression(/** @type {*} */ node) {
        if (EQUALITY.has(node.operator)) sinks.push(node.left, node.right);
      },
      MemberExpression(/** @type {*} */ node) {
        if (node.computed) sinks.push(node.property);
      },
      Property(/** @type {*} */ node) {
        if (node.computed) sinks.push(node.key);
      },
      NewExpression(/** @type {*} */ node) {
        const called = roles(node.callee);
        if (called.includes("set-constructor"))
          collectionElements(node.arguments[0], false);
        if (called.includes("map-constructor"))
          collectionElements(node.arguments[0], true);
      },
      CallExpression(/** @type {*} */ node) {
        // Unbound ordinary callees cannot be any of the supported sinks.
        if (
          node.callee.type === "Identifier" &&
          !ROOT_ROLES.has(node.callee.name) &&
          !variable(node.callee)?.defs.length
        )
          return;
        const called = roles(node.callee);
        if (called.includes("compare"))
          sinks.push(...node.arguments.slice(0, 2));
        if (called.includes("matcher")) {
          if (node.arguments.length) sinks.push(node.arguments[0]);
          collectMatcherArguments(node.callee);
        }
        if (node.callee.type !== "MemberExpression") return;
        const receiver = roles(node.callee.object);
        const name = propertyName(node.callee);
        if (
          (receiver.includes("set") &&
            ["add", "has", "delete"].includes(name)) ||
          (receiver.includes("map") &&
            ["set", "get", "has", "delete"].includes(name)) ||
          (receiver.includes("array") &&
            ["includes", "indexOf", "lastIndexOf"].includes(name)) ||
          (receiver.includes("hash") && name === "update")
        )
          sinks.push(node.arguments[0]);
      },
      "Program:exit"(/** @type {*} */ node) {
        const seen = new Set();
        for (const sink of sinks) {
          if (remainingAnalysisSteps < 0) break;
          inspect(sink, seen);
        }
        if (analysisLimited)
          context.report({ node, messageId: "analysisLimit", data: limits });
        for (const comment of contracts) {
          if (!used.has(comment))
            context.report({
              loc: comment.loc,
              messageId:
                CONTRACT.test(comment.value.trim()) && comment.type === "Line"
                  ? "unused"
                  : "contract",
            });
        }
      },
    };
    return maySerialize
      ? listeners
      : { "Program:exit": listeners["Program:exit"] };
  },
};
export default rule;
