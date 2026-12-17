// Copia o worker do MapLibre para /public (o bundler não resolve o caminho
// dinâmico que o maplibre-gl v6 usa para achar o worker). Roda no postinstall.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
let origem;
try {
  origem = join(dirname(require.resolve("maplibre-gl/package.json")), "dist", "maplibre-gl-worker.mjs");
} catch {
  console.log("[mapa] maplibre-gl não instalado; worker não copiado.");
  process.exit(0);
}
if (!existsSync(origem)) {
  console.warn(`[mapa] worker não encontrado em ${origem}`);
  process.exit(0);
}
const destino = join(process.cwd(), "public", "maplibre");
mkdirSync(destino, { recursive: true });
copyFileSync(origem, join(destino, "maplibre-gl-worker.mjs"));
console.log("[mapa] worker do MapLibre copiado para public/maplibre/");
