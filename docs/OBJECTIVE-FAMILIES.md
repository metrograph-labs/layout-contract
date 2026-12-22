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
