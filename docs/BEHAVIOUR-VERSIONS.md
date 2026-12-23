# Behaviour versions: a carry for the records of the sweep

This note gives the shape and the cost of a design. Only step 1 of the recommendation has code: `packages/joint/src/epoch-carry.ts` ("The carry of an epoch" of `docs/SWEEP.md`).

The idea: a new version of an engine keeps the records of each strategy that did not change. Each strategy of the catalog holds a behaviour version. The version goes up when a frozen golden read of the strategy changes, and a gate checks this. A record then stays valid until a component that it uses changes its behaviour.

## The result in short

- The problem is real. The sweep started a new epoch 10 times from 2026-10-29 to 2026-12-04. In 6 of the 10 changes, no value of the baseline arm moved.
- A golden read on small inputs only is not sufficient. In 4 changes, a value moved. The small probe slice sees 1 of the 4.
- A version for each strategy is not sufficient. In 2 of the 4 changes, only a measure moved, so a measure must have a version too.
- The recommendation: do not build the versions for each strategy at this time. The first step is a carry of a full epoch, which has a small cost and covers the 6 changes with no move.

## The read

The read compares each epoch of the branch `sweep-data` with the epoch before it, after the night of 2026-12-21. The branch has 11 epochs, 51 nights and 445 hours of shard time.

- Each night runs the 3 configs of the baseline arm on the 303 inputs. So each change of epoch has 909 pairs of a config and an input on both sides, or a few less.
- A pair moved when one raw value is different. The compare is exact, with no tolerance. The values are the fields `reference` and `stepValues` of `state.json`.
- The input hashes are equal in each change that has them.
- The first 3 changes have no `stepValues` on the two sides, so they read no route value.
- The first change also has a new version of the space (`bench-2` to `bench-3`). The 3 configs of the arm are the same.
- The inputs with 12 boxes and the fixed cases did not move in any change.

| The new epoch | Moved pairs | By input size (10, 100, 1,000 boxes) | In the small probe slice | What moved |
|---|---|---|---|---|
| `packing` 0.4.1, `highways` 0.10.0 | 66 of 909 | 0, 36, 30 | 0 | Only `pack.overflow.excessArea` |
| `packing` 0.6.1, `highways` 0.13.0 | 0 of 909 | 0, 0, 0 | 0 | Nothing |
| `packing` 0.7.0, `highways` 0.14.0 | 10 of 906 | 0, 2, 8 | 0 | The hard constraints, the spill and the fill |
| `packing` 0.10.2, `highways` 0.15.0 | 117 of 906 | 14, 74, 29 | 6 | The placements and the routes |
| `packing` 0.17.3, `highways` 0.17.1 | 0 of 909 | 0, 0, 0 | 0 | Nothing |
| `packing` 0.17.3, `highways` 0.19.3 | 37 of 909 | 0, 24, 13 | 0 | Only `route.crossings` |
| `packing` 0.19.0, `highways` 0.19.3 | 0 of 909 | 0, 0, 0 | 0 | Nothing |
| `packing` 0.20.0, `highways` 0.19.3 | 0 of 909 | 0, 0, 0 | 0 | Nothing |
| `packing` 0.20.0, `highways` 0.19.5 | 0 of 909 | 0, 0, 0 | 0 | Nothing |
| `packing` 0.20.0, `highways` 0.20.0 | 0 of 909 | 0, 0, 0 | 0 | Nothing |

The small probe slice is the slice `pr`: the 24 inputs with 10 boxes and seed 1, and the 6 fixed cases. The router probe of a carry of the joint bench reads the same inputs (`docs/JOINT-BENCH.md`).

The other configs agree. Between two epochs in sequence, 1,095 scores of the same config and input are in both states. All 1,095 are equal.

The limits of the read:

- The baseline arm has 3 pack entries of 20 and 2 routers of 15. A change of another strategy does not show in the table.
- A change with no move does not prove that the outputs are equal. It shows that the values of these pairs are equal.
- That only a measure moved is an inference. In the change to `highways` 0.19.3, the lengths and the detours of the same routes stayed equal.

## What a carry keeps

The last 4 changes moved nothing in the table. The epochs before them used 117 hours of shard time, and the sweep then started again each time.

| | The newest epoch alone | With the 4 epochs before it |
|---|---|---|
| Values that are not of the baseline arm | 46,645 | 66,445 |
| Configs with 222 values or more | 150 | 209 |

So a carry gives 42 % more values. The sweep has a fixed budget for each night, so the gain is more configs in each map, and not fewer minutes. The gain is the largest on the first nights of an epoch. For example, the epoch of `packing` 0.20.0 and `highways` 0.19.3 had 2 nights and 6 such configs with values. The efficacy maps of `docs/SWEEP.md` need more.

## The shape

### What has a version

A record is a function of its components. Each component gets its own version, and the record names each one that it uses.

