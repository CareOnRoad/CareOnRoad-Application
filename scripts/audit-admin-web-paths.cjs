const fs = require("fs");
const path = require("path");

/**
 * Audits every HTTP call the web admin API layer makes against the routes
 * the backend actually exposes — checking BOTH the path AND the HTTP method.
 *
 * Why this script exists:
 *
 * `audit-admin-web-coverage.cjs` proves a wrapper EXISTS. It cannot prove the
 * wrapper points at a real route, or that the route accepts that method.
 * Those two mistakes are invisible to it, and both were shipped:
 *
 *   - `GET /api/v1/admin/traffic/app-store` -> 405 (the route only exports POST)
 *   - `GET /api/v1/admin/dashboard/service-requests` -> 404 (the backend
 *     directory is `dashboard/requests`, not `dashboard/service-requests`)
 *
 * This script catches both classes of mistake.
 *
 * It runs fully offline: it reads route files and web sources, and never
 * touches the network.
 */

const root = process.cwd();
const apiAppDir = path.join(root, "apps/api/app");
const webSrcDir = path.join(root, "apps/web/src");

/* --------------------------------------------------------------------------
 * 1. Collect every backend route path and the HTTP methods it exports.
 * ----------------------------------------------------------------------- */

/**
 * Builds `routePath -> Set<method>` from the Next.js route files.
 *
 * Route groups (`(protected)`) and dynamic segments (`[id]`) are handled:
 * a group segment contributes nothing to the URL, a dynamic segment is kept
 * so it can be matched against a concrete request path.
 */
function collectBackendRoutes(dir, prefix = "") {
  const map = new Map();
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return map;
  }

  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // `(group)` folders are not part of the URL.
      const segment = entry.name.startsWith("(") && entry.name.endsWith(")") ? "" : entry.name;
      for (const [key, value] of collectBackendRoutes(full, `${prefix}/${segment}`)) {
        map.set(key, value);
      }
      continue;
    }
    if (!/^route\.tsx?$/.test(entry.name)) continue;

    const source = fs.readFileSync(full, "utf8");
    const methods = new Set();
    for (const match of source.matchAll(
      /export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g
    )) {
      methods.add(match[1]);
    }
    const routePath = prefix.replace(/\/+$/, "") || "/";
    map.set(routePath, methods);
  }

  return map;
}

const backendRoutes = collectBackendRoutes(apiAppDir);

/* --------------------------------------------------------------------------
 * 2. Extract the (path, method) pairs the web requests.
 * ----------------------------------------------------------------------- */

