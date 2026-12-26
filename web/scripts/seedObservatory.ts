import "dotenv/config";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { CLOUD_CATALOG } from "../server/cloudCatalog.js";
import { getMediaStorage } from "../server/services/storage.js";

const REPO_ROOT = path.resolve(process.cwd(), "..");
const CCSN_ROOT = path.join(REPO_ROOT, "data", "raw", "CCSN", "CCSN_v2");
const GOLDEN_ROOT = path.join(REPO_ROOT, "data", "raw", "golden");
const MANIFEST_PATH = path.resolve(process.cwd(), "server", "data", "observatoryDeck.ts");
const CARDS_PER_CLASS = 16;
const CONCURRENCY = 6;
const IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;

export interface DeckCard {
  id: string;
  cloudId: number;
  code: string;
  key: string;
}

async function collectFilenamesRecursive(dir: string, out = new Set<string>()): Promise<Set<string>> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectFilenamesRecursive(full, out);
    } else if (IMAGE_EXT_RE.test(entry.name)) {
      out.add(entry.name.toLowerCase());
    }
  }
  return out;
}

function pickEvenlySpaced<T>(items: T[], count: number): T[] {
  if (items.length <= count) return items;
  const result: T[] = [];
  const step = items.length / count;
  for (let i = 0; i < count; i++) {
    result.push(items[Math.floor(i * step)]);
  }
  return result;
}

async function main() {
  const storage = getMediaStorage();
  console.log(`Seeding Observatory CCSN deck into storage mode: ${storage.mode}`);

  const goldenNames = await collectFilenamesRecursive(GOLDEN_ROOT);
  console.log(`Loaded ${goldenNames.size} golden filenames to exclude strictly.`);

  const tasks: { card: DeckCard; srcPath: string }[] = [];

  for (const cloud of CLOUD_CATALOG) {
    const classDir = path.join(CCSN_ROOT, cloud.code);
    const allFiles = (await readdir(classDir))
      .filter((name) => IMAGE_EXT_RE.test(name))
      .filter((name) => !goldenNames.has(name.toLowerCase()))
      .sort((a, b) => a.localeCompare(b));

    if (allFiles.length < CARDS_PER_CLASS) {
      throw new Error(`Class ${cloud.code} has only ${allFiles.length} clean non-golden images (need ${CARDS_PER_CLASS}).`);
    }

    const picked = pickEvenlySpaced(allFiles, CARDS_PER_CLASS);
    const lowerCode = cloud.code.toLowerCase();

    picked.forEach((filename, idx) => {
      const num = String(idx + 1).padStart(2, "0");
      const id = `${lowerCode}-${num}`;
      tasks.push({
        card: {
          id,
          cloudId: cloud.id,
          code: cloud.code,
          key: `observatory/cards/${lowerCode}/${id}.jpg`,
        },
        srcPath: path.join(classDir, filename),
      });
    });
  }

  console.log(`Prepared ${tasks.length} cards (${CARDS_PER_CLASS} per class × ${CLOUD_CATALOG.length} classes). Uploading…`);

  let uploaded = 0;
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= tasks.length) return;
      const { card, srcPath } = tasks[idx];
      const raw = await readFile(srcPath);
      const resized = await sharp(raw)
        .rotate()
        .resize({ width: 900, height: 900, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 84, mozjpeg: true })
        .toBuffer();

      await storage.putObject(card.key, resized, "image/jpeg");
      uploaded++;
      if (uploaded % 24 === 0 || uploaded === tasks.length) {
        console.log(`  uploaded ${uploaded}/${tasks.length}`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  const manifest: DeckCard[] = tasks.map((t) => t.card);
  await mkdir(path.dirname(MANIFEST_PATH), { recursive: true });
  const tsSource = `export interface ObservatoryDeckCard {\n  id: string;\n  cloudId: number;\n  code: string;\n  key: string;\n}\n\nexport const OBSERVATORY_DECK: ObservatoryDeckCard[] = ${JSON.stringify(manifest, null, 2)};\n`;
  await writeFile(MANIFEST_PATH, tsSource, "utf8");
  console.log(`Wrote manifest to ${MANIFEST_PATH} (${manifest.length} cards).`);
}

main().catch((err) => {
  console.error("SEED_ERROR:", err);
  process.exit(1);
});
