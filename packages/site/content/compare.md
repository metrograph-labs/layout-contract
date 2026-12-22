Pick one input. The page packs it with each packer, then routes the packed boxes with each router. Each card shows one pair, best first.

- A **pair** is one packer of `packing` and one router of `highways`.
- A **joint pair** packs, routes, then packs again with more space where the routes are crowded. Its tag names its variant, for example `lanes-sides`.
- A **hard break** is a broken rule that a layout must keep, for example two boxes that overlap.
- The **hard count** of a pair adds its hard breaks and its routes that are more than 1.25 times as long as a straight line.
- The **floor** is the lowest hard count of all the pairs on this input. A pair with a higher hard count **misses** the floor.
- The **score** is `joint.fill` of a pair that reaches the floor, else 0. `joint.fill` is the share of the area of the layout that the boxes fill.
- **pass-through** counts the routes that go through a box. The rule `route.no-pass-through` of `highways` finds them.
- **Crossings** has three numbers. The first counts the lines that cross in the drawing. The second counts the crossings between pairs of routes. The third is the most routes on one piece of a line.
- Routes on one line do not cross in the drawing. So a router that puts its routes on top of each other has a low first number. Compare such routers on the three numbers together.
- The **edge key** of an input groups its edges. `none` gives no groups. `random` gives each target box a random group. `cluster` gives each cluster of boxes a group. Some routers share a line only inside one group.
- **Overflow** counts the boxes that do not fit, and the edges that the router does not get because of them.

The first order is the order of the benchmark: the fewest misses, then the highest score. **Best by** changes the objective, and the cards of the finished pairs move at once, with no new run. Each objective puts the pairs with fewer hard breaks first. A link keeps the objective and the spacing.

**Which layout is the neatest?** shows the best layout of each definition of neat. The definitions are the least drawn line, the fewest crossings, and the lines most clear of the boxes. The three can name different layouts. **Pressed box** gives the rank of the same layout when you press one box and only its lines light up.

**Which layout is better?** shows two drawings and asks for the better one. Your choices give the weights of the objective **Yours**, each with its 95% interval. A question compares two measures that pull in different directions, so each choice tells something.


Your browser does all the work in a background thread, so the page stays responsive.
