import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { DataFactory, Parser, Store } from 'n3';
import { convertBuildingPlanToBot } from '../src/index.js';
import { prefixes } from '../src/building-plan-bot.js';
import { toDiagnostics, validateBuildingPlanGraph } from '../src/profile.js';

const fixture = JSON.parse(
  readFileSync(new URL('../examples/building-plan-compact.json', import.meta.url), 'utf8')
);
const scopeIri = 'https://survey.example.org/plans/staggered-rooms/plan';
const { namedNode, literal } = DataFactory;
const term = (prefix, name) => namedNode(prefixes[prefix] + name);
const type = term('rdf', 'type');
const interfaceOf = term('bot', 'interfaceOf');
const hasSubElement = term('bot', 'hasSubElement');
const kind = (graph, prefix, name) => graph.getSubjects(type, term(prefix, name));
const byLabel = (graph, name) => graph.getSubjects(term('rdfs', 'label'), literal(name));
const bySourceId = (graph, id) => graph.getSubjects(term('bp', 'sourceId'), literal(id));
const parse = (turtle) => new Store(new Parser({ format: 'Turtle' }).parse(turtle));

async function exportGraph(plan, options = {}) {
  const { conforms, diagnostics, turtle } = await convertBuildingPlanToBot(plan, {
    scopeIri,
    ...options,
  });
  assert.equal(conforms, true, JSON.stringify(diagnostics));
  assert.deepEqual(diagnostics, []);
  return parse(turtle);
}

test('round-trips the saved staggered plan: two interfaces to W3 with one door hosted by W3', async () => {
  const plan = structuredClone(fixture);
  const graph = await exportGraph(plan);
  assert.deepEqual(plan, fixture);
  assert.equal((await validateBuildingPlanGraph(graph)).conforms, true);
  assert.equal(kind(graph, 'bot', 'Building').length, 1);
  assert.equal(kind(graph, 'bot', 'Storey').length, 1);
  assert.equal(kind(graph, 'bp', 'SurveyWall').length, 9);
  assert.equal(kind(graph, 'bp', 'HostedOpening').length, 1);
  assert.equal(kind(graph, 'bot', 'Element').length, 10);
  const [wall] = byLabel(graph, 'W3');
  const contacts = graph.getSubjects(interfaceOf, wall);
  assert.equal(contacts.length, 2);

  const rooms = byLabel(graph, 'Bedroom');
  const sharedWall = fixture.floors[0].walls.find(({ name }) => name === 'W3');
  assert.equal(rooms.length, 2);
  assert.deepEqual(
    new Set(
      contacts.flatMap((contact) =>
        graph.getObjects(contact, interfaceOf, null).map((node) => node.value)
      )
    ),
    new Set([...rooms, wall].map((node) => node.value))
  );
  for (const contact of contacts) {
    const [faceId] = graph.getObjects(contact, term('bp', 'sourceId'), null);
    const room = fixture.floors[0].rooms.find((candidate) =>
      candidate.faces.some(({ id }) => id === faceId.value)
    );
    const face = room.faces.find(({ id }) => id === faceId.value);
    const [space] = bySourceId(graph, room.id);
    assert.deepEqual(
      new Set(graph.getObjects(contact, interfaceOf, null).map(({ value }) => value)),
      new Set([space.value, wall.value])
    );
    assert.equal(graph.countQuads(space, term('bot', 'adjacentElement'), wall), 1);
    assert.equal(graph.countQuads(contact, term('bp', 'sourceSideId'), literal(face.sideId)), 1);

    const spans = graph.getObjects(contact, term('bp', 'hasSpan'), null);
    assert.equal(spans.length, face.spans.length);
    for (const [index, span] of spans.entries()) {
      const expected = face.spans[index];
      const firstValue = (property) => graph.getObjects(span, term('bp', property), null)[0].value;
      assert.equal(firstValue('sourceSegmentId'), sharedWall.axis.id);
      assert.equal(Number(firstValue('wallStartM')), expected.wallInterval[0]);
      assert.equal(Number(firstValue('wallEndM')), expected.wallInterval[1]);
      assert.equal(Number(firstValue('edgeIndex')), expected.edgeIndex);
      assert.equal(Number(firstValue('edgeStartM')), expected.edgeInterval[0]);
      assert.equal(Number(firstValue('edgeEndM')), expected.edgeInterval[1]);
      assert.equal(Number(firstValue('direction')), expected.direction);
    }
  }

  const [door] = byLabel(graph, 'Shared door');
  assert.deepEqual(graph.getSubjects(hasSubElement, door), [wall]);
  assert.equal(graph.countQuads(door, term('bp', 'openingKind'), literal('door')), 1);
  assert.equal(graph.countQuads(null, term('bot', 'adjacentZone'), null), 0);
  assert.equal(graph.countQuads(null, term('bot', 'containsElement'), null), 0);
});

