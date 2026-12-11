/**
 * Verifies that every named import actually exists as a named export in the
 * target module (and that default imports match a default export).
 * Catches "import { X } from './y'" where X is only a default export - a
 * silent `undefined` that only explodes at render time.
 *
 * Usage:  node tools/check-imports.mjs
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

const parse = (code) =>
  parser.parse(code, {
    sourceType: "module",
    plugins: ["jsx", "classProperties", "objectRestSpread"],
  });

/** Collect exported names of a local module. */
function exportsOf(file) {
  const code = fs.readFileSync(file, "utf8");
  const ast = parse(code);
  const named = new Set();
  let hasDefault = false;

  for (const node of ast.program.body) {
    if (node.type === "ExportDefaultDeclaration") hasDefault = true;
    if (node.type === "ExportNamedDeclaration") {
      if (node.declaration) {
        const d = node.declaration;
        if (d.id) named.add(d.id.name);
        if (d.declarations) for (const x of d.declarations) if (x.id) named.add(x.id.name);
      }
      for (const s of node.specifiers || []) named.add(s.exported.name);
    }
    if (node.type === "ExportAllDeclaration") return { named, hasDefault, star: true };
  }
  return { named, hasDefault, star: false };
}

const problems = [];
const unused = [];

for (const file of files) {
  const code = fs.readFileSync(file, "utf8");
  const rel = path.relative(process.cwd(), file);
  const ast = parse(code);

  const importedNames = [];

  traverse(ast, {
    ImportDeclaration(p) {
      const src = p.node.source.value;
      if (!src.startsWith(".")) return; // package import - skip
      const target = path.resolve(path.dirname(file), src);
      const candidates = [target, `${target}.js`, `${target}.jsx`, path.join(target, "index.js")];
      const resolved = candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
      if (!resolved) {
        problems.push({ file: rel, line: p.node.loc.start.line, name: `cannot resolve module "${src}"` });
        return;
      }
      const info = exportsOf(resolved);
      for (const s of p.node.specifiers) {
        if (s.type === "ImportDefaultSpecifier") {
          if (!info.hasDefault && !info.star) {
            problems.push({
              file: rel,
              line: p.node.loc.start.line,
              name: `"${src}" has no default export (imported as default)`,
            });
          }
          importedNames.push(s.local.name);
        } else if (s.type === "ImportSpecifier") {
          const imported = s.imported.name;
          if (!info.named.has(imported) && !info.star) {
            problems.push({
              file: rel,
              line: p.node.loc.start.line,
              name: `"${src}" does not export { ${imported} } (it is likely a default export)`,
            });
          }
          importedNames.push(s.local.name);
        } else if (s.type === "ImportNamespaceSpecifier") {
          importedNames.push(s.local.name);
        }
      }
    },
  });

  // Unused imports (informational).
  const used = new Set();
  traverse(ast, {
    ReferencedIdentifier(p) {
      used.add(p.node.name);
    },
    JSXIdentifier(p) {
      used.add(p.node.name);
    },
  });
  for (const name of importedNames) {
    if (!used.has(name)) {
      unused.push({ file: rel, name });
    }
  }
}

if (!problems.length) {
  console.log("OK - every import matches a real export.");
} else {
  console.log(`Found ${problems.length} broken import(s):\n`);
  for (const p of problems) console.log(`  ${p.file}:${p.line}  ${p.name}`);
  process.exitCode = 1;
}

if (unused.length) {
  console.log(`\nUnused imports (${unused.length}):`);
  for (const u of unused) console.log(`  ${u.file}  ${u.name}`);
}
