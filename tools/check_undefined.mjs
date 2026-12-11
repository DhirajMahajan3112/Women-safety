/**
 * Lightweight static check for identifiers that are used but never imported
 * or declared in a file. Catches the classic "ReferenceError at runtime" bugs.
 *
 * Usage: node tools/check_undefined.mjs
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(process.cwd(), "safety-app", "src");

const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.jsx?$/.test(entry.name)) files.push(full);
  }
})(ROOT);

const GLOBALS = new Set([
  "require", "console", "Math", "JSON", "Object", "Array", "String", "Number", "Boolean",
  "Date", "RegExp", "Error", "TypeError", "Promise", "Symbol", "Map", "Set", "WeakMap",
  "WeakSet", "parseInt", "parseFloat", "isNaN", "isFinite", "encodeURIComponent",
  "decodeURIComponent", "encodeURI", "decodeURI", "globalThis", "undefined", "null",
  "true", "false", "NaN", "Infinity", "arguments", "this", "React", "JSX", "BigInt",
  "URLSearchParams", "FormData", "fetch", "setTimeout", "clearTimeout", "setInterval",
  "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "AbortController",
  "TextEncoder", "TextDecoder", "structuredClone", "queueMicrotask", "super", "new",
]);

const problems = [];

for (const file of files) {
  const src = fs.readFileSync(file, "utf8");
  const rel = path.relative(process.cwd(), file);

  // Collect declared / imported names.
  const declared = new Set();

  // import ... from
  for (const m of src.matchAll(/import\s+([\s\S]*?)\s+from\s+["'][^"']+["']/g)) {
    const clause = m[1];
    const named = clause.match(/\{([\s\S]*?)\}/);
    if (named) {
      for (const part of named[1].split(",")) {
        const name = part.trim().split(/\s+as\s+/).pop();
        if (name) declared.add(name.trim());
      }
    }
    const def = clause.replace(/\{[\s\S]*?\}/, "").replace(/^\s*,|,\s*$/g, "").trim();
    if (def && !def.startsWith("*")) declared.add(def.replace(/^,/ , "").trim());
    const star = clause.match(/\*\s+as\s+(\w+)/);
    if (star) declared.add(star[1]);
  }

  // const/let/var/function/class declarations
  for (const m of src.matchAll(/(?:const|let|var)\s+([\w$]+)/g)) declared.add(m[1]);
  for (const m of src.matchAll(/(?:const|let|var)\s*\{([\s\S]*?)\}\s*=/g)) {
    for (const part of m[1].split(",")) {
      const name = part.split(":").pop().trim();
      if (name) declared.add(name);
    }
  }
  for (const m of src.matchAll(/(?:const|let|var)\s*\[([\s\S]*?)\]\s*=/g)) {
    for (const part of m[1].split(",")) {
      const name = part.trim();
      if (name) declared.add(name);
    }
  }
  for (const m of src.matchAll(/function\s+([\w$]+)/g)) declared.add(m[1]);
  for (const m of src.matchAll(/class\s+([\w$]+)/g)) declared.add(m[1]);
  for (const m of src.matchAll(/export\s+(?:default\s+)?(?:async\s+)?function\s+([\w$]+)/g)) declared.add(m[1]);
  for (const m of src.matchAll(/(?:async\s+)?function\s+([\w$]+)\s*\(/g)) declared.add(m[1]);

  // function params (rough): destructured and plain
  for (const m of src.matchAll(/function\s*\*?\s*[A-Za-z0-9_$]*\s*\(([^)]*)\)/g)) {
    for (const part of m[1].split(",")) {
      const name = part.trim().split(/[:=]/)[0].trim();
      if (name) declared.add(name);
    }
  }
  for (const m of src.matchAll(/\(([^)]*)\)\s*=>/g)) {
    for (const part of m[1].split(",")) {
      const name = part.trim().split(/[:=]/)[0].trim();
      if (name) declared.add(name);
    }
  }
  for (const m of src.matchAll(/([\w$]+)\s*=>\s*[\{\(\[]/g)) declared.add(m[1]);
  for (const m of src.matchAll(/catch\s*\(\s*([\w$]+)\s*\)/g)) declared.add(m[1]);

  // JSX component names: <Foo /> or <Foo.Bar />
  for (const m of src.matchAll(/<([A-Z][\w$]*)/g)) declared.add(m[1]);

  // Strip strings, comments and template literals so we only look at code.
  const code = src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ")
    .replace(/`(?:\\.|\$\{[^}]*\}|[^`\\])*`/g, " ")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''");

  // Candidate identifiers: Capitalised (components/constants) are the ones
  // that break at runtime, plus known module-ish names.
  const used = new Map();
  for (const m of code.matchAll(/\b([A-Z][A-Za-z0-9_$]{2,})\b/g)) {
    const name = m[1];
    if (declared.has(name) || GLOBALS.has(name)) continue;
    if (!used.has(name)) used.set(name, src.slice(0, m.index).split("\n").length);
  }

  for (const [name, line] of used) {
    problems.push({ file: rel, line, name });
  }
}

if (!problems.length) {
  console.log("OK - no undefined identifiers found.");
} else {
  console.log(`Found ${problems.length} possibly-undefined identifier(s):\n`);
  for (const p of problems) {
    console.log(`  ${p.file}:${p.line}  ${p.name}`);
  }
  process.exitCode = 1;
}
