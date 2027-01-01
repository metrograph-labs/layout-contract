import { SIDES, marginSides, type Margin, type Region, type Side } from "@mark1russell7/layout-geometry/plane";
import type { LayoutBox, Port, Resize } from "./input.ts";

/*
 * The turn: 90 degrees clockwise, with the y axis down. The turned box has `w` and `h` swapped,
 * and its top-left corner stays at the position of the box. A point (px, py) of a box of height h
 * goes to (h - py, px). Thus the top-left corner goes to the top-right corner, and each side moves
 * one step clockwise: top to right, right to bottom, bottom to left, left to top.
 */

/** This function gives the side after a turn of 90 degrees clockwise. */
export function turnSide(side: Side): Side {
  return SIDES[(SIDES.indexOf(side) + 1) % 4]!;
}

/** This function gives a point of a box of height `h` after the turn. */
export function turnPoint(x: number, y: number, h: number): [number, number] {
  return [h - y, x];
}

/**
 * This function gives a port of a box of height `h` after the turn. Each value of the port turns, also a port with only `x` or only `y`.
 * The start of a side is its top end or its left end. Thus `left` goes to `top` and `right` goes to `bottom` with `along` changed to `1 - along`.
 * `top` goes to `right` and `bottom` goes to `left` with the same `along`.
 */
export function turnPort(port: Port, h: number): Port {
  const { side, x, y, along, ...rest } = port;
  const flips = side === "left" || side === "right";
  return {
    ...rest,
    ...(side === undefined ? {} : { side: turnSide(side) }),
    ...(y === undefined ? {} : { x: h - y }),
    ...(x === undefined ? {} : { y: x }),
    ...(along === undefined ? {} : { along: flips ? 1 - along : along }),
  };
}

/** This function gives a margin after the turn: the value of each side moves one side clockwise. */
export function turnMargin(margin: Margin): Margin {
  if (typeof margin === "number") return margin;
  const m = marginSides(margin);
  return { top: m.left, right: m.top, bottom: m.right, left: m.bottom };
}

/** This function gives the bounds of a resize after the turn: the bounds of the width and of the height change places. */
export function turnResize(resize: Resize): Resize {
  const { minW, maxW, minH, maxH, ...rest } = resize;
  return {
    ...rest,
    ...(minH === undefined ? {} : { minW: minH }),
    ...(maxH === undefined ? {} : { maxW: maxH }),
    ...(minW === undefined ? {} : { minH: minW }),
    ...(maxW === undefined ? {} : { maxH: maxW }),
  };
}

/** This function gives a region relative to the origin of a box of height `h` after the turn. */
export function turnRegion(region: Region, h: number): Region {
  switch (region.kind) {
    case "rect":
      return { kind: "rect", x: h - region.y - region.h, y: region.x, w: region.h, h: region.w };
    case "circle":
      return { ...region, cx: h - region.cy, cy: region.cx };
    case "ellipse":
      return { kind: "ellipse", cx: h - region.cy, cy: region.cx, rx: region.ry, ry: region.rx };
    case "polygon": {
      const turn = (ring: readonly (readonly [number, number])[]): [number, number][] => ring.map(([x, y]) => turnPoint(x, y, h));
      return region.holes === undefined
        ? { kind: "polygon", points: turn(region.points) }
        : { kind: "polygon", points: turn(region.points), holes: region.holes.map(turn) };
    }
  }
}

/** This function gives a box after the turn: the size, the ports, the margin, the orbit, the shape and the bounds of a resize turn. The position stays. */
export function turnBox(box: LayoutBox): LayoutBox {
  return {
    ...box,
    w: box.h,
    h: box.w,
    ...(box.ports === undefined ? {} : { ports: box.ports.map((p) => turnPort(p, box.h)) }),
    ...(box.margin === undefined ? {} : { margin: turnMargin(box.margin) }),
    ...(box.orbit === undefined ? {} : { orbit: turnMargin(box.orbit) }),
    ...(box.shape === undefined ? {} : { shape: turnRegion(box.shape, box.h) }),
    ...(box.resize === undefined ? {} : { resize: turnResize(box.resize) }),
  };
}