test('rejects unsupported input formats and unsuitable identity options', async () => {
  for (const plan of [null, { version: 2 }, { form_values: {} }, { ...fixture, unit: 'mm' }]) {
    await assert.rejects(convertBuildingPlanToBot(plan, { scopeIri }), {
      code: 'invalid_building_plan',
      path: [],
    });
  }
  for (const scope of [undefined, '/example', 'file:///tmp/plan', scopeIri + '#', scopeIri + '?']) {
    await assert.rejects(convertBuildingPlanToBot(fixture, { scopeIri: scope }), {
      code: 'invalid_building_plan',
      path: ['scopeIri'],
    });
  }
  for (const options of [{ sourceRevision: '' }, { sourcePlanIri: '/relative/plan.json' }]) {
    await assert.rejects(convertBuildingPlanToBot(fixture, { scopeIri, ...options }), {
      code: 'invalid_building_plan',
      path: Object.keys(options),
    });
  }
});

test('reports broken wall, side, axis, and edge references with source paths', async () => {
  const { id: floorId, rooms } = fixture.floors[0];
  const { id: roomId, faces } = rooms[0];
  const facePath = ['floors', floorId, 'rooms', roomId, 'faces', faces[0].id];
  for (const [tail, change] of [
    [['wallId'], (face) => (face.wallId = 'absent')],
    [['sideId'], (face) => (face.sideId = 'absent')],
    [['spans', 0, 'segmentId'], (face) => (face.spans[0].segmentId = 'absent')],
    [['spans', 0, 'edgeIndex'], (face) => (face.spans[0].edgeIndex = 100)],
  ]) {
    const plan = structuredClone(fixture);
    change(plan.floors[0].rooms[0].faces[0]);
    await assert.rejects(convertBuildingPlanToBot(plan, { scopeIri }), {
      code: 'invalid_building_plan',
      path: [...facePath, ...tail],
    });
  }
});

test('rejects reusing a hosted door on another wall of the same storey', async () => {
  const plan = structuredClone(fixture);
  const { id: floorId, walls } = plan.floors[0];
  const host = walls.find(({ name }) => name === 'W3');
  const wall = walls.find(({ id }) => id !== host.id);
  wall.openings.push({ ...host.openings[0], segmentId: wall.axis.id });
  await assert.rejects(convertBuildingPlanToBot(plan, { scopeIri }), {
    code: 'invalid_building_plan',
    path: ['floors', floorId, 'walls', host.id, 'openings', host.openings[0].id],
    message: /more than one host/,
  });
});

test('the SHACL profile rejects missing or multiple hosts and wrong interface endpoints', async () => {
  const graph = await exportGraph(fixture);
  const [wall] = byLabel(graph, 'W3');
  const [otherWall] = byLabel(graph, 'W1');
  const [door] = byLabel(graph, 'Shared door');
  const [contact] = graph.getSubjects(interfaceOf, wall);
  const space = graph.getObjects(contact, interfaceOf, null).find((node) => !node.equals(wall));
  for (const [mutate, focusNode, path, rule] of [
    [
      (data) => data.removeQuad(wall, hasSubElement, door),
      door,
      '^' + hasSubElement.value,
      'MinCount',
    ],
    [
      (data) => data.addQuad(otherWall, hasSubElement, door),
      door,
      '^' + hasSubElement.value,
      'MaxCount',
    ],
    [
      (data) => {
        data.removeQuad(contact, interfaceOf, space);
        data.addQuad(contact, interfaceOf, otherWall);
      },
      contact,
      interfaceOf.value,
      'QualifiedMinCount',
    ],
  ]) {
    const changed = new Store([...graph]);
    mutate(changed);
    const report = await validateBuildingPlanGraph(changed);
    assert.equal(report.conforms, false);
    assert.ok(
      toDiagnostics(report).some(
        (item) =>
          item.focusNode === focusNode.value &&
          item.path === path &&
          item.rule.endsWith(rule + 'ConstraintComponent') &&
          item.messages.length
      )
    );
  }
});