function walk(dir, predicate, acc = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      walk(full, predicate, acc);
    } else if (predicate(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

/**
 * Finds every call to `fn` and returns the balanced argument text.
 *
 * A naive regex fails on multi-line template literals and on nested calls
 * like `apiFetch(url, { method: "POST", body: JSON.stringify({ a: b }) })`,
 * so this scans character by character and tracks string/template state and
 * parenthesis depth.
 */
function extractCalls(source, fn) {
  const calls = [];
  let index = 0;

  while ((index = source.indexOf(fn, index)) !== -1) {
    const before = source.slice(Math.max(0, index - 12), index);
    // Skip imports, member access (`x.apiFetch`) and longer identifiers
    // that merely end with the same word (`myApiFetch`).
    if (/[.\w$]$/.test(before)) {
      index += fn.length;
      continue;
    }

    let cursor = index + fn.length;

    // Skip an optional generic parameter list: `apiFetch<T>(...)`.
    if (source[cursor] === "<") {
      let depth = 0;
      while (cursor < source.length) {
        if (source[cursor] === "<") depth += 1;
        else if (source[cursor] === ">") {
          depth -= 1;
          if (depth === 0) {
            cursor += 1;
            break;
          }
        }
        cursor += 1;
      }
    }

    while (cursor < source.length && /\s/.test(source[cursor])) cursor += 1;
    if (source[cursor] !== "(") {
      index += fn.length;
      continue;
    }

    const open = cursor;
    let depth = 0;
    let quote = null;
    while (cursor < source.length) {
      const char = source[cursor];
      if (quote) {
        if (char === "\\") cursor += 1;
        else if (char === quote) quote = null;
      } else if (char === '"' || char === "'" || char === "`") {
        quote = char;
      } else if (char === "(") {
        depth += 1;
      } else if (char === ")") {
        depth -= 1;
        if (depth === 0) break;
      }
      cursor += 1;
    }

    calls.push(source.slice(open + 1, cursor));
    index = cursor + 1;
  }

  return calls;
}

/** Splits an argument list at its top level. */
function splitArgs(args) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let current = "";

  for (let i = 0; i < args.length; i += 1) {
    const char = args[i];
    if (quote) {
      current += char;
      if (char === "\\") {
        current += args[i + 1] ?? "";
        i += 1;
      } else if (char === quote) {
        quote = null;
      }
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      current += char;
      continue;
    }
    if (char === "(" || char === "[" || char === "{") depth += 1;
    if (char === ")" || char === "]" || char === "}") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) parts.push(current);
  return parts.map((part) => part.trim());
}

/**
 * Normalises a path literal into a comparable request path.
 *
 * `${...}` becomes `*` — a wildcard segment. A wildcard matches any single
 * backend segment, including a dynamic `[param]` one.
 *
 * The interpolation is matched with a BRACE-BALANCED scan, not a regex:
 * `${buildQuery({ from: query.from })}` contains nested braces, and a naive
 * `\$\{[^}]*\}` would stop at the first `}` and leave `)}` in the path.
 */
function toRequestPath(pathLiteral) {
  // The query string is stripped BEFORE the interpolation scan: a path like
  // `/admin/reminders${buildQuery({...})}` ends with an interpolation, and
  // stripping the query afterwards would be too late.
  const withoutQuery = pathLiteral.split("?")[0];

  let result = "";
  let index = 0;

  while (index < withoutQuery.length) {
    if (withoutQuery.startsWith("${", index)) {
      let depth = 0;
      let cursor = index;
      while (cursor < withoutQuery.length) {
        if (withoutQuery[cursor] === "{") depth += 1;
        else if (withoutQuery[cursor] === "}") {
          depth -= 1;
          if (depth === 0) break;
        }
        cursor += 1;
      }
      const inner = withoutQuery.slice(index + 2, cursor).trim();

      // `buildQuery(...)` produces a QUERY STRING (`?a=b`), never a path
      // segment, so it is dropped rather than turned into a wildcard.
      if (!/^buildQuery\b/.test(inner)) {
        result += "*";
      }
      index = cursor + 1;
      continue;
    }
    result += withoutQuery[index];
    index += 1;
  }

  return result.replace(/\/+$/, "") || "/";
}

/* --------------------------------------------------------------------------
 * 3. Match a request path against the backend routes.
 * ----------------------------------------------------------------------- */

/** Finds every backend route whose shape matches the request path. */
function matchBackendRoutes(requestPath) {
  const requestSegments = requestPath.split("/").filter(Boolean);
  const hits = [];

  for (const [routePath, methods] of backendRoutes) {
    const routeSegments = routePath.split("/").filter(Boolean);
    if (routeSegments.length !== requestSegments.length) continue;

    let matches = true;
    for (let i = 0; i < requestSegments.length; i += 1) {
      const request = requestSegments[i];
      const route = routeSegments[i];
      if (request === "*") continue;
      if (request === route) continue;
      matches = false;
      break;
    }
    if (matches) hits.push({ routePath, methods });
  }

  return hits;
}

/**
 * Extracts the identifier names inside `${...}` interpolations.
 *
 * Brace-balanced, for the same reason as `toRequestPath`: a nested object
 * literal must not truncate the match.
 */
function extractInterpolationNames(pathLiteral) {
  const names = [];
  let index = 0;

  while (index < pathLiteral.length) {
    if (pathLiteral.startsWith("${", index)) {
      let depth = 0;
      let cursor = index;
      while (cursor < pathLiteral.length) {
        if (pathLiteral[cursor] === "{") depth += 1;
        else if (pathLiteral[cursor] === "}") {
          depth -= 1;
          if (depth === 0) break;
        }
        cursor += 1;
      }
      const inner = pathLiteral.slice(index + 2, cursor).trim();
      const nameMatch = inner.match(/^([A-Za-z_$][\w$]*)/);
      if (nameMatch) names.push(nameMatch[1]);
      index = cursor + 1;
      continue;
    }
    index += 1;
  }

  return names;
}

/* --------------------------------------------------------------------------
 * 4. Resolve the concrete values a wildcard segment can take.
 * ----------------------------------------------------------------------- */

/**
 * Collects the literal members of a UNION-typed variable.
 *
 * `type AdminDashboardView = "summary" | "dispatch" | ...` gives the exact
 * set of values the web can put in the path. Resolving those values against
 * the backend routes is what catches a typo the wildcard would hide:
 * `/dashboard/${view}` matches every dashboard route, so
 * `service-requests` (when the backend directory is `requests`) looks fine
 * to a path-shape check but returns 404 at runtime.
 *
 * The union is keyed by the TYPE NAME. A path interpolation is a VARIABLE
 * name (`${view}`), so the variable is mapped to its type through the
 * function signature that receives it.
 */
function collectUnionLiteralValues(files) {
  /** `typeName -> Set<literal>` for every union type alias found. */
  const unions = new Map();

  const unionPattern = /type\s+([A-Za-z_$][\w$]*)\s*=\s*([^;]+);/g;

  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(unionPattern)) {
      const name = match[1];
      const members = match[2].match(/"([^"]+)"/g);
      if (!members || members.length < 2) continue;
      const values = members.map((member) => member.slice(1, -1));
      if (!unions.has(name)) unions.set(name, new Set());
      for (const value of values) unions.get(name).add(value);
    }
  }

  return unions;
}

