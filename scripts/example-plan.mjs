import { readFile } from 'node:fs/promises';
import { convertBuildingPlanToBot } from 'form0-exporter-bot';

export async function exportExamplePlan() {
  const source = new URL('../examples/building-plan-compact.json', import.meta.url);
  const plan = JSON.parse(await readFile(source, 'utf8'));
  return convertBuildingPlanToBot(plan, {
    scopeIri: 'https://example.invalid/surveys/staggered-rooms/plan',
  });
}