test('partial plans keep an unbound wall and a hosted window without inventing site or rooms', async () => {
  const plan = structuredClone(fixture);
  const storey = plan.floors[0];
  const wall = storey.walls.find(({ name }) => name === 'W3');
  storey.rooms = [];
  storey.walls = [wall];
  plan.source = undefined;
  wall.height = null;
  wall.thickness = null;
  wall.openings[0] = { ...wall.openings[0], type: 'window', name: 'Window' };

  const graph = await exportGraph(plan);
  const [element] = byLabel(graph, 'W3');
  const [window] = byLabel(graph, 'Window');
  assert.equal(graph.countQuads(element, hasSubElement, window), 1);
  assert.equal(graph.countQuads(window, term('bp', 'openingKind'), literal('window')), 1);
  assert.equal(graph.countQuads(null, term('bp', 'surveysWall'), element), 1);
  assert.equal(graph.countQuads(null, term('bp', 'sourceRecordId'), null), 0);
  for (const typeName of ['Site', 'Space', 'Interface']) {
    assert.equal(kind(graph, 'bot', typeName).length, 0);
  }
});

test('a contact on an open free-wall path does not assert room boundary adjacency', async () => {
  const plan = structuredClone(fixture);
  const room = plan.floors[0].rooms[0];
  const face = room.faces[0];
  const span = face.spans[0];
  face.path = [
    room.outline[span.edgeIndex],
    room.outline[(span.edgeIndex + 1) % room.outline.length],
  ];
  span.edgeIndex = 0;
  const graph = await exportGraph(plan);
  const [contact] = bySourceId(graph, face.id);
  const [wall] = bySourceId(graph, face.wallId);
  const [space] = bySourceId(graph, room.id);
  assert.equal(graph.countQuads(contact, term('bp', 'edgeReference'), literal('freeWallPath')), 1);
  assert.equal(graph.countQuads(contact, interfaceOf, wall), 1);
  assert.equal(graph.countQuads(contact, interfaceOf, space), 1);
  assert.equal(graph.countQuads(space, term('bot', 'adjacentElement'), wall), 0);
});

test('IDs are scoped by plan and storey, not by revision, labels, or coincident local IDs', async () => {
  const original = await exportGraph(fixture);
  const [wall] = byLabel(original, 'W3');
  const elsewhere = await exportGraph(fixture, { scopeIri: scopeIri + '-elsewhere' });
  assert.equal(elsewhere.countQuads(wall, type, null), 0);

  const laterPlan = structuredClone(fixture);
  laterPlan.source.recordVersion += 1;
  laterPlan.floors.push({ ...laterPlan.floors[0], id: 'upper/with space 😀' });
  const later = await exportGraph(laterPlan);
  assert.equal(later.countQuads(wall, type, term('bp', 'SurveyWall')), 1);
  assert.equal(byLabel(later, 'W3').length, 2);
  assert.equal(kind(later, 'bot', 'Storey').length, 2);
  assert.ok(byLabel(later, 'W3').some(({ value }) => value.includes('id-upper%2Fwith%20space')));
  assert.equal(
    later.countQuads(
      null,
      term('bp', 'sourceRecordVersion'),
      literal(laterPlan.source.recordVersion)
    ),
    1
  );
});

test('fingerprints the compact snapshot without promoting a supplied record version to a revision', async () => {
  const original = await exportGraph(fixture);
  const [building] = kind(original, 'bot', 'Building');
  const [wall] = byLabel(original, 'W3');
  const digest = term('bp', 'sourcePlanSha256');
  const [originalHash] = original.getObjects(building, digest, null);
  assert.match(originalHash.value, /^[a-f0-9]{64}$/);

  const reordered = JSON.parse(
    JSON.stringify(fixture, (_, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).reverse())
        : value
    )
  );
  const identical = await exportGraph(reordered);
  assert.deepEqual(identical.getObjects(building, digest, null), [originalHash]);

  const changed = structuredClone(fixture);
  changed.floors[0].walls.find(({ name }) => name === 'W3').openings[0].name = 'Renamed door';
  const after = await exportGraph(changed);
  assert.equal(after.countQuads(wall, type, term('bp', 'SurveyWall')), 1);
  assert.notDeepEqual(after.getObjects(building, digest, null), [originalHash]);
  const revision = term('bp', 'sourceRecordRevision');
  const version = term('bp', 'sourceRecordVersion');
  for (const graph of [original, after]) {
    assert.deepEqual(graph.getObjects(building, revision, null), []);
    assert.deepEqual(graph.getObjects(building, version, null), [
      literal(fixture.source.recordVersion),
    ]);
  }

  const sourceRevision = 'survey-revision-2';
  const sourcePlanIri = 'https://survey.example.org/artifacts/plan.json?revision=2';
  const located = await exportGraph(changed, { sourceRevision, sourcePlanIri });
  assert.deepEqual(
    located.getObjects(building, digest, null),
    after.getObjects(building, digest, null)
  );
  assert.deepEqual(located.getObjects(building, revision, null), [literal(sourceRevision)]);
  assert.deepEqual(located.getObjects(building, term('bp', 'sourceCompactPlan'), null), [
    namedNode(sourcePlanIri),
  ]);
});
