<p align="center">
  <img src=".github/assets/form0-icon.svg" alt="form0 icon" width="100" />
</p>

<h1 align="center">form0-exporter-bot</h1>

<p align="center">
  Export form0 BuildingPlans as BOT RDF graphs with SHACL validation.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/form0-exporter-bot"><img alt="npm version" src="https://img.shields.io/npm/v/form0-exporter-bot"></a>
  <a href="https://www.npmjs.com/package/form0-exporter-bot"><img alt="npm downloads" src="https://img.shields.io/npm/dm/form0-exporter-bot"></a>
  <a href="https://github.com/paqu-io/form0-exporter-bot/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/paqu-io/form0-exporter-bot/actions/workflows/ci.yml/badge.svg"></a>
  <a href="./LICENSE"><img alt="MIT License" src="https://img.shields.io/npm/l/form0-exporter-bot"></a>
  <a href="https://docs.form0.dev"><img alt="Documentation" src="https://img.shields.io/badge/docs-docs.form0.dev-2563eb"></a>
  <a href="https://form0.dev"><img alt="Website" src="https://img.shields.io/badge/site-form0.dev-0f172a"></a>
  <img alt="npm last update" src="https://img.shields.io/npm/last-update/form0-exporter-bot">
  <a href="https://socket.dev/npm/package/form0-exporter-bot"><img alt="Socket" src="https://socket.dev/api/badge/npm/package/form0-exporter-bot"></a>
</p>

> [!NOTE]
> form0 is in active development. Releases before 1.0 may include breaking changes. Pin your
> versions and review the release notes when upgrading.

