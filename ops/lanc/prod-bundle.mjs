// Bundles scripts/futoszalag.mts for a read-only run on the prod box through stdin, BEFORE the
// measuring code is deployed: only src/pipeline/* (new, not yet on the box) is inlined; every
// other import stays external and resolves against the box's own tree (../src/x → ./src/x).
// Bundling the whole src graph deadlocks on its top-level awaits (measured 2026-12-05: exit 13).
// Usage: node ops/lanc/prod-bundle.mjs | ssh citoprod 'cd /opt/citoviso/app && sudo -u citoviso node --import tsx --input-type=module -'
import { build } from "esbuild";

const keepPipeline = {
  name: "only-pipeline",
  setup(b) {
    b.onResolve({ filter: /.*/ }, (a) => {
      if (a.kind === "entry-point") return undefined;
      if (/(^|\/)pipeline\/[a-z]+\.js$/.test(a.path) || (a.importer.includes("/src/pipeline/") && a.path.startsWith("./"))) return undefined;
      if (a.path.startsWith("../src/")) return { path: a.path.replace(/^\.\.\/src\//, "./src/"), external: true };
      return { path: a.path, external: true };
    });
  },
};
const r = await build({
  entryPoints: ["scripts/futoszalag.mts"], bundle: true, platform: "node", format: "esm", write: false,
  logLevel: "warning", plugins: [keepPipeline], resolveExtensions: [".ts", ".js", ".mts"],
});
process.stdout.write(r.outputFiles[0].text);
