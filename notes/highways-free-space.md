# Draft: the way through the free cells ends on cells of almost no width

**Title:** `fix(core): the search of a way ends on cells of almost no width`

`freeSpace().way()` can go round for ever. The cost of a step is `along + x - midX[i - 1]`, from left to right. When two middles are almost equal and the cost is large, the rounding of this sum gives a cost under `along`. A state then gets a smaller cost from its own successor. The links of `before` become a ring, and the loop that walks back pushes points until the heap is full.

**How to see it.** The script `packages/joint/scripts/route-loop.ts` of layout-contract has an input of 33 boxes and 1 edge for the router `sections-tree`. With highways 0.24.0 it fills any heap. The numbers of the input are exact: the loop does not start when they have 6 decimals.

**The repair.** The cost of a state is no less than the cost of the state before it. Then no ring is possible: along a ring, each cost is no less than the cost before it, and the last step needs a cost that is smaller.

**The effect on routes.** The change has an effect only where the rounding gave a step under zero. In a sample of 2,902 routes with 9 routers, no route changed. The inputs had 10 to 100 boxes.

**The test.** Route the input of the script in a process with a heap of 256 MB, and expect one route.

**The version:** PATCH, because it is a repair with no change of the API.
