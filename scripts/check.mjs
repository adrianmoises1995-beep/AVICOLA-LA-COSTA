import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const rootDir = process.cwd();
const jsDir = path.join(rootDir, 'js');
const apiDir = path.join(rootDir, 'api');
const scriptsDir = path.join(rootDir, 'scripts');

function listFiles(dir, ext) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(ext))
    .map((f) => path.join(dir, f));
}

const filesToCheck = [
  ...listFiles(jsDir, '.js'),
  ...listFiles(apiDir, '.mjs'),
  ...listFiles(scriptsDir, '.mjs'),
  path.join(rootDir, 'service-worker.js')
].filter((p) => fs.existsSync(p));

let failed = false;

// 1. Validate ES module syntax for every JS/MJS file (catches errors plain `node --check` misses)
for (const file of filesToCheck) {
  const rel = path.relative(rootDir, file);
  const src = fs.readFileSync(file);
  try {
    execFileSync(process.execPath, ['--input-type=module', '--check'], {
      input: src,
      stdio: ['pipe', 'pipe', 'pipe']
    });
  } catch (err) {
    console.error(`[check] SYNTAX ERROR in ${rel}:`);
    console.error(err.stderr?.toString() || err.message);
    failed = true;
  }
}

// 2. Validate static named ES module imports inside js/ match real exports
const jsFiles = listFiles(jsDir, '.js').map((p) => path.basename(p));
const exportsMap = new Map();
const depsMap = new Map();

for (const name of jsFiles) {
  const content = fs.readFileSync(path.join(jsDir, name), 'utf8');
  const ex = new Set();
  for (const m of content.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)/g)) {
    ex.add(m[1]);
  }
  for (const m of content.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const part of m[1].split(',')) {
      const cleaned = part.trim().split(/\s+as\s+/);
      const exported = (cleaned[1] || cleaned[0]).trim();
      if (exported) ex.add(exported);
    }
  }
  if (/export\s+default\s+/.test(content)) ex.add('default');
  exportsMap.set(name, ex);

  const deps = [];
  for (const m of content.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"](\.\/[^'"]+)['"]/g)) {
    const target = m[2].replace('./', '');
    deps.push(target);
    const targetExports = exportsMap.get(target);
    if (!targetExports && !jsFiles.includes(target)) {
      console.error(`[check] MISSING MODULE: js/${name} imports from ./${target}`);
      failed = true;
    }
  }
  depsMap.set(name, deps);
}

for (const name of jsFiles) {
  const content = fs.readFileSync(path.join(jsDir, name), 'utf8');
  for (const m of content.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"](\.\/[^'"]+)['"]/g)) {
    const target = m[2].replace('./', '');
    const targetExports = exportsMap.get(target);
    if (!targetExports) continue;
    for (const part of m[1].split(',')) {
      const raw = part.trim();
      if (!raw) continue;
      const imported = raw.split(/\s+as\s+/)[0].trim();
      if (!targetExports.has(imported)) {
        console.error(`[check] MISSING EXPORT: js/${name} imports "${imported}" from ./${target}`);
        failed = true;
      }
    }
  }
}

// 3. Detect circular imports inside js/
const visited = new Set();
const stack = new Set();
function checkCycle(node, trail) {
  visited.add(node);
  stack.add(node);
  for (const next of depsMap.get(node) || []) {
    if (!exportsMap.has(next)) continue;
    if (!visited.has(next)) {
      checkCycle(next, [...trail, next]);
    } else if (stack.has(next)) {
      console.error(`[check] CIRCULAR IMPORT: ${[...trail, next].join(' -> ')}`);
      failed = true;
    }
  }
  stack.delete(node);
}
for (const name of jsFiles) {
  if (!visited.has(name)) checkCycle(name, [name]);
}

if (failed) {
  process.exit(1);
}

console.log(`[check] OK: ${filesToCheck.length} archivos validados (sintaxis ESM, imports/exports y sin ciclos).`);
