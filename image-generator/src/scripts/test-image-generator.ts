import { ImageGeneratorFactory } from '../core/ImageGeneratorFactory';
import type { ImageProviderType } from '../types/image';

async function main() {
  const args = process.argv.slice(2);
  if (!args[0]) {
    console.error('Usage: npm run test:cli -- <provider>');
    process.exit(1);
  }
  const provider = args[0] as ImageProviderType;

  console.log(`Testing Image Generator with provider: ${provider}`);

  const sampleQueries = ['car air filter', 'cat'];

  try {
    const generator = ImageGeneratorFactory.getGenerator(provider);
    const results = await generator.generate(sampleQueries, { perQuery: 3 });
    console.log('Results:');
    console.log(JSON.stringify(results, null, 2));
    process.exit(0);
  } catch (error) {
    console.error('Error during generation:', error);
    process.exit(1);
  }
}

main();
