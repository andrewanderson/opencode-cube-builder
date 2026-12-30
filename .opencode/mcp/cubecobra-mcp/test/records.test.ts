import { readFileSync } from "fs";
import assert from "assert";
import {
  aggregateCardStats,
  normalizeExportRecord,
  normalizeExport,
  recordDataEnvelope,
  recordDecksEnvelope,
} from "../src/records.js";

const fixture = JSON.parse(
  readFileSync("fixtures/records-export-sample.json", "utf-8")
);

// Expected values computed directly from the fixture file contents:
// rec0 JaySherman games/wins 7/6; rec1 Melody 7/1; rec1 TheMonkeyMechanic 9/4;
// rec2 JaySherman 7/6.
const records = fixture.records.map(normalizeExportRecord) as ReturnType<
  typeof normalizeExportRecord
>[];

assert.strictEqual(records.length, 3);
assert.ok(records[0]);
assert.strictEqual(records[0].players.length, 5, "rec0 player count");
assert.strictEqual(records[0].seats.length, 5, "rec0 seat count");
const jay0 = records[0].seats.find((s) => s.name === "JaySherman");
assert.ok(jay0, "JaySherman seat exists");
assert.strictEqual(jay0.mainboard[0], "Nested Shambler", "deck mapped by player name");

const stats = aggregateCardStats(records);
const byName = new Map(stats.map((s) => [s.name, s]));

const nested = byName.get("Nested Shambler");
assert.ok(nested);
assert.strictEqual(nested!.games, 7, "Nested Shambler games = JaySherman's 7");
assert.strictEqual(nested!.wins, 6, "Nested Shambler wins = 6");
assert.strictEqual(nested!.timesInMain, 1);

const familiar = byName.get("Filigree Familiar");
assert.ok(familiar);
assert.strictEqual(familiar!.games, 14, "Filigree Familiar: rec0 + rec2 JaySherman");
assert.strictEqual(familiar!.wins, 12);
assert.strictEqual(familiar!.timesInMain, 2);

const mystic = byName.get("Elvish Mystic");
assert.ok(mystic);
assert.strictEqual(mystic!.games, 7);
assert.strictEqual(mystic!.wins, 1, "Melody went 1-6");

const cloudkin = byName.get("Cloudkin Seer");
assert.ok(cloudkin);
assert.strictEqual(cloudkin!.games, 16, "rec2 JaySherman 7 + rec1 MonkeyMechanic 9");
assert.strictEqual(cloudkin!.wins, 10);

// Sorted by games desc, then name asc
for (let i = 1; i < stats.length; i++) {
  const prev = stats[i - 1]!;
  const cur = stats[i]!;
  assert.ok(
    prev.games > cur.games ||
      (prev.games === cur.games && prev.name.localeCompare(cur.name) <= 0),
    "stats sorted by games desc then name"
  );
}

// since filter: keep only records dated on/after 2023-01-01 (rec2 only)
const sinceTs = Date.parse("2023-01-01");
const filtered = records.filter((r) => r.date >= sinceTs);
assert.strictEqual(filtered.length, 1, "since filter keeps July 2023 record");
const filteredStats = aggregateCardStats(filtered);
const familiarAfter = filteredStats.find((s) => s.name === "Filigree Familiar");
assert.ok(familiarAfter);
assert.strictEqual(familiarAfter!.games, 7, "only rec2 contributes after filter");

// aggregateCardStats itself accepts a since parameter
const viaParam = aggregateCardStats(records, sinceTs);
const viaParamFamiliar = viaParam.find((s) => s.name === "Filigree Familiar");
assert.ok(viaParamFamiliar);
assert.strictEqual(viaParamFamiliar!.games, 7, "since param filters inside the aggregate");

// Envelopes preserve the pre-redesign outer shapes
const envelopeFixture = records[0]!;
const dataEnvelope = recordDataEnvelope(envelopeFixture);
assert.ok(dataEnvelope.data && dataEnvelope.data.record, "get_record_data wraps in data");
assert.strictEqual(dataEnvelope.data.record.id, envelopeFixture.id);
assert.ok(Array.isArray(dataEnvelope.data.record.matches), "matches present in data envelope");

const decksEnvelope = recordDecksEnvelope(envelopeFixture);
assert.ok(decksEnvelope.record, "get_record_decks keeps record at top level");
assert.strictEqual(decksEnvelope.draft!.id, null, "draft id nulled (export has none)");
assert.strictEqual(decksEnvelope.draft!.seats.length, envelopeFixture.seats.length);
assert.strictEqual(decksEnvelope.draft!.seats[0]!.mainboard[0], "Nested Shambler");

console.log("records.test.ts passed");
