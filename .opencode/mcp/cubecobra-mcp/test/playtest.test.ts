import assert from "assert";
import { playtestRequestBody, looksLikeHtml } from "../src/playtest.js";

// Body sent to playtestdata is exactly { lastKey } (or {}), nothing else.
assert.deepStrictEqual(playtestRequestBody(undefined), {});
assert.deepStrictEqual(playtestRequestBody(null), { lastKey: null });
assert.deepStrictEqual(playtestRequestBody("abc"), { lastKey: "abc" });

// JSON body serialization is exactly the object, so no stray keys can leak.
assert.strictEqual(JSON.stringify(playtestRequestBody("k")), '{"lastKey":"k"}');
assert.strictEqual(JSON.stringify(playtestRequestBody(null)), '{"lastKey":null}');
assert.strictEqual(JSON.stringify(playtestRequestBody(undefined)), "{}");

// HTML pages are detected so p1p1 can refuse to scrape them.
assert.strictEqual(looksLikeHtml("<!DOCTYPE html><html>"), true);
assert.strictEqual(looksLikeHtml("<html lang=\"en\">"), true);
assert.strictEqual(looksLikeHtml('{"success":"true"}'), false);
assert.strictEqual(looksLikeHtml(""), false);

console.log("playtest.test.ts passed");
