# Documentation diagrams

Each HTML file is the authored source for one figure.
Open it in a browser to inspect the complete diagram and its text description.
The SVG beside it is a generated static export used by the guides.

After editing a source, format it with Prettier and run `npm run sync:documentation-diagrams`.
`npm run check:documentation-diagrams`, included in `check:source`, rejects stale exports.
The exporter uses only Node.js; no browser, installed diagram skill or network service is required in CI.

## Presentation and accessibility

Use system fonts, a white opaque canvas, dark ink and one blue focal accent.
The fixed canvas also preserves contrast on dark GitHub and npm backgrounds.
Keep meaning in labels, shapes and line treatments rather than color alone.
Use at most nine nodes, twelve connections and two focal elements per figure.

The HTML preview keeps a wide diagram inside a keyboard-accessible local scroll region.
Print styling fits the complete drawing on the page.
Markdown embeds link to the full-size SVG for zooming and include short alternative text.
The adjacent prose provides the complete essential explanation without requiring the image.
Keep that explanation consistent with the SVG's title and description.

## Where readers find the diagrams

The npm package includes the root README.
Its links point to the guides on GitHub at the matching release tag.
Each guide uses relative image paths so the diagram and text come from the same revision.
The HTML sources, SVG exports and this maintenance guide stay in the repository.

Keep release diagrams independent of version numbers.
Document any release-specific prerequisites in the [release runbook](../release-operations.md#rehearse-restoration-before-staging).
Check labels and branches against the implementation when a workflow changes.
The export check verifies that the SVG matches the HTML, but it cannot verify the workflow itself.

## Figure ownership

| Source                   | Owning guide                                             |
| ------------------------ | -------------------------------------------------------- |
| `session-lifecycle.html` | Consumer guide: stream a source and read lossless values |
| `guarded-rewrite.html`   | Consumer guide: preview and apply a repository rewrite   |
| `trusted-ci.html`        | Trusted consumer CI: policy and source boundaries        |
| `checking-paths.html`    | Architecture overview                                    |
| `release-handoffs.html`  | Release operations overview                              |
| `release-recovery.html`  | Release operations: failure, recovery and evidence       |

Edit generated guides through their files in `docs/release-templates`, then run `npm run sync:version`.
Link to the owning section from other guides instead of duplicating figures.
