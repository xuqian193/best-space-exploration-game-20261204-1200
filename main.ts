// Farlight entrypoint: copies game/ and screenshots/ into /output and writes
// /output/dossier.json with buildDossier from vendor/makefun-game.ts.
// Node 22+, standard library only. Runs twice with byte-identical output:
// it copies files as-is and the dossier is a pure function of their bytes.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, chmodSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const REPO_ROOT = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Gate limits from the competition's RULES.txt.
const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 48 * 1024 * 1024,
  game_path_max_bytes: 1000,
};

// Clear only the *contents* of the output directory: never delete or chmod
// the directory itself (the grader may mount it read-only for the entry).
function clearOutputContents(dir: string): void {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
    return;
  }
  for (const name of readdirSync(dir)) {
    const target = join(dir, name);
    try {
      chmodSync(target, 0o755);
    } catch {
      // Best effort: the entry may not own the path.
    }
    rmSync(target, { recursive: true, force: true });
  }
}

function main(): void {
  clearOutputContents(OUT_DIR);
  const gameSrc = join(REPO_ROOT, 'game');
  const shotsSrc = join(REPO_ROOT, 'screenshots');
  cpSync(gameSrc, join(OUT_DIR, 'game'), { recursive: true });
  cpSync(shotsSrc, join(OUT_DIR, 'screenshots'), { recursive: true });
  const dossier = buildDossier(OUT_DIR, CAPS);
  writeFileSync(join(OUT_DIR, 'dossier.json'), dossier);
  const gameFiles = readdirSync(join(OUT_DIR, 'game')).length;
  const shotFiles = readdirSync(join(OUT_DIR, 'screenshots')).length;
  console.log(`farlight: wrote ${OUT_DIR} (game entries: ${gameFiles}, screenshots: ${shotFiles}, dossier: ${dossier.length} bytes)`);
}

main();
