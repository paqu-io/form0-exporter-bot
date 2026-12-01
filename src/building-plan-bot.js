import { DataFactory, Store, Writer } from 'n3';
import {
  indexRows,
  isInterval,
  isSourceId,
  readHttpIri,
  readScopeIri,
  requireInput,
} from './plan-input.js';
import { toDiagnostics, validateBuildingPlanGraph } from './profile.js';
import { readSourceSnapshot } from './source-snapshot.js';

const { namedNode, literal } = DataFactory;
export const prefixes = {
  bot: 'https://w3id.org/bot#',
  bp: 'https://form0.dev/ns/building-plan-bot/v1#',
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
};

const BOT_VERSION = 'https://w3id.org/bot-0.3.2';
const term = (prefix, name) => namedNode(prefixes[prefix] + name);
const idPath = (id) => 'id-' + encodeURIComponent(id);

export function projectBuildingPlan(input, options) {
  const { plan, sha256 } = readSourceSnapshot(input);
  const scope = readScopeIri(options?.scopeIri);
  const dataset = new Store();
  const link = (subject, prefix, property, object) =>
    dataset.addQuad(subject, term(prefix, property), object);
  const type = (subject, prefix, name) => link(subject, 'rdf', 'type', term(prefix, name));
  const value = (subject, property, input) => link(subject, 'bp', property, literal(input));
  const label = (subject, name) => {
    if (typeof name === 'string' && name) link(subject, 'rdfs', 'label', literal(name));
  };

  const building = namedNode(scope + '/building');
  type(building, 'bot', 'Building');
  link(building, 'bp', 'botVersion', namedNode(BOT_VERSION));
  value(building, 'sourcePlanSha256', sha256);
  if (options.sourceRevision != null) {
    requireInput(
      isSourceId(options.sourceRevision),
      ['sourceRevision'],
      'Expected a non-empty source revision identifier.'
    );
    value(building, 'sourceRecordRevision', options.sourceRevision);
  }
  if (options.sourcePlanIri != null) {
    const sourceIri = readHttpIri(
      options.sourcePlanIri,
      'sourcePlanIri',
      'Supply an absolute HTTP(S) IRI for the matching compact plan, without credentials.'
    );
    link(building, 'bp', 'sourceCompactPlan', namedNode(sourceIri));
  }
  for (const [key, property] of [
    ['recordId', 'sourceRecordId'],
    ['sectionKey', 'sourceSectionKey'],
    ['ownerId', 'sourceOwnerId'],
    ['recordVersion', 'sourceRecordVersion'],
  ]) {
    const sourceValue = plan.source?.[key];
    if (sourceValue == null) continue;
    requireInput(
      typeof sourceValue === 'string' || Number.isFinite(sourceValue),
      ['source', key],
      'Expected a text or numeric provenance value.'
    );
    value(building, property, sourceValue);
  }

  for (const [floorId, floor] of indexRows(plan.floors, ['floors'])) {
    const floorPath = ['floors', floorId];
    const storey = namedNode(scope + '/storeys/' + idPath(floorId));
    const wallNode = (id) => namedNode(storey.value + '/walls/' + idPath(id));
    const walls = indexRows(floor.walls, [...floorPath, 'walls']);
    const rooms = indexRows(floor.rooms, [...floorPath, 'rooms']);
    const sidesByWall = new Map();
    const openingIds = new Set();

    type(storey, 'bot', 'Storey');
    link(building, 'bot', 'hasStorey', storey);
    value(storey, 'sourceId', floorId);
    label(storey, floor.name);

    for (const [wallId, wall] of walls) {
      const wallPath = [...floorPath, 'walls', wallId];
      requireInput(
        isSourceId(wall.axis?.id),
        [...wallPath, 'axis', 'id'],
        'Expected a wall axis ID.'
      );
      sidesByWall.set(wallId, indexRows(wall.sides, [...wallPath, 'sides']));
      const element = wallNode(wallId);
      type(element, 'bot', 'Element');
      type(element, 'bp', 'SurveyWall');
      link(storey, 'bp', 'surveysWall', element);
      value(element, 'sourceId', wallId);
      label(element, wall.name);

      for (const [openingId, opening] of indexRows(wall.openings, [...wallPath, 'openings'])) {
        const openingPath = [...wallPath, 'openings', openingId];
        requireInput(!openingIds.has(openingId), openingPath, 'Opening has more than one host.');
        requireInput(
          opening.segmentId === wall.axis.id,
          [...openingPath, 'segmentId'],
          'Opening does not reference its host wall axis.'
        );
        requireInput(
          opening.type === 'door' || opening.type === 'window',
          [...openingPath, 'type'],
          'Expected a door or window.'
        );
        openingIds.add(openingId);
        const hosted = namedNode(storey.value + '/openings/' + idPath(openingId));
        type(hosted, 'bot', 'Element');
        type(hosted, 'bp', 'HostedOpening');
        link(element, 'bot', 'hasSubElement', hosted);
        value(hosted, 'openingKind', opening.type);
        value(hosted, 'sourceId', openingId);
        value(hosted, 'sourceSegmentId', opening.segmentId);
        label(hosted, opening.name);
      }
    }

    for (const [roomId, room] of rooms) {
      const roomPath = [...floorPath, 'rooms', roomId];
      const space = namedNode(storey.value + '/spaces/' + idPath(roomId));
      type(space, 'bot', 'Space');
      link(storey, 'bot', 'hasSpace', space);
      value(space, 'sourceId', roomId);
      label(space, room.name);
      for (const [faceId, face] of indexRows(room.faces, [...roomPath, 'faces'])) {
        const facePath = [...roomPath, 'faces', faceId];
        const wall = walls.get(face.wallId);
        requireInput(wall, [...facePath, 'wallId'], 'Room face references a missing wall.');
        requireInput(
          sidesByWall.get(face.wallId).has(face.sideId),
          [...facePath, 'sideId'],
          'Room face references a missing wall side.'
        );

        // A free wall is represented by its own open path rather than by the room outline.
        const hasFreePath = face.path != null;
        const path = hasFreePath ? face.path : room.outline;
        const edgeCount = Array.isArray(path) ? path.length - Number(hasFreePath) : 0;
        requireInput(
          Array.isArray(face.spans) && face.spans.length > 0,
          [...facePath, 'spans'],
          'A room-wall contact must have at least one source span.'
        );
        const element = wallNode(face.wallId);
        const contact = namedNode(space.value + '/interfaces/' + idPath(faceId));
        type(contact, 'bot', 'Interface');
        type(contact, 'bp', 'RoomWallInterface');
        link(contact, 'bot', 'interfaceOf', space);
        link(contact, 'bot', 'interfaceOf', element);
        if (!hasFreePath) link(space, 'bot', 'adjacentElement', element);
        value(contact, 'sourceId', faceId);
        value(contact, 'sourceSideId', face.sideId);
        value(contact, 'edgeReference', hasFreePath ? 'freeWallPath' : 'roomOutline');

        for (const [position, span] of face.spans.entries()) {
          const spanPath = [...facePath, 'spans', position];
          requireInput(
            span?.segmentId === wall.axis.id,
            [...spanPath, 'segmentId'],
            'Contact span does not reference its wall axis.'
          );
          requireInput(
            Number.isInteger(span.edgeIndex) && span.edgeIndex >= 0 && span.edgeIndex < edgeCount,
            [...spanPath, 'edgeIndex'],
            'Contact span references a missing edge.'
          );
          requireInput(
            isInterval(span.wallInterval) && isInterval(span.edgeInterval),
            spanPath,
            'Expected finite, ordered wall and edge intervals.'
          );
          requireInput(
            span.direction === -1 || span.direction === 1,
            [...spanPath, 'direction'],
            'Expected a contact span direction of -1 or 1.'
          );
          const spanNode = namedNode(contact.value + '/spans/' + position);
          link(contact, 'bp', 'hasSpan', spanNode);
          value(spanNode, 'sourceSegmentId', span.segmentId);
          value(spanNode, 'edgeIndex', span.edgeIndex);
          value(spanNode, 'wallStartM', span.wallInterval[0]);
          value(spanNode, 'wallEndM', span.wallInterval[1]);
          value(spanNode, 'edgeStartM', span.edgeInterval[0]);
          value(spanNode, 'edgeEndM', span.edgeInterval[1]);
          value(spanNode, 'direction', span.direction);
        }
      }
    }
  }
  return dataset;
}

/**
 * Project a compact BuildingPlan v1 export to Turtle and validate the instance graph offline.
 * @param {object} plan Compact plan from form0-core exportBuildingPlanGeometry.
 * @param {{scopeIri: string, sourceRevision?: string, sourcePlanIri?: string}} options
 * Stable plan scope, optional authoritative revision ID, and optional compact snapshot IRI.
 * @returns {Promise<{conforms: boolean, diagnostics: object[], turtle: string | null}>}
 * @throws {TypeError} Invalid input; includes code and path.
 */
export async function convertBuildingPlanToBot(plan, options) {
  const dataset = projectBuildingPlan(plan, options);
  const report = await validateBuildingPlanGraph(dataset);
  if (!report.conforms) {
    return { conforms: false, diagnostics: toDiagnostics(report), turtle: null };
  }

  const turtle = await new Promise((resolve, reject) => {
    const writer = new Writer({ format: 'Turtle', prefixes });
    writer.addQuads([...dataset]);
    writer.end((error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
  return { conforms: true, diagnostics: [], turtle };
}
