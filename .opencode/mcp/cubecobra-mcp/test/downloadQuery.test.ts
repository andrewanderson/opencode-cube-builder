import assert from "assert";
import { buildDownloadQuery } from "../src/query.js";

// Empty input -> empty string
assert.strictEqual(buildDownloadQuery({}), "", "empty params should yield empty string");

// Single filter param gets URL-encoded
assert.strictEqual(
  buildDownloadQuery({ filter: "cmc<=3" }),
  "?filter=cmc%3C%3D3",
  "filter should be encoded"
);

// boards array joined with commas
assert.strictEqual(
  buildDownloadQuery({ boards: ["mainboard", "maybeboard"] }),
  "?boards=mainboard%2Cmaybeboard",
  "boards should join with commas"
);

// boolean true serializes as 1
assert.strictEqual(buildDownloadQuery({ allBoards: true }), "?allBoards=1");
assert.strictEqual(
  buildDownloadQuery({ allBoards: false }),
  "",
  "false booleans are omitted"
);

// undefined/null/empty-string values are omitted
assert.strictEqual(
  buildDownloadQuery({ filter: undefined, boards: undefined, nosort: false, showother: false }),
  "",
  "undefined values should be omitted"
);

// many params: single ? and &-joined pairs
const q = buildDownloadQuery({
  filter: "cmc<=3",
  boards: ["mainboard", "maybeboard"],
  allBoards: true,
  showother: true,
  nosort: true,
  primary: "Color",
  secondary: "Type",
});
assert.ok(q.startsWith("?"), "should start with ?");
assert.strictEqual(q.split("?").length, 2, "only one ?");
const pairs = q.slice(1).split("&");
assert.deepStrictEqual(
  pairs.sort(),
  [
    "allBoards=1",
    "boards=mainboard%2Cmaybeboard",
    "filter=cmc%3C%3D3",
    "nosort=1",
    "primary=Color",
    "secondary=Type",
    "showother=1",
  ].sort(),
  "all params present, &-joined"
);

console.log("downloadQuery.test.ts passed");
