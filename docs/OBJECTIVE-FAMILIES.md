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
- A bench record does not hold `route.ink` and `route.bends`. Since `highways` 0.23.2, it holds `route.clearance.*`. `readerMeasures` of the joint bench adds them for a page or a study, from `measureQuality` of `highways`.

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
- `structureMeasures`, `highlightMeasures` and `medianGap` are in the entry `/drawing-measures`.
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
- `maxrects` of `packing` and the router `around` of `highways` read the field. Each one has the option `orbitCost`, and the value 0 ignores the orbits.
- Some strategies of `packing` pack with `maxrects` as a member, for example `select` and `anneal`. They read the field through that member. Each other strategy ignores it.
- `orbitTrial(input, options)` of the joint package draws one input with the orbits and without them.

## A pressed node

A reader presses a node, and all its lines light up. Then only these lines can confuse the reader. The neatest layout of the full view can be a bad one to press a node in, because one trunk hides which line goes where.

The state is `highlight`. `highlightMeasures(drawing, node)` gives the values for one node. Without a node, it gives P95 over the nodes with a line.

| Measure | In the full view | In the state `highlight` |
| --- | --- | --- |
| `structure.node.crossings` | each crossing on the lines of the node | only a crossing of two lines of the node |
| `structure.node.shared` | the share where a line of another node lies on a line of the node | the share where two lines of the node lie on each other |
| `structure.node.ink`, `structure.node.angle` | only the lines of the node | no change |

`HIGHLIGHT_OBJECTIVE` is the objective in this state. The compare page gives the rank of each neat leader in this state, in the column "Pressed box".

## Rules that pull boxes together

A rule tells which boxes belong together, for example "the boxes of one collection". `ghostEdges(boxes, rules)` compiles the rules to weighted invisible edges. No router draws them.

- A rule with `same` joins the boxes with one value of a field: `group`, `parent` or a key of `data`. A rule with `pairs` joins a declared relation.
- The rules compose, and each one has its own weight. In a set of `k` boxes, an edge gets `weight / (k - 1)`, so a large set does not pull harder.
- `ghostLinks(input, rules)` adds the ghost edges to the links of a packer. A graph order of `packing` then reads the rules without a change in the engine.
- `ruleTerms(rules)` of the joint package makes one energy term for each rule (`docs/OPTIMIZER.md`).
- `ablateTerm(inputs, term, options)` draws each input with the term and without it. A rule stays only when the drawings with it are better on the objective that decides.
- `withEdgeGroups(input, rule)` gives each edge its group under one rule, in `data.collection`. The routers of `highways` read this field.
  - An edge between two boxes of one set gets the group of that set.
  - An edge between two sets gets the group of that pair of sets.
  - An edge with an end that has no value gets no group, and it bundles with each other edge.
- `groupedRouter(router, rule)` of the joint package gives a bundling router the weight of the rule. The factor for two edges of two groups is `1 / (1 + weight)`.
- The routers with this term are in `GROUP_ROUTERS`: `fdeb`, `hdbscan`, `spectral`, `resistance` and one form of the portfolio.
- `ablateBundleRule(inputs, rule, options)` draws each pack with the term and without it.
- An edge has one group, so a bundle reads one rule. Ghost edges and energy terms compose more than one.

## The study

The claims come from 2026-10-29, before the code. The claims B1 to B3 come from 2026-12-25, also before their code. `node packages/joint/scripts/objective-study.ts` gives the values, and they are of 2026-12-25, on `highways` 0.23.2 and `packing` 0.21.1. The newer engines changed the results of N1, N2, C1 and I1. The result of O1 is of 2027-01-01, on engines that read the orbit. `highways` 0.26.0 and `packing` 0.22.3 give the same values on 2027-01-01. The study is small: 21 regions (7 edge shapes and 3 densities) with 18 boxes, 5 pack entries and 14 routers. It is not the corpus of the joint bench.