`form0-exporter-bot` is a Node.js library that exports surveyed building topology using the
[Building Topology Ontology (BOT)](https://w3c-lbd-cg.github.io/bot/). It accepts compact
BuildingPlan JSON and returns RDF in Turtle after validating the instance graph with the
bundled [form0 SHACL profile](./src/building-plan-bot.shacl.ttl). It does not change the
saved record or require a graph database.

## 📦 Installation

Use Node.js 22 or newer. From this checkout:

```bash
npm ci
```

To try the package in another Node.js project before it is published, run `npm pack` here,
then install the resulting tarball in the consuming project with `npm install /path/to/form0-exporter-bot-0.1.0.tgz`.

## Try the shared-wall example

1. Run `npm run example`. The console should say `SHACL: conformant` and show
   one W3 facing two separate Bedroom resources and hosting the shared door.
2. Open `examples/building-plan.ttl`. Search for `rdfs:label "W3"` to find the
   physical wall and its `bot:hasSubElement` link to the door. Search for
   `a bot:Interface` to see the distinct room-wall contacts.
3. Run `npm test` to see both successful and rejected cases. The converter refuses
   broken references. The SHACL tests also check that the graph itself rejects
   a door with zero or two hosts, or a room-wall interface with two walls.
4. To run the example again without replacing the first file, run
   `npm run example -- examples/another-plan.ttl`.

The [input fixture](./examples/building-plan-compact.json) was generated from the
staggered-room example in `examples/building-plan` in the
[form0-core](https://github.com/paqu-io/form0-core) source checkout.
The script does not need a sibling checkout, account, or network access after installation.

```mermaid
flowchart LR
  IA["Contact A"] -->|bot:interfaceOf| A["Bedroom A"]
  IA -->|bot:interfaceOf| W["W3 · physical wall"]
  IB["Contact B"] -->|bot:interfaceOf| B["Bedroom B"]
  IB -->|bot:interfaceOf| W
  W -->|bot:hasSubElement| D["Shared door"]
```

Each contact links to both its room and W3. The diagram does not imply a
room-to-room adjacency or a route through the door.

## Explore a topology preview

1. Run `npm run preview` to generate `examples/building-plan-preview.html`.
   It uses the bundled example and does not require running `npm run example` first.
2. Open that HTML file in a browser. The storey overview shows rooms, physical
   walls, and which openings each wall hosts.
3. Select **W3**. The two bedrooms highlight, and the details panel shows their
   separate interfaces, side IDs, wall and room-edge intervals, and zero-based
   edge indices. Select **W1** to compare its single room contact.

To preview your own full Turtle export, give the script an input and a new output path:

```bash
npm run preview -- path/to/building-plan.ttl examples/survey-preview.html
```

The HTML runs offline. It is a read-only view of the same RDF resource IDs
and relationships, not another exchange format. It leaves out span nodes
in the overview and shows their recorded values on selection; it does not
reconstruct a floor plan or validate an existing Turtle input. Use the full
Turtle for exchange and SHACL validation.

## 🚀 Usage

```js
import { readFile, writeFile } from 'node:fs/promises';
import { convertBuildingPlanToBot } from 'form0-exporter-bot';

const plan = JSON.parse(await readFile('plan-compact.json', 'utf8'));
const result = await convertBuildingPlanToBot(plan, {
  scopeIri: 'https://survey.example.org/plans/building-42/plan',
});

if (!result.conforms) {
  console.error(result.diagnostics);
  process.exitCode = 1;
} else {
  await writeFile('building.ttl', result.turtle, { flag: 'wx' });
}
```

Use the **compact** `building-plan-geometry` v1 export in metres. Starting from a
saved record, call `exportBuildingPlanGeometry({ schema, record })` from form0-core
with the matching schema. Full v2 JSON, raw records, and editor drafts are not
inputs to this converter.

Supply an absolute HTTP(S) `scopeIri` without credentials, a query, or a fragment.
Use a distinct scope per plan, including the record, section, and repeatable
owner where applicable. Keep the scope stable for later revisions of that plan.
The IRI is used for naming, never fetched. Giving two exports the same scope
tells RDF consumers to treat corresponding resource IRIs as the same
resources; it does not reconcile different surveys of one physical building.

The graph records the supplied `source.recordVersion` as `bp:sourceRecordVersion`.
That value can default to `1` and is not proof of an exact revision. The exporter
also adds `bp:sourcePlanSha256`, the SHA-256 of the UTF-8 compact plan JSON with
object keys sorted recursively and array order preserved. It fingerprints the
compact plan, including its source metadata, not the original form record or
the raw file bytes. Reformatting the JSON does not change this digest.

If the caller has an authoritative snapshot ID, pass `sourceRevision` to emit
`bp:sourceRecordRevision`. Independently, pass `sourcePlanIri` (an absolute
HTTP(S) IRI) to link the exact compact JSON with `bp:sourceCompactPlan`.
The exporter does not fetch or verify that IRI. None of these options affects
building, storey, room, wall, or opening IRIs.

Invalid input rejects with a `TypeError`, `code: 'invalid_building_plan'`, and a
source `path`. A projected graph that fails SHACL returns `conforms: false`,
`turtle: null`, and diagnostics with the focus resource, SHACL path, shape,
constraint and messages. The converter never writes files; callers decide how
to present diagnostics and deliver the result.

## BOT content and compatibility

| Source                    | RDF projection                                                                                                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Building, floor, room     | `bot:Building`, `bot:Storey`, and `bot:Space`, connected by `bot:hasStorey` and `bot:hasSpace`                                                                               |
| Floor-owned physical wall | One `bot:Element` per wall. `bp:surveysWall` records survey ownership, not BOT spatial containment                                                                           |
| Room wall face            | One `bot:Interface` per face, linking the room and wall through `bot:interfaceOf`. A face on the room outline also supplies `bot:adjacentElement`; a free-wall path does not |
| Door or window            | One `bot:Element` linked from its host wall with `bot:hasSubElement`. `bp:openingKind` distinguishes the two kinds                                                           |

The graph uses [BOT 0.3.2](https://github.com/w3c-lbd-cg/bot/blob/master/bot.ttl) and the form0
namespace `https://form0.dev/ns/building-plan-bot/v1#` (`bp:`) for source IDs, survey
relationships, and span metadata. Span offsets are in metres, relative to the
source wall axis and room-outline edge or free-wall path edge. Edge indices are
zero-based. Read the references against the matching compact export. Span IRIs
identify entries on a face for the current projection, not independently
persistent physical entities.

Neither the exporter nor the SHACL profile loads remote graphs or runs OWL
reasoning. The profile constrains form0-produced graphs, not all BOT data. The
export does not reconstruct 3D geometry, infer room connectivity, fill in
missing measurements, or provide an IFC export or IBO mapping.

## Development and release checks

```bash
npm ci
npm run release:check
```

CI runs the checks on Node.js 22 and 24. The npm pack check confirms that the
package includes the bundled Turtle shape file but omits examples, tests, and
repository automation. The release workflow checks the GitHub release tag
against `package.json`, runs the release checks, and publishes with the repository's
`NPM_TOKEN` when configured. Prerelease versions use the npm `next` tag.

GitHub issues are routed through the shared form0 project workflow. The
`@claude` workflow uses `CLAUDE_CODE_OAUTH_TOKEN`. Pushing a version tag that
matches `package.json` opens a release-notes issue using
`CLAUDE_RELEASE_ACCESS_TOKEN` and creates a draft GitHub release. Review the
notes before publishing the release; pushing the tag alone does not publish to npm.

## 📚 Documentation

- [form0 documentation](https://docs.form0.dev)
- [form0-core](https://github.com/paqu-io/form0-core)
- [form0-exporter-ifc](https://github.com/paqu-io/form0-exporter-ifc)

## 🤝 Support and contributing

See [Support](./SUPPORT.md), [Contributing](./CONTRIBUTING.md), and [Security](./SECURITY.md).

If you find form0 ecosystem useful, a ⭐ on GitHub or a mention
in your project would be greatly appreciated.
It helps others discover the project!

## 📄 License

[MIT](./LICENSE)