/**
 * Maps a PARAMETER name to the union type it carries.
 *
 * `function fetchAdminDashboard(session: Session, view: AdminDashboardView)`
 * tells us that the `view` parameter only ever holds one of the
 * `AdminDashboardView` literals. Without this, the wildcard would hide a
 * wrong segment value.
 */
function collectParameterTypes(files) {
  /** `parameterName -> typeName` */
  const parameterTypes = new Map();

  // `function name(...): ...` and `name(...): ...` (a method or arrow).
  const signaturePattern =
    /(?:function\s+[A-Za-z_$][\w$]*|export\s+function\s+[A-Za-z_$][\w$]*)\s*\(([^)]*)\)/g;

  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(signaturePattern)) {
      const parameters = match[1];
      for (const parameter of parameters.split(",")) {
        const trimmed = parameter.trim();
        const typed = trimmed.match(/^([A-Za-z_$][\w$]*)\s*:\s*([A-Za-z_$][\w$]*)/);
        if (!typed) continue;
        const [, parameterName, typeName] = typed;
        if (!parameterTypes.has(parameterName)) {
          parameterTypes.set(parameterName, typeName);
        }
      }
    }
  }

  return parameterTypes;
}

/**
 * Resolves an interpolated segment to the fixed set of values it can take.
 *
 * Returns `null` when the segment is opaque (an id, a plain `string`).
 */
function resolveSegmentValues(inner, unions, parameterTypes) {
  const nameMatch = inner.match(/^([A-Za-z_$][\w$]*)/);
  if (!nameMatch) return null;

  const variableName = nameMatch[1];

  // 1. The variable IS a union type alias.
  const direct = unions.get(variableName);
  if (direct) return direct;

  // 2. The variable is a PARAMETER whose declared type is a union alias.
  const typeName = parameterTypes.get(variableName);
  if (typeName) {
    const viaType = unions.get(typeName);
    if (viaType) return viaType;
  }

  return null;
}

/**
 * Expands one request path into the concrete paths the web can actually send.
 *
 * A path whose wildcard segment is filled by a union-typed variable expands
 * into one concrete path per member. A wildcard filled by something opaque
 * (a plain `string`, an id) stays a wildcard.
 *
 * The expansion substitutes each interpolation IN PLACE, so the static
 * prefix and suffix around it are preserved.
 */
