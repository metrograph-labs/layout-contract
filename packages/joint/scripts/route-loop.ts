// Usage: node scripts/route-loop.ts <router>
// This script runs one router on a small input that has cells of almost no width (`docs/SWEEP.md`, "The memory of a shard").
// The search of a way through the free cells of highways 0.24.0 did not end on this input. Its list of points then filled the heap.
// With highways 0.24.2 and no repair line, `sections` and `sections-tree` each fill the heap.
// A process of its own runs the script, because a test cannot stop a loop in its own process.
import { asRouter, inputGraph, routerStrategies } from "@mark1russell7/highways";
import type { LayoutInput } from "@mark1russell7/layout-contract";

/** Each box: its id, its place and its size. The numbers are exact: with 6 decimals or fewer, the loop does not start. */
const BOXES: readonly (readonly [id: string, x: number, y: number, w: number, h: number])[] = [
  ["b178", 1243.6460000000002, 975.9739999999999, 17.572, 15.314],
  ["b183", 1093.639, 905.2719999999999, 16.885, 15.355],
  ["b187", 1356.0340000000003, 1011.284, 17.54, 15.276],
  ["b192", 1282.1899999999998, 798.937, 17.606, 15.485],
  ["b199", 1281.2180000000003, 975.989, 17.477, 15.293],
  ["b210", 685.7620000000001, 513.908, 17.444, 15.757],
  ["b212", 1319.9309999999998, 834.4289999999999, 16.975, 15.424],
  ["b269", 1281.675, 869.861, 17.893, 15.413],
  ["b271", 1319.049, 940.6529999999999, 17.231, 15.337],
  ["b282", 1169.8099999999997, 513.9079999999999, 17.701, 15.757],
  ["b396", 1093.6109999999999, 975.978, 17.658, 15.313],
  ["b428", 1019.901, 549.6569999999999, 17.248, 15.723],
  ["b431", 1244.5629999999999, 798.9359999999999, 17.627, 15.492],
  ["b523", 159.487, 549.6650000000001, 17.89, 15.706],
  ["b525", 1131.2689999999998, 1011.279, 16.996, 15.285],
  ["b604", 758.3929999999999, 46.197, 17.146, 16.168],
  ["b608", 47.817, 82.362, 17.509, 16.139],
  ["b609", 1356.28, 975.986, 17.21, 15.298],
  ["b632", 870.918, 478.125, 16.976, 15.786],
  ["b633", 1356.847, 905.273, 17.261, 15.372],
  ["b658", 1168.1979999999999, 869.864, 17.811, 15.409],
  ["b671", 1130.82, 869.8679999999999, 16.928, 15.403],
  ["b673", 309.762, 82.363, 16.977, 16.133],
  ["b674", 1205.7990000000002, 975.9850000000002, 17.383, 15.3],
  ["b714", 159.502, 46.212, 17.583, 16.154],
  ["b720", 1394.4419999999998, 905.2719999999999, 17.519, 15.384],
  ["b721", 1093.639, 940.627, 16.881, 15.348],
  ["b728", 1243.6809999999998, 905.27, 17.728, 15.39],
  ["b737", 1318.6950000000004, 975.9899999999999, 17.378, 15.291],
  ["b929", 1168.14, 940.645, 17.659, 15.346],
  ["b932", 1207.5109999999997, 513.9080000000001, 17.461, 15.756],
  ["b942", 1206.6349999999998, 834.4190000000003, 17.794, 15.448],
  ["b946", 1168.4709999999998, 975.991, 17.018, 15.287],
];

const input: LayoutInput = {
  schema: "layout-input/1",
  id: "route-loop",
  set: "route-loop",
  family: "route-loop",
  seed: 1,
  source: "made-up",
  container: {fixed: "none", aspect: 1.376, w: 1423.88, h: 1036.565},
  boxes: BOXES.map(([id, x, y, w, h]) => ({ id, x, y, w, h, margin: 10 })),
  edges: [{ id: "e830", source: "b714", target: "b929" }],
};
const router = process.argv[2] ?? "";
if (!Object.hasOwn(routerStrategies, router)) throw new RangeError(`The argument is the id of a router, not "${router}".`);
const { routes } = asRouter(routerStrategies[router as keyof typeof routerStrategies]!).route(inputGraph(input as unknown as Parameters<typeof inputGraph>[0]));
console.log(JSON.stringify({ routes: routes.length, points: routes.map((r) => r.points.length) }));
