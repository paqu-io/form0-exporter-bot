import { readFileSync } from 'node:fs';
import { DataFactory, Parser, Store } from 'n3';
import SHACLValidator from 'rdf-validate-shacl';

const shapeFile = new URL('./building-plan-bot.shacl.ttl', import.meta.url);
const shapes = new Store(new Parser({ format: 'Turtle' }).parse(readFileSync(shapeFile, 'utf8')));
const inversePath = DataFactory.namedNode('http://www.w3.org/ns/shacl#inversePath');

export function validateBuildingPlanGraph(dataset) {
  return new SHACLValidator(shapes).validate(dataset);
}

export function toDiagnostics(report) {
  return report.results.map((result) => {
    const path = result.path;
    const [inverse] = path ? shapes.getObjects(path, inversePath, null) : [];
    return {
      focusNode: result.focusNode.value,
      path: inverse ? '^' + inverse.value : (path?.value ?? null),
      shape: result.sourceShape.value,
      rule: result.sourceConstraintComponent.value,
      messages: result.message.map((message) => message.value),
    };
  });
}
