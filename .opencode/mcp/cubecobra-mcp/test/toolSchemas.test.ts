import assert from "assert";
import { draftbotBatchPredictSchema, getDeckListSchema } from "../src/schemas.js";

// batchpredict caps at 20 inputs
assert.strictEqual(draftbotBatchPredictSchema.safeParse({ inputs: [] }).success, true);
const twenty = Array.from({ length: 20 }, () => ({ pack: [], picks: [] }));
assert.strictEqual(draftbotBatchPredictSchema.safeParse({ inputs: twenty }).success, true);
const twentyOne = Array.from({ length: 21 }, () => ({ pack: [], picks: [] }));
const overParse = draftbotBatchPredictSchema.safeParse({ inputs: twentyOne });
assert.strictEqual(overParse.success, false, "21 inputs must be rejected");

// deck download format enum members
for (const format of ["txt", "arena", "mtgo", "xmage", "forge", "cockatrice", "topdecked"]) {
  assert.strictEqual(
    getDeckListSchema.safeParse({ deckId: "abc", format }).success,
    true,
    `${format} is a valid deck format`
  );
}
assert.strictEqual(
  getDeckListSchema.safeParse({ deckId: "abc", format: "pdf" }).success,
  false,
  "unknown formats rejected"
);
// seat is 0-based, no negative seats
assert.strictEqual(
  getDeckListSchema.safeParse({ deckId: "abc", seat: -1 }).success,
  false,
  "negative seat rejected"
);

console.log("toolSchemas.test.ts passed");
