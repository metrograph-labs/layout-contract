// This script writes `strategy-catalog.json` of this package: `node scripts/write-catalog.ts`. A test compares the file with the catalog.
import { writeFileSync } from "node:fs";
import { writeStrategyCatalog } from "@mark1russell7/layout-contract";
import { JOINT_CATALOG_VERSION, jointCatalog } from "../src/strategy-catalog.ts";

writeFileSync(new URL("../strategy-catalog.json", import.meta.url), writeStrategyCatalog(jointCatalog, JOINT_CATALOG_VERSION));
