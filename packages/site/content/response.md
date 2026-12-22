Choose a measure of the joint benchmark and vary one or two dimensions of the inputs. The page shows the measured points, a fit through them, and the error of that fit on held-out inputs.

- A **point** is one record: one packer with one router on one input.
- The inputs are a survey and not a full grid. Some held values have no measured point, and then the page shows only the fit.
- The **fit** is a ridge fit over stated terms. The terms are each dimension alone, the count of boxes with each arm, and the pairs of a packer and a router.
- The **held-out error** comes from whole input specs that the fit did not see. A fit that is no better than the plain mean draws no curve, only the points.
- **Crossings** alone do not rank two routers. A router that puts edges on shared segments hides crossings.
- The **time** comes from shared CI runners, so a small difference of time is noise.
