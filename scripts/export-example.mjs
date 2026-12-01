import { readFile, writeFile } from 'node:fs/promises';
import { DataFactory, Parser, Store } from 'n3';
import { convertBuildingPlanToBot } from 'form0-exporter-bot';

const source = new URL('../examples/building-plan-compact.json', import.meta.url);
const output = process.argv[2] ?? new URL('../examples/building-plan.ttl', import.meta.url);
const plan = JSON.parse(await readFile(source, 'utf8'));
const { conforms, diagnostics, turtle } = await convertBuildingPlanToBot(plan, {
  scopeIri: 'https://example.invalid/surveys/staggered-rooms/plan',
});
if (!conforms) {
  console.error(JSON.stringify(diagnostics, null, 2));
  process.exitCode = 1;
} else {
  try {
    await writeFile(output, turtle, { flag: 'wx' });
    showSharedWall(turtle);
    console.log('Turtle: ' + (typeof output === 'string' ? output : 'examples/building-plan.ttl'));
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    console.error('Output already exists. Supply a new path: npm run example -- another-plan.ttl');
    process.exitCode = 1;
  }
}

function showSharedWall(turtle) {
  const { namedNode, literal } = DataFactory;
  const graph = new Store(new Parser({ format: 'Turtle' }).parse(turtle));
  const label = namedNode('http://www.w3.org/2000/01/rdf-schema#label');
  const interfaceOf = namedNode('https://w3id.org/bot#interfaceOf');
  const hasSubElement = namedNode('https://w3id.org/bot#hasSubElement');
  const [wall] = graph.getSubjects(label, literal('W3'));
  const contacts = graph.getSubjects(interfaceOf, wall);
  const openings = graph.getObjects(wall, hasSubElement, null);

  console.log('SHACL: conformant');
  console.log('W3 — one physical wall');
  for (const contact of contacts) {
    const room = graph.getObjects(contact, interfaceOf, null).find((node) => !node.equals(wall));
    const [name] = graph.getObjects(room, label, null);
    console.log(
      '  faces ' + name.value + ' (' + room.value.split('/').at(-1) + ') via a separate interface'
    );
  }
  for (const opening of openings) {
    const [name] = graph.getObjects(opening, label, null);
    console.log('  hosts ' + name.value);
  }
}
