// Zod input schemas for the newer documented-API tools. Kept out of server.ts
// so tests can import them without triggering the stdio server connection.
import { z } from "zod";

export const draftbotPredictSchema = z.object({
  pack: z.array(z.string()).describe("Oracle IDs of the cards in the pack"),
  picks: z.array(z.string()).describe("Oracle IDs of the cards picked so far"),
});

export const draftbotBatchPredictSchema = z.object({
  inputs: z
    .array(
      z.object({
        pack: z.array(z.string()),
        picks: z.array(z.string()),
      })
    )
    .max(20, "batchpredict accepts at most 20 inputs"),
});

export const cubeSuggestedAddsSchema = z.object({
  cubeId: z.string().optional(),
  filterText: z.string().optional(),
  printingPreference: z.string().optional(),
  skip: z.number().int().optional(),
  limit: z.number().int().optional(),
});

export const cubeSuggestedCutsSchema = z.object({
  cubeId: z.string().optional(),
  filterText: z.string().optional(),
  printingPreference: z.string().optional(),
});

export const deckbuildPoolSchema = z.object({
  pool: z.array(z.string()),
  basics: z.array(z.string()),
  maxSpells: z.number().int().optional(),
  maxLands: z.number().int().optional(),
});

export const calculateBasicsSchema = z.object({
  mainboard: z.array(z.string()),
  basics: z.array(z.string()),
});

export const getCombosSchema = z.object({
  oracles: z.array(z.string()),
});

export const getDeckListSchema = z.object({
  deckId: z.string(),
  seat: z.number().int().min(0).optional(),
  format: z
    .enum(["txt", "arena", "mtgo", "xmage", "forge", "cockatrice", "topdecked"])
    .optional(),
});

export const getCubeHistorySchema = z.object({
  cubeId: z.string().optional(),
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().optional(),
  includeChanges: z.boolean().optional(),
});

export const getChangelogEntrySchema = z.object({
  cubeId: z.string().optional(),
  changelogId: z.string(),
});
