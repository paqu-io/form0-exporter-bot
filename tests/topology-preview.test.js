import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Parser, Writer } from 'n3';
import { readTopology } from '../scripts/preview-topology.mjs';
import { convertBuildingPlanToBot } from '../src/index.js';

const fixture = JSON.parse(
  await readFile(new URL('../examples/building-plan-compact.json', import.meta.url), 'utf8')
);
const scopeIri = 'https://survey.example.org/plans/topology-fixture';
const { turtle } = await convertBuildingPlanToBot(fixture, { scopeIri });

test('preview keeps the shared wall, rooms, interfaces and recorded spans by source identity', () => {
  const view = readTopology(turtle);
  assert.equal(view.recordId, fixture.source.recordId);
  assert.equal(view.recordVersion, String(fixture.source.recordVersion));
  assert.equal(view.revision, undefined);
  assert.match(view.planSha256, /^[a-f0-9]{64}$/);
  assert.equal(view.storeys.length, 1);
  const [storey] = view.storeys;
  const [floor] = fixture.floors;
  assert.equal(storey.id, floor.id);
  assert.equal(storey.rooms.length, 2);
  assert.equal(storey.walls.length, 9);
  const wall = storey.walls.find(({ name }) => name === 'W3');
  const sourceWall = floor.walls.find(({ id }) => id === wall.id);
  assert.equal(wall.iri, `${scopeIri}/storeys/id-${floor.id}/walls/id-${wall.id}`);
  assert.equal(wall.contacts.length, 2);
  assert.equal(new Set(wall.contacts.map(({ room }) => room.iri)).size, 2);
  assert.deepEqual(
    wall.openings.map(({ name, kind }) => [name, kind]),
    [['Shared door', 'door']]
  );
  for (const contact of wall.contacts) {
    const room = floor.rooms.find(({ id }) => id === contact.room.id);
    const face = room.faces.find(({ id }) => id === contact.id);
    assert.ok(contact.iri.endsWith('/interfaces/id-' + face.id));
    assert.equal(contact.sideId, face.sideId);
    assert.equal(contact.edgeReference, 'roomOutline');
    assert.deepEqual(
      contact.spans,
      face.spans.map((span) => ({
        axisId: sourceWall.axis.id,
        edgeIndex: String(span.edgeIndex),
        wallInterval: span.wallInterval.map(String),
        edgeInterval: span.edgeInterval.map(String),
        direction: String(span.direction),
      }))
    );
  }
});

test('preview distinguishes authoritative revisions from versions in earlier prototype exports', async () => {
  const legacy = readTopology(`
    @prefix bot: <https://w3id.org/bot#> .
    @prefix bp: <https://form0.dev/ns/building-plan-bot/v1#> .
    <https://survey.example.org/old-building> a bot:Building ;
      bp:sourceRecordRevision 1 .
  `);
  assert.equal(legacy.recordVersion, '1');
  assert.equal(legacy.revision, undefined);

  const options = {
    scopeIri,
    sourceRevision: 'second-revision',
    sourcePlanIri: 'https://survey.example.org/artifacts/plan-2.json',
  };
  const result = await convertBuildingPlanToBot(fixture, options);
  const current = readTopology(result.turtle);
  assert.equal(current.recordVersion, String(fixture.source.recordVersion));
  assert.equal(current.revision, options.sourceRevision);
  assert.equal(current.sourcePlanIri, options.sourcePlanIri);
});

test('short and explicit numeric datatypes produce the same preview', async () => {
  const quads = new Parser({ format: 'Turtle' }).parse(turtle);
  const writer = new Writer({ format: 'N-Triples' });
  writer.addQuads(quads);
  const expanded = await new Promise((resolve, reject) => {
    writer.end((error, result) => (error ? reject(error) : resolve(result)));
  });
  assert.match(expanded, /"0"\^\^<http:\/\/www\.w3\.org\/2001\/XMLSchema#integer>/);
  assert.deepEqual(readTopology(expanded), readTopology(turtle));
});

test('preview handles multiple storeys and does not invent contacts for an unbound wall', async () => {
  const plan = structuredClone(fixture);
  const upper = structuredClone(plan.floors[0]);
  upper.id = 'upper-storey';
  upper.name = 'Upper floor';
  upper.rooms = [];
  upper.walls = [upper.walls.find(({ name }) => name === 'W3')];
  plan.floors.push(upper);

  const result = await convertBuildingPlanToBot(plan, { scopeIri });
  const [ground, second] = readTopology(result.turtle).storeys;
  const oldWall = ground.walls.find(({ name }) => name === 'W3');
  const [newWall] = second.walls;
  assert.equal(newWall.id, oldWall.id);
  assert.notEqual(newWall.iri, oldWall.iri);
  assert.deepEqual(newWall.contacts, []);
  assert.equal(newWall.openings.length, 1);
  assert.deepEqual(second.rooms, []);
});
