import { DataFactory, Parser, Store } from 'n3';
import { prefixes } from '../src/building-plan-bot.js';

const term = (prefix, name) => DataFactory.namedNode(prefixes[prefix] + name);
const byName = new Intl.Collator('en', { numeric: true });

export function readTopology(turtle) {
  const graph = new Store(new Parser({ format: 'Turtle' }).parse(turtle));
  const links = (subject, prefix, name) =>
    graph
      .getObjects(subject, term(prefix, name), null)
      .filter((node) => node.termType === 'NamedNode');
  const value = (subject, prefix, name) =>
    graph.getObjects(subject, term(prefix, name), null).find((node) => node.termType === 'Literal')
      ?.value;
  const source = (subject, name) => value(subject, 'bp', name);
  const describe = (node) => {
    const id = source(node, 'sourceId');
    return { iri: node.value, id, name: value(node, 'rdfs', 'label') ?? id ?? node.value };
  };
  const sorted = (entries) =>
    entries.sort((a, b) => byName.compare(a.name, b.name) || byName.compare(a.iri, b.iri));

  const buildings = graph.getSubjects(term('rdf', 'type'), term('bot', 'Building'), null);
  if (buildings.length !== 1) {
    throw new TypeError('Expected one building from a full form0 BuildingPlan Turtle export.');
  }
  const [building] = buildings;

  const storeys = links(building, 'bot', 'hasStorey').map((storey) => {
    const rooms = sorted(links(storey, 'bot', 'hasSpace').map(describe));
    const roomsByIri = new Map(rooms.map((room) => [room.iri, room]));
    const walls = links(storey, 'bp', 'surveysWall').map((wall) => {
      const contacts = [];
      for (const contact of graph.getSubjects(term('bot', 'interfaceOf'), wall, null)) {
        const room = links(contact, 'bot', 'interfaceOf')
          .map(({ value: iri }) => roomsByIri.get(iri))
          .find(Boolean);
        if (!room) continue;
        const spans = links(contact, 'bp', 'hasSpan').map((span) => ({
          axisId: source(span, 'sourceSegmentId'),
          edgeIndex: source(span, 'edgeIndex'),
          wallInterval: [source(span, 'wallStartM'), source(span, 'wallEndM')],
          edgeInterval: [source(span, 'edgeStartM'), source(span, 'edgeEndM')],
          direction: source(span, 'direction'),
        }));
        contacts.push({
          ...describe(contact),
          room,
          sideId: source(contact, 'sourceSideId'),
          edgeReference: source(contact, 'edgeReference'),
          spans,
        });
      }
      const openings = links(wall, 'bot', 'hasSubElement').map((opening) => ({
        ...describe(opening),
        kind: source(opening, 'openingKind'),
      }));
      return { ...describe(wall), openings: sorted(openings), contacts: sorted(contacts) };
    });
    return { ...describe(storey), rooms, walls: sorted(walls) };
  });

  const planSha256 = source(building, 'sourcePlanSha256');
  const recordRevision = source(building, 'sourceRecordRevision');
  // Before the snapshot digest was added, the preview's revision field held only the supplied version.
  return {
    recordId: source(building, 'sourceRecordId'),
    recordVersion:
      source(building, 'sourceRecordVersion') ?? (planSha256 ? undefined : recordRevision),
    revision: planSha256 ? recordRevision : undefined,
    planSha256,
    sourcePlanIri: links(building, 'bp', 'sourceCompactPlan')[0]?.value,
    storeys: sorted(storeys),
  };
}