function expandRequestPaths(pathLiteral, unions, parameterTypes) {
  const withoutQuery = pathLiteral.split("?")[0];

  /** Every interpolated span, in order, with its raw inner text. */
  const spans = [];
  let index = 0;

  while (index < withoutQuery.length) {
    if (withoutQuery.startsWith("${", index)) {
      let depth = 0;
      let cursor = index;
      while (cursor < withoutQuery.length) {
        if (withoutQuery[cursor] === "{") depth += 1;
        else if (withoutQuery[cursor] === "}") {
          depth -= 1;
          if (depth === 0) break;
        }
        cursor += 1;
      }
      spans.push({ inner: withoutQuery.slice(index + 2, cursor).trim(), start: index, end: cursor + 1 });
      index = cursor + 1;
      continue;
    }
    index += 1;
  }

  // `buildQuery(...)` produces a query string, not a path segment.
  const pathSpans = spans.filter((span) => !/^buildQuery\b/.test(span.inner));

  if (pathSpans.length === 0) {
    return { paths: [withoutQuery], opaque: false };
  }

  // Which interpolated spans can be resolved to a fixed value set?
  const resolvable = pathSpans.map((span) => ({
    span,
    values: resolveSegmentValues(span.inner, unions, parameterTypes)
  }));

  if (resolvable.some((entry) => entry.values === null)) {
    // At least one segment is opaque (an id, a plain string). Check the shape.
    return { paths: [withoutQuery], opaque: true };
  }

  // Build the cartesian product of the resolvable spans.
  let combinations = [[]];
  for (const entry of resolvable) {
    const next = [];
    for (const combination of combinations) {
      for (const value of entry.values) {
        next.push([...combination, value]);
      }
    }
    combinations = next;
  }

  // Substitute each span in place, using the offsets captured earlier.
  //
  // The spans are substituted RIGHT TO LEFT so that an earlier
  // substitution never shifts the offsets of a later one. Adjacent
  // interpolations (`${view}${buildQuery({...})}`) are common in this
  // codebase, and a left-to-right pass would corrupt them.
  const paths = combinations.map((combination) => {
    let result = withoutQuery;

    for (let i = pathSpans.length - 1; i >= 0; i -= 1) {
      const span = pathSpans[i];
      result = result.slice(0, span.start) + combination[i] + result.slice(span.end);
    }

    return result;
  });

  return { paths, opaque: false };
}

/* --------------------------------------------------------------------------
 * 5. Report.
 * ----------------------------------------------------------------------- */

const problems = [];
const checkedPairs = new Set();

function report(file, method, requestPath, detail) {
  const key = `${method} ${requestPath}`;
  if (checkedPairs.has(key)) return;
  checkedPairs.add(key);

  const hits = matchBackendRoutes(requestPath);
  if (hits.length === 0) {
    const last = requestPath.split("/").pop();
    const near = [...backendRoutes.keys()].filter(
      (route) => route === requestPath || route.endsWith(`/${last}`)
    );
    problems.push({
      kind: "MISSING_ROUTE",
      file,
      method,
      path: requestPath,
      note: detail,
      near: near.slice(0, 6)
    });
    return;
  }

  const allowed = new Set();
  for (const hit of hits) for (const method of hit.methods) allowed.add(method);

  if (!allowed.has(method)) {
    problems.push({
      kind: "METHOD_NOT_ALLOWED",
      file,
      method,
      path: requestPath,
      note: detail,
      allowed: [...allowed].sort(),
      routes: hits.map((hit) => hit.routePath)
    });
  }
}

/**
 * The exported wrapper names that are never CALLED by the web app.
 *
 * A wrapper that is defined but never invoked cannot break the console at
 * runtime, so it must not be reported as a live problem — otherwise the
 * audit would demand its removal. `fetchAdminAppStoreStats` is the concrete
 * case: `GET /api/v1/admin/traffic/app-store` returns 405 (the backend route
 * exports POST only), so the traffic page reads the rating from
 * `GET /api/v1/admin/traffic` and this wrapper is deliberately unused.
 *
 * The DEFINITION itself matches the call pattern (`function name(`), so the
 * declaration site is excluded before the reference set is built.
 */
function collectUnusedExportedWrappers() {
  const definitions = new Map();

  for (const file of walk(webSrcDir, (name) => /\.tsx?$/.test(name))) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(
      /^export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm
    )) {
      definitions.set(match[1], file);
    }
  }

  /** Every identifier that appears anywhere as a call or a reference. */
  const referenced = new Set();

  for (const file of walk(webSrcDir, (name) => /\.tsx?$/.test(name))) {
    const source = fs.readFileSync(file, "utf8");

    // Blank out the declaration sites so a definition never counts as a
    // call to itself.
    const withoutDefinitions = source.replace(
      /(^export\s+(?:async\s+)?function\s+[A-Za-z_$][\w$]*)/gm,
      (match) => " ".repeat(match.length)
    );

    for (const match of withoutDefinitions.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
      referenced.add(match[1]);
    }
  }

  const unused = new Set();
  for (const [name] of definitions) {
    if (!referenced.has(name)) unused.add(name);
  }

  return unused;
}