| Claim | Confidence | Result |
| --- | --- | --- |
| N1: two neat definitions have different leaders in a third of the regions or more | 0.7 | Holds: 21 of 21 |
| N2: the leader by ink and by crossings is in the worst half on clarity | 0.5 | Does not hold: 7 of 21 for each one. The leader of `neat-clearance` is there in 8 of 21 |
| C1: over the routers, the purity and the ink have a Spearman rho below -0.3 | 0.75 | Holds: the median is -0.56 on 80 packs, and 55 of 80 are below -0.3 |
| C2: a group rule raises the silhouette by 0.2 or more over the best packer, with less than 10% more area | 0.6 | Does not hold: the median gain is 0.11 with no more area, and 13 of 63 inputs gain 0.2 or more |
| F1: ghost edges and a group force give silhouettes within 0.05 | 0.6 | Holds in the median, 0.012. On 20 of 63 inputs the distance is larger |
| I1: the neat leader is within 0.1 of the best loss of `highlight` on most inputs | 0.55 | Holds by a small margin for `neat-ink` and `neat-crossings`: 12 of 21. It does not hold for `neat-clearance`: 4 of 21 |
| B1: with a group rule of the weight 9, the median purity of a bundling router goes up by 0.05 or more | 0.6 | Does not hold: the median change is 0 for each router |
| B2: that rule makes the drawn line of a bundling router less than 10% longer in the median | 0.65 | Holds, but it tells little: the median change is 0, because most drawings stay the same |
| B3: that rule pays on `clarity` for 2 or more of the 4 bundling routers | 0.35 | Does not hold: 0 of 4 |
| O1: an orbit of half the median gap costs less than 15% area and cuts the intrusion by 80% or more | 0.7 | Holds on engines that read the field: 0% more area, and a cut of 99% or more on each input with a line in an orbit. Without such an engine it does not hold: 20% more area |

- The two families are thus not one. In 9 or more of 21 regions, the neatest layout is far from the best one to press a node in.
- The result of O1 is for an orbit of half the gap only. The next section gives the cost of a larger orbit.
- The ablation of the group rule with the weight 1 gives no gain on `clarity`: 26 inputs are better, and 34 are worse. The rule does not pay as a default. It is for a reader who asks for groups.
- In B1 to B3, the rule changes few drawings. For `hdbscan`, 57 of 63 drawings are equal on `clarity`, and for `spectral` 49 of 63 are equal. A pack of 18 boxes gives few long parallel lines, so there are few bundles of two groups.
- The term itself works. On a board with one bundle of two groups, each of the 4 routers splits the bundle, and the purity goes to 1 (`ablation.test.ts`).
- So the rule in the bundles is also not a default.

### The cost of an orbit

The same 63 inputs give this table. The packer is `maxrects` with two of its rules, and the router is `around`. In the base of each row, the two engines ignore the orbits. Each value is the median over the inputs. A cut counts only the inputs with an intrusion in the base.

| Pack entry | Orbit, in gaps | More area | Cut of `structure.orbit.boxes` | Cut of `structure.orbit.lines` | Inputs with a line in an orbit | More line (`route.ink`) |
| --- | --- | --- | --- | --- | --- | --- |
| `maxrects-bl` | 0.5 | 0% | no intrusion | 100% | 62 | -3% |
| `maxrects-bl` | 1 | 0% | no intrusion | 89% | 63 | 41% |
| `maxrects-bl` | 2 | 22% | 97% | 87% | 63 | 87% |
| `maxrects-cp` | 0.5 | 0% | no intrusion | 100% | 21 | 0% |
| `maxrects-cp` | 1 | 0% | no intrusion | 100% | 63 | 3% |
| `maxrects-cp` | 2 | 22% | 100% | 100% | 63 | 65% |

- The gap between two boxes is 20, so a box enters an orbit only when the orbit is larger than 1 gap. Below that size, only the router has work.
- The hard margin of the router is 4 in this table. With its default margin of 10, no line is in an orbit of half the gap, also without a cost.
- An orbit of 1 gap fills the full space between two boxes. The router then goes around, and the lines get longer.
- An orbit of 2 gaps costs more than the 15% of the claim. So a larger orbit is a choice of the reader and not a default.
- Without an engine that reads the field, each margin grows by a quarter of the gap. This clears the lines on each of 13 inputs, but it costs 20% more area.
