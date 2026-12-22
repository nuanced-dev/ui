import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { build } from "esbuild";

const json = async path => JSON.parse(await readFile(path, "utf8"));

export async function externalConsumer(t) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ui-consumer-")));
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert(!dir.startsWith(process.cwd() + sep), "Use a temp directory outside the package");
  const { name, version, peerDependencies, dependencies, devDependencies } = await json("package.json");
  const [pack] = JSON.parse(execFileSync("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", dir]));
  assert.equal(pack.name, name);
  assert.equal(pack.version, version);
  for (const { path } of pack.files) {
    assert.match(path, /^(?:README\.md|LICENSE|THIRD_PARTY_NOTICES\.md|package\.json|dist\/(?:[\w./-]+\.d\.ts|index\.js|(?:style|thread|dimensions)\.css|assets\/(?:favicon-48\.png|mark-gradient-flat\.svg)|licenses\.json|THIRD_PARTY_NOTICES\.txt))$/);
  }
  const resolved = `file:${pack.filename}`;
  const consumer = {
    name: "external-ui-consumer", version: "1.0.0", type: "module", private: true,
    dependencies: { [name]: resolved, ...Object.fromEntries(["react", "react-dom", "@types/react", "@types/react-dom"]
      .map(key => [key, devDependencies[key]])) },
  };
  // Use the locked production closure only. No workspaces, source links or build tools.
  const { packages } = await json("package-lock.json");
  const locked = Object.fromEntries(Object.entries(packages).filter(([path, pkg]) => path && !pkg.dev));
  const lock = {
    ...consumer, lockfileVersion: 3, requires: true,
    packages: {
      "": consumer, ...locked,
      [`node_modules/${name}`]: { version, resolved, integrity: pack.integrity, dependencies, peerDependencies },
    },
  };
  await cp("test/consumer", dir, { recursive: true });
  await writeFile(join(dir, "package.json"), JSON.stringify(consumer));
  await writeFile(join(dir, "package-lock.json"), JSON.stringify(lock));
  execFileSync("npm", ["ci", "--offline", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: dir, stdio: "inherit" });
  const installed = join(dir, "node_modules", name);
  const consumerRequire = createRequire(join(dir, "package.json"));
  assert.equal(consumerRequire.resolve(name + "/package.json"), join(installed, "package.json"));
  for (const path of ["style.css", "thread.css", "dimensions.css", "assets/favicon-48.png", "assets/mark-gradient-flat.svg"]) {
    assert.equal(consumerRequire.resolve(name + "/" + path), join(installed, "dist", path));
  }
  execFileSync(process.execPath, [resolve("node_modules/typescript/bin/tsc"), "-p", "tsconfig.json"], { cwd: dir, stdio: "inherit" });
  const { metafile } = await build({
    absWorkingDir: dir, entryPoints: ["index.tsx"], outdir: "web", bundle: true, platform: "browser",
    target: "es2022", format: "esm", splitting: true, legalComments: "eof", metafile: true,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const inputs = Object.keys(metafile.inputs);
  const packagesUsed = new Set();
  for (const file of inputs) {
    assert((await realpath(resolve(dir, file))).startsWith(dir + sep), `Outside consumer: ${file}`);
    assert.match(file, /^(?:(?:index\.tsx|review\.tsx|consumer\.css)$|node_modules\/)/);
    const pkg = file.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//);
    if (pkg) packagesUsed.add(pkg[1]);
  }
  const inventory = await json(join(installed, "dist/licenses.json"));
  const licensed = new Set(inventory.map(record => record.name + "@" + record.version));
  for (const path of packagesUsed) {
    if (path === "node_modules/" + name) continue;
    const pkg = await json(join(dir, path, "package.json"));
    assert(licensed.has(pkg.name + "@" + pkg.version), `Missing notice for ${path}`);
  }
  for (const pkg of ["react", "react-dom", "@codemirror/state", "@codemirror/view", name]) {
    const copies = [...packagesUsed].filter(path => path.endsWith("node_modules/" + pkg));
    assert.deepEqual(copies, ["node_modules/" + pkg], `Check runtime identity for ${pkg}`);
  }
  assert(inputs.includes(`node_modules/${name}/dist/index.js`));
  assert(inputs.includes(`node_modules/${name}/dist/style.css`));
  assert(inputs.includes("node_modules/mermaid/dist/mermaid.core.mjs"));
  for (const output of Object.values(metafile.outputs)) {
    assert(!output.imports.some(item => item.external && !item.path.startsWith("data:")), "Unexpected external request");
  }
  console.log(`Packed ${pack.files.length} files. Verified ${inputs.length} inputs in the isolated consumer.`);
  return join(dir, "web");
}
