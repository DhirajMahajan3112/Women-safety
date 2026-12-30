/**
 * Finds references to identifiers that are not defined anywhere in scope.
 * Same idea as ESLint's "no-undef", implemented with Babel scope analysis so
 * it does not need a full ESLint install.
 *
 * Usage:  node tools/check-undef.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const cwd = process.cwd();
const appRoot = fs.existsSync(path.join(cwd, "safety-app", "package.json"))
  ? path.join(cwd, "safety-app")
  : cwd;
const require = createRequire(path.join(appRoot, "package.json"));
const parser = require("@babel/parser");
const traverse = require("@babel/traverse").default;

const SRC = path.join(appRoot, "src");

const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.jsx?$/.test(entry.name)) files.push(full);
  }
})(SRC);

const GLOBALS = new Set([
  "require", "module", "exports", "console", "process", "global", "globalThis",
  "Math", "JSON", "Object", "Array", "String", "Number", "Boolean", "Date", "RegExp",
  "Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError", "Promise",
  "Symbol", "Map", "Set", "WeakMap", "WeakSet", "Reflect", "Proxy", "parseInt",
  "parseFloat", "isNaN", "isFinite", "encodeURIComponent", "decodeURIComponent",
  "encodeURI", "decodeURI", "undefined", "arguments", "Intl", "BigInt", "URL",
  "URLSearchParams", "FormData", "Headers", "Request", "Response", "Blob", "File",
  "AbortController", "TextEncoder", "TextDecoder", "structuredClone", "queueMicrotask",
  "ArrayBuffer", "SharedArrayBuffer", "DataView", "Int8Array", "Uint8Array",
  "Uint8ClampedArray", "Int16Array", "Uint16Array", "Int32Array", "Uint32Array",
  "Float32Array", "Float64Array", "BigInt64Array", "BigUint64Array", "Atomics",
  "setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame",
  "cancelAnimationFrame", "React", "JSX", "__DEV__", "NaN", "Infinity", "fetch",
]);

const problems = [];

for (const file of files) {
  const code = fs.readFileSync(file, "utf8");
  const rel = path.relative(process.cwd(), file);

  let ast;
  try {
    ast = parser.parse(code, {
      sourceType: "module",
      plugins: ["jsx", "classProperties", "objectRestSpread"],
      errorRecovery: false,
    });
  } catch (e) {
    problems.push({ file: rel, line: e.loc?.line ?? 0, name: `PARSE ERROR: ${e.message}` });
    continue;
  }

  const report = (name, node) => {
    problems.push({ file: rel, line: node.loc?.start.line ?? 0, name });
  };

  traverse(ast, {
    ReferencedIdentifier(p) {
      const name = p.node.name;
      if (GLOBALS.has(name)) return;
      if (p.scope.getBinding(name)) return;
      // `import()` and JSX attributes are handled elsewhere.
      if (p.parentPath.isJSXAttribute()) return;
      if (p.parentPath.isObjectProperty() && p.parentPath.node.key === p.node && !p.parentPath.node.computed) return;
      if (p.parentPath.isMemberExpression() && p.parentPath.node.property === p.node && !p.parentPath.node.computed) return;
      report(name, p.node);
    },
    JSXIdentifier(p) {
      const name = p.node.name;
      if (GLOBALS.has(name)) return;
      if (!/^[A-Z]/.test(name)) return; // lowercase = host element (View, Text…)
      if (p.parentPath.isJSXMemberExpression()) return;
      if (p.parentPath.isJSXAttribute()) return;
      if (p.scope.getBinding(name)) return;
      report(`<${name}>`, p.node);
    },
  });
}

if (!problems.length) {
  console.log("OK - no undefined references found.");
} else {
  console.log(`Found ${problems.length} undefined reference(s):\n`);
  for (const p of problems.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) {
    console.log(`  ${p.file}:${p.line}  ${p.name}`);
  }
  process.exitCode = 1;
}