const webFiles = [
  ...walk(path.join(webSrcDir, "lib", "api"), (name) => /\.tsx?$/.test(name)),
  ...walk(path.join(webSrcDir, "components", "admin"), (name) => /\.tsx?$/.test(name)),
  ...walk(path.join(webSrcDir, "app", "admin"), (name) => /\.tsx?$/.test(name))
];

/** Union types declared anywhere in the web app. */
const unions = collectUnionLiteralValues(
  walk(webSrcDir, (name) => /\.tsx?$/.test(name))
);

/** Parameter name -> declared type, used to resolve a segment to a union. */
const parameterTypes = collectParameterTypes(
  walk(webSrcDir, (name) => /\.tsx?$/.test(name))
);

/**
 * Wrappers that are exported but never called.
 *
 * Their bodies are excluded from the audit, because a function nobody calls
 * cannot send a request at runtime. The DEFINITION still gets checked when
 * the wrapper is reachable from a caller, so a live wrapper is never
 * skipped.
 */
const unusedWrappers = collectUnusedExportedWrappers();

for (const file of webFiles) {
  const source = fs.readFileSync(file, "utf8");
  const relative = path.relative(root, file).split(path.sep).join("/");

  /**
   * The exported function that encloses a given offset.
   *
   * A wrapper that nobody calls cannot send a request at runtime, so its
   * body is skipped. The wrapper name is resolved from the nearest
   * `export function` declaration ABOVE the call site.
   */
  const enclosingExport = (offset) => {
    const head = source.slice(0, offset);
    const matches = [
      ...head.matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g)
    ];
    return matches.length > 0 ? matches[matches.length - 1][1] : null;
  };

  /** Reports one request path, expanding resolvable wildcards first. */
  const check = (method, literal, offset) => {
    const owner = enclosingExport(offset);
    if (owner && unusedWrappers.has(owner)) {
      // The wrapper is exported but never called: it cannot reach the
      // network, so a wrong method inside it is not a live defect.
      return;
    }

    const expansion = expandRequestPaths(literal, unions, parameterTypes);

    if (expansion.opaque) {
      // The wildcard stands for an opaque value (an id). Check the shape.
      report(relative, method, toRequestPath(literal), "opaque segment");
      return;
    }

    for (const concrete of expansion.paths) {
      report(relative, method, toRequestPath(concrete), null);
    }
  };

  // --- Read layer: apiFetch(path, { method?, ... }) ---
  for (const call of extractCalls(source, "apiFetch")) {
    const parts = splitArgs(call);
    if (parts.length < 2) continue;
    const pathMatch = parts[0].match(/^[`"]([\s\S]*?)[`"]$/);
    if (!pathMatch) continue;

    const options = parts.slice(1).join(",");
    const methodMatch = options.match(/method:\s*"([A-Z]+)"/);
    const method = methodMatch ? methodMatch[1] : "GET";

    check(method, pathMatch[1], source.indexOf(call));
  }

  // --- Mutation layer: runAdminCommand({ path, method?, ... }) ---
  for (const call of extractCalls(source, "runAdminCommand")) {
    const parts = splitArgs(call);
    if (parts.length < 1) continue;
    const pathMatch = parts[0].match(/\bpath:\s*[`"]([\s\S]*?)[`"]/);
    if (!pathMatch) continue;

    const methodMatch = parts[0].match(/\bmethod:\s*"([A-Z]+)"/);
    const method = methodMatch ? methodMatch[1] : "POST";

    check(method, pathMatch[1], source.indexOf(call));
  }
}

console.log("=== backend routes ===");
console.log("route files scanned:", backendRoutes.size);
console.log("");
console.log("=== web admin api calls ===");
console.log("unique (method, path) pairs checked:", checkedPairs.size);
console.log("");
console.log("=== problems ===");
if (problems.length === 0) {
  console.log("(none)");
} else {
  for (const problem of problems) {
    console.log(`[${problem.kind}] ${problem.method} ${problem.path}`);
    console.log(`   file:   ${problem.file}`);
    if (problem.note) console.log(`   values: ${problem.note}`);
    if (problem.allowed) console.log(`   allowed methods: ${problem.allowed.join(", ")}`);
    if (problem.routes) console.log(`   matched route:   ${problem.routes.join(" | ")}`);
    if (problem.near && problem.near.length) {
      console.log(`   near routes:     ${problem.near.join(", ")}`);
    }
  }
}
console.log("");
console.log(`total problems: ${problems.length}`);

process.exitCode = problems.length > 0 ? 1 : 0;
