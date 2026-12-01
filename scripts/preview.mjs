import { readFile, writeFile } from 'node:fs/promises';
import { exportExamplePlan } from './example-plan.mjs';
import { readTopology } from './preview-topology.mjs';

const [input, output = 'examples/building-plan-preview.html', ...extra] = process.argv.slice(2);
const templatePath = new URL('./topology-preview.html', import.meta.url);

async function exampleTurtle() {
  const { turtle, diagnostics } = await exportExamplePlan();
  if (!turtle) throw new Error('Example failed SHACL validation: ' + JSON.stringify(diagnostics));
  return turtle;
}

try {
  if (extra.length) throw new Error('Usage: npm run preview -- [building-plan.ttl] [preview.html]');
  const turtle = input ? await readFile(input, 'utf8') : await exampleTurtle();
  const topology = readTopology(turtle);
  const template = await readFile(templatePath, 'utf8');
  // Keep the JSON inert even when an RDF label contains a closing script tag.
  const data = JSON.stringify(topology).replaceAll('<', '\\u003c');
  const html = template.replace('"TOPOLOGY_DATA"', () => data);
  await writeFile(output, html, { flag: 'wx' });
  console.log('Open ' + output + ' in your browser.');
} catch (error) {
  if (error.code === 'EEXIST') {
    console.error('Preview not written: ' + output + ' already exists. Choose a new output path.');
  } else {
    console.error('Could not generate the topology preview: ' + error.message);
  }
  process.exitCode = 1;
}
