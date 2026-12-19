import 'dotenv/config';
import type { Prisma } from '@prisma/client';
import { redisClient } from '../core/cache';
import { invalidatePresetsCache } from '../features/preset/preset.service';
import { WordDefinitionPresetBodySchema } from '../features/preset/preset.type';
import { findPresetImages, presetImagesLlm } from '../features/preset/preset_images.service';
import { prisma } from '../prisma';

function printUsage() {
  console.log(`
Finds pictures for the definitions of existing presets that have none searched yet (no "images"
in the body), the way preset:create does for new presets, and saves their ids in the presets.
Definitions already searched (an "images" list, even an empty one) are left alone.

Usage:
  npm run preset:images -- --preset-ids <id,id,...> [options]
  npm run preset:images -- --all [options]

Options:
  --preset-ids <ids>   Presets to fill in (comma-separated or repeated)
  --all                Every preset
  --batch              Ask the LLM through provider batch jobs (half price, each may take up to ~24 h)
  --no-flex            Ask Gemini at the standard tier (by default Flex: half price, slower). Mistral
                       has no Flex and always runs at the standard tier
  --help, -h           Show this help message
`);
}

function parseArgs(): { presetIds: number[] | 'all'; batch: boolean; flex: boolean } {
  const args = process.argv.slice(2);
  const ids: number[] = [];
  let all = false;
  let batch = false;
  let flex = true;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    } else if (arg === '--preset-ids' || arg === '--preset-id') {
      for (const raw of (args[++i] ?? '').split(',')) {
        const id = Number(raw.trim());
        if (!Number.isInteger(id) || id < 1) {
          console.error(`Invalid preset id "${raw}"`);
          process.exit(1);
        }
        ids.push(id);
      }
    } else if (arg === '--all') {
      all = true;
    } else if (arg === '--batch') {
      batch = true;
    } else if (arg === '--no-flex') {
      flex = false;
    } else {
      console.error(`Unknown option "${arg}"`);
      printUsage();
      process.exit(1);
    }
  }
  if (all === (ids.length > 0)) {
    console.error('Give either --preset-ids or --all.');
    printUsage();
    process.exit(1);
  }
  return { presetIds: all ? 'all' : ids, batch, flex: flex && !batch };
}

async function main() {
  const { presetIds, batch, flex } = parseArgs();
  const presets = await prisma.preset.findMany({
    where: presetIds === 'all' ? undefined : { id: { in: presetIds } },
    orderBy: { id: 'asc' },
  });
  if (presetIds !== 'all') {
    const missing = presetIds.filter((id) => !presets.some((p) => p.id === id));
    if (missing.length > 0) throw new Error(`Preset(s) not found: ${missing.join(', ')}`);
  }

  const llm = presetImagesLlm({ batch, flex });
  for (const preset of presets) {
    const parsed = WordDefinitionPresetBodySchema.safeParse(preset.body);
    if (!parsed.success) {
      console.error(`Preset #${preset.id} has an invalid body, skipped: ${parsed.error.message}`);
      continue;
    }
    console.log(`\nPreset #${preset.id} "${preset.title}" (${preset.forLanguage}, ${parsed.data.length} words)`);
    const result = await findPresetImages({
      items: parsed.data,
      language: preset.forLanguage,
      llm,
      log: (message) => console.log(`  ${message}`),
    });
    if (result.searched === 0) {
      console.log('  Every definition was already searched; nothing to do.');
      continue;
    }
    await prisma.preset.update({ where: { id: preset.id }, data: { body: parsed.data as unknown as Prisma.InputJsonValue } });
    console.log(`  Saved preset #${preset.id}.`);
  }
  await invalidatePresetsCache();
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await redisClient.quit();
    // The image service's queues keep Redis connections open
    process.exit();
  });