| Component | Who holds the version | State |
|---|---|---|
| The input | The input hash (`inputHashes`) | Done |
| The pack entry | The strategy catalog of `packing` | It has a fingerprint for each strategy, and no `probeSet` |
| The router | The strategy catalog of `highways` | The package gives no catalog file |
| The lane mode and the runner | The joint bench | A text compare of the local imports, for the joint bench only |
| Each measure | The measure registry | No version |
| The space | `BENCH_SPACE_VERSION` and its fingerprint | Done |

### The field

A catalog entry gets one more optional field, `behaviour`. It is a whole number from 1. The field `fingerprint` stays the evidence, and the field `probeSet` tells which golden inputs made it.

```json
{ "name": "maxrects-cp", "behaviour": 3, "fingerprint": "5ec4b3fc987314cf", "probeSet": { "id": "golden", "version": "2" } }
```

The number is not a second truth. The gate holds the two together, and the number adds two things to the hash:

- An order, so a person sees which of two records is newer.
- A stable name over a change of the golden inputs. A new probe set changes each fingerprint, but it changes no behaviour. The commit `edcbced` of `packing` shows the problem: all 36 old fingerprints changed at once, and with no `probeSet` a reader cannot tell the reason.

### The golden read

- The inputs are frozen: a set of files with their hashes, in the repository of the engine.
- The set has inputs of 10, 100 and 1,000 boxes. By the table above, a set with 10 boxes only misses 3 of 4 changes.
- The output is the exact form of `packOutputForm` or the routes, with no times. The read runs two times, and two different hashes give no read.
- The measures have their own golden read: frozen placements and routes in, values out.

### The gate

The gate runs in the pull request of the engine. It compares the entry with the entry of the base.

| Fingerprint | Number | Probe set | Result |
|---|---|---|---|
| Same | Same | Same | Pass |
| Changed | Up by 1 | Same | Pass |
| Changed | Same | Same | Fail: the behaviour changed with no new number |
| Same | Up | Same | Fail: a new number with no change ends good records |
| Any | Any | New | The gate runs the base code on the new set. That fingerprint is the base of the compare. |

A strategy that is new starts at 1. A gate that cannot run gives no pass.

### The key of an epoch and the record

- The key of an epoch loses the versions of the two engines. It keeps the corpus and the space.
- Each config gets a field with the versions of its components. The state keeps the versions one time for each config, and not for each value.
- At the first plan after a new engine, a config with equal versions stays. A config with another version loses its values and its status, and it returns to the sample.
- The label of a dropped config also carries. If not, the sample tries the same weak configs again.
- The state also keeps the raw pick values of each pair. A score depends on the reference, and the reference comes from the baseline arm. If a component of that arm changes, the sweep must make each score again from the raw values.

### The audit

A golden read is a sample, so an equal version is not a proof. The rule of the joint bench stays: run a seeded sample of the carried pairs again, and one different pair ends the carry.

- A fixed sample of 300 pairs with 0 differences gives an upper bound of 1.3 % (Wilson, 95 %).
- The sample takes one pair or more for each pack entry and for each router.
- The baseline arm of the first night is a second audit with no cost. It gives the table of this note.

## The cost

The run costs are estimates. They use the mean of the newest epoch: 12,009 minutes for 47,554 values, or 0.25 minutes for each value.

| Part | Where | Size | Run cost |
|---|---|---|---|
| The field `behaviour` and its check | The contract, a new schema of the catalog | Small | None |
| `probeSet` in the catalog | `packing` | Small | None |
| A catalog with fingerprints | `highways` | Medium | See the next row |
| The golden sets and the gate | `packing`, `highways` | Medium | Approximately 4 hours for one read of 35 strategies on 30 inputs, for each release |
| A version for each measure | The contract and the two engines | Medium | Small: no layout runs |
| The new key, the config versions and the reset of a config | The sweep | Large | None |
| The raw pick values in the state | The sweep | Small | Approximately 2 MB more in a state of 1.3 MB |
| The audit | The sweep | Medium | Approximately 1.3 hours for each change |

The large part is the sweep. The race, the sample, the trend and the step between two epochs all read one version of the engines for the full state.

The largest risk is a change that the golden read misses. The old values then mix with the new values, and a map shows a gain that is not real. Today a new epoch excludes this fault. The audit makes the risk small, but it does not remove it.

## The recommendation

Do not build the versions for each strategy at this time. Do these steps in order, and stop when the gain is sufficient:

1. **A carry of a full epoch (done).** The first night of an epoch already compares the baseline arm. If no pair moved and the audit of 300 pairs has no difference, the old epoch goes on under the new engines. If not, a new epoch starts, as today. This step has no golden set and no change in an engine. It covers the 6 changes with no move, if the audit agrees.
2. **The `probeSet` of `packing`, and a catalog of `highways` with fingerprints.** The joint bench uses these fields too, so they have a value without this design.
3. **The versions for each strategy and each measure.** They help only in a release that changes some strategies and not the others.

Step 1 runs on the first night of each new epoch. Start step 3 when step 1 fails on 3 releases in sequence. The audits must also show that most strategies did not change.

At this time there is no pressure: the newest epoch has 18 nights and 150 configs with full reads.
