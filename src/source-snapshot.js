import { createHash } from 'node:crypto';
import { checkPlanFormat, requireInput } from './plan-input.js';

function sortedJson(value) {
  if (Array.isArray(value)) return '[' + value.map(sortedJson).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    const fields = Object.keys(value)
      .sort()
      .map((key) => JSON.stringify(key) + ':' + sortedJson(value[key]));
    return '{' + fields.join(',') + '}';
  }
  return JSON.stringify(value);
}

export function readSourceSnapshot(input) {
  let plan;
  try {
    // Apply JSON semantics once, including omission of undefined properties in core's in-memory exports.
    plan = JSON.parse(JSON.stringify(input));
  } catch {
    requireInput(false, [], 'Expected a serializable compact BuildingPlan JSON object.');
  }
  checkPlanFormat(plan);
  return { plan, sha256: createHash('sha256').update(sortedJson(plan), 'utf8').digest('hex') };
}
