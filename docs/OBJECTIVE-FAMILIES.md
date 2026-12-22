# The families of objectives

One objective cannot hold each meaning of a good drawing. This note gives the families, their measures and the reason of each choice. `docs/OBJECTIVE.md` gives the form of an objective.

## Neat

A neat drawing has little line, few crossings, few bends and no line through a box. These wishes pull in different directions, so neat has more than one definition. `NEAT_OBJECTIVES` holds three of them as data.

| Objective | First | Then |
| --- | --- | --- |
| `neat-ink` | the least drawn line (`route.ink`) | `route.crossings.pairs`, `route.bends` |
| `neat-crossings` | the fewest crossings (`route.crossings.pairs`) | `route.ink`, `route.bends` |
| `neat-clearance` | no line through a box (`route.through`), then few tight lines (`route.clearance.tight`) | `route.clearance.mean`, `route.ink` |

- Each definition reads `pack.overflow` first. A layout that leaves a box outside has fewer lines, but it is not neater.
- `objectiveLeaders(candidates, objectives, registry)` gives the leader of each definition on one set of layouts.
- `objectiveAgreement` counts the choices of a person that agree with a definition. Thus the choices tell which definition the person means.
- A bench record does not hold `route.ink`, `route.bends` and `route.clearance.*`. `readerMeasures` of the joint bench adds them for a page or a study, from `measureQuality` of `highways`.

## Clear structure

A drawing is clear when it shows how the data is related. This is not the same as neat. A router that puts all the lines on one trunk draws little line, but the reader cannot follow one edge. `structureMeasures(drawing)` gives the measures, and `CLARITY_OBJECTIVE` is the objective over them. `drawingOf(input, routes)` makes the drawing from a packed input and its routes.

The macro measures read all of the drawing:

| Measure | Value | Better | Reason |
| --- | --- | --- | --- |
| `structure.groups.silhouette` | the mean silhouette of the declared groups (`group` of a box), from -1 to 1 | higher | Boxes of one group are near each other, and far from the other groups. |
| `structure.neighbors.kept` | the graph neighbours that are also the nearest boxes, as a share of the two sets together | higher | Connected boxes are near each other. A node with `k` neighbours compares them with its `k` nearest boxes. |
| `structure.bundle.purity` | on the shared stretches, the share of the pairs of lines with a common group | higher | A trunk that holds unrelated edges mixes up the connections. |

The micro measures read one node at a time. The value is P95 over the nodes with a line, so one hard node in twenty decides. For the angle it is P05.

| Measure | Value | Better |
| --- | --- | --- |
| `structure.node.crossings` | the crossings on the lines of the node | lower |
| `structure.node.ink` | the drawn length of the lines of the node, where a shared stretch counts one time | lower |
| `structure.node.angle` | the smallest angle between two lines at the node, as a share of `360 / degree` | higher |
| `structure.node.shared` | the share of that length where a line of another node lies on it | lower |

- Without a declared group, the purity takes each box as its own group. Then two lines are related when they have a box in common.
- A measure that a drawing cannot have is not in the result. An example is the silhouette of an input with fewer than 2 groups.
- A crossing at a bend does not count, because the lines touch there and the two sides are not clear.
- Only lines on exactly the same place share a stretch. Two lines side by side in lanes do not share.
- The three measures `route.bundle.ambiguity`, `route.overlap.*` and `route.group.*` of `highways` stay. They do not read the declared groups of the boxes.
- `nodeReadings(drawing)` gives the values of each node, for a page that shows one node.
- `highlightMeasures` gives the values when the reader presses a node. The next section tells how.
- The bench record does not hold these measures, so its files and its epoch stay. `readerMeasures` adds them.

## The orbit of a box

Something can show next to a box: a notice, or a panel that opens. The ring around the box where it shows is the orbit. The orbit is not padding in the box, and it is not a hard margin. A neighbour or a line goes into it only when the other terms weigh more.

The box field `orbit` holds the ring, as one number or as four sides. `withOrbits(input, orbit)` puts one orbit on each box that has none. `medianGap(boxes)` gives a scale for it.

| Measure | Value | Better |
| --- | --- | --- |
| `structure.orbit.boxes` | the share of the area of all the rings that other boxes cover | lower |
| `structure.orbit.lines` | the share of the length of all the lines in the orbit of a box that is not an end of the line | lower |

- `withOrbitCost(objective, weight)` adds the two measures to the last tier of an objective. The weight tells how much another gain must be worth.
- A line enters the orbits of its own two boxes for free, because it must reach them.
- A drawing with no orbit does not have the two measures.
- An engine that does not know the field ignores it. The engines do not read it yet.

## A pressed node

A reader presses a node, and all its lines light up. Then only these lines can confuse the reader. The neatest layout of the full view can be a bad one to press a node in, because one trunk hides which line goes where.

The state is `highlight`. `highlightMeasures(drawing, node)` gives the values for one node. Without a node, it gives P95 over the nodes with a line.

| Measure | In the full view | In the state `highlight` |
| --- | --- | --- |
| `structure.node.crossings` | each crossing on the lines of the node | only a crossing of two lines of the node |
| `structure.node.shared` | the share where a line of another node lies on a line of the node | the share where two lines of the node lie on each other |
| `structure.node.ink`, `structure.node.angle` | only the lines of the node | no change |

`HIGHLIGHT_OBJECTIVE` is the objective in this state. The compare page gives the rank of each neat leader in this state, in the column "Pressed box".
