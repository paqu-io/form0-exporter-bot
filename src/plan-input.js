function requireInput(condition, path, message) {
  if (!condition) {
    throw Object.assign(new TypeError(message), {
      code: 'invalid_building_plan',
      path,
    });
  }
}

function isSourceId(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.isWellFormed();
}

function indexRows(rows, path) {
  requireInput(Array.isArray(rows), path, 'Expected a collection.');
  const index = new Map();
  for (const [position, row] of rows.entries()) {
    const id = row?.id;
    const idPath = [...path, position, 'id'];
    requireInput(isSourceId(id), idPath, 'Expected a non-empty source identifier.');
    requireInput(!index.has(id), idPath, 'Duplicate source identifier.');
    index.set(id, row);
  }
  return index;
}

function readHttpIri(value, key, message) {
  const url = typeof value === 'string' && URL.canParse(value) ? new URL(value) : null;
  requireInput(
    url &&
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      !url.username &&
      !url.password,
    [key],
    message
  );
  return url.href;
}

function readScopeIri(value) {
  const message =
    'Supply an absolute HTTP(S) plan scope without credentials, a query, or a fragment.';
  const iri = readHttpIri(value, 'scopeIri', message);
  requireInput(!iri.includes('?') && !iri.includes('#'), ['scopeIri'], message);
  return iri.replace(/\/+$/, '');
}

function isInterval(value) {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1]) &&
    value[0] <= value[1]
  );
}

export { indexRows, isInterval, isSourceId, readHttpIri, readScopeIri, requireInput };

export function checkPlanFormat(plan) {
  requireInput(
    plan?.format === 'building-plan-geometry' &&
      plan.version === 1 &&
      plan.unit === 'm' &&
      plan.axes === 'x-right-y-down',
    [],
    'Expected a metric compact BuildingPlan geometry export (version 1).'
  );
}
