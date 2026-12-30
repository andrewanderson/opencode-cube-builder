import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  analyzeStructureCsv,
  analyzeStructureFromCube,
  parseCsvRows,
} from "./analyze.js";
import { buildDownloadQuery, type DownloadParams } from "./query.js";
import {
  aggregateCardStats,
  normalizeExport,
  recordDataEnvelope,
  recordDecksEnvelope,
  type ExportRecord,
  type NormalizedRecord,
} from "./records.js";
import { looksLikeHtml, playtestRequestBody } from "./playtest.js";
import {
  calculateBasicsSchema,
  cubeSuggestedAddsSchema,
  cubeSuggestedCutsSchema,
  deckbuildPoolSchema,
  draftbotBatchPredictSchema,
  draftbotPredictSchema,
  getChangelogEntrySchema,
  getCombosSchema,
  getCubeHistorySchema,
  getDeckListSchema,
} from "./schemas.js";

const parseDate = (value?: string): number | undefined => {
  if (!value) return undefined;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : undefined;
};

const DOWNLOAD_PARAMS_SCHEMA = {
  date: z.string().optional(),
  changelog: z.string().optional(),
  filter: z.string().optional(),
  boards: z.array(z.string()).optional(),
  allBoards: z.boolean().optional(),
  showother: z.boolean().optional(),
  nosort: z.boolean().optional(),
  primary: z.string().optional(),
  secondary: z.string().optional(),
  tertiary: z.string().optional(),
  quaternary: z.string().optional(),
} as const;

// Minimal fetch type helpers for Node without DOM lib
type HeadersInit =
  | Record<string, string>
  | Array<[string, string]>
  | { forEach?: (cb: (value: string, key: string) => void) => void };
type RequestInit = {
  method?: string;
  headers?: HeadersInit;
  body?: string | null;
};

const server = new McpServer({
  name: "cubecobra-mcp",
  version: "0.1.0",
});

const CUBECOBRA_BASE_URL =
  process.env.CUBECOBRA_BASE_URL?.replace(/\/$/, "") ?? "https://cubecobra.com";
const DEFAULT_CUBE_SHORT_ID = process.env.DEFAULT_CUBE_SHORT_ID;
const DEFAULT_CUBE_ID = process.env.DEFAULT_CUBE_ID;
const DEFAULT_RECORD_ID = process.env.DEFAULT_RECORD_ID;

const ensureBaseUrl = (path: string): string => {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${CUBECOBRA_BASE_URL}${normalizedPath}`;
};

const normalizeHeaders = (headers?: HeadersInit): Record<string, string> => {
  const result: Record<string, string> = {};
  if (!headers) return result;
  if (Array.isArray(headers)) {
    for (const [k, v] of headers) {
      result[k] = v;
    }
    return result;
  }
  if (typeof headers === "object") {
    // Might be Headers-like
    // @ts-ignore
    if (typeof headers.forEach === "function") {
      // @ts-ignore
      headers.forEach((v: string, k: string) => {
        result[k] = v;
      });
      return result;
    }
    return { ...(headers as Record<string, string>) };
  }
  return result;
};

const resolveShortId = (shortId?: string): string => {
  if (shortId && shortId.trim().length > 0) return shortId.trim();
  if (DEFAULT_CUBE_SHORT_ID) return DEFAULT_CUBE_SHORT_ID;
  throw new Error(
    "shortId is required (provide input or set DEFAULT_CUBE_SHORT_ID)"
  );
};

const resolveCubeId = (cubeId?: string): string => {
  if (cubeId && cubeId.trim().length > 0) return cubeId.trim();
  if (DEFAULT_CUBE_ID) return DEFAULT_CUBE_ID;
  throw new Error("cubeId is required (provide input or set DEFAULT_CUBE_ID)");
};

const resolveRecordId = (recordId?: string): string => {
  if (recordId && recordId.trim().length > 0) return recordId.trim();
  if (DEFAULT_RECORD_ID) return DEFAULT_RECORD_ID;
  throw new Error(
    "recordId is required (provide input or set DEFAULT_RECORD_ID)"
  );
};

const fetchText = async (path: string, init?: RequestInit): Promise<string> => {
  const url = ensureBaseUrl(path);
  // No auth headers by design: CubeCobra's CSRF guard permits unauthenticated
  // non-browser clients, and riding the user's session cookie without browser
  // provenance headers is exactly what gets requests blocked (403).
  const mergedHeaders: Record<string, string> = normalizeHeaders(init?.headers);
  const response = await fetch(url, { ...init, headers: mergedHeaders });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `Request failed (${response.status}): ${body || response.statusText}`
    );
  }
  return response.text();
};

const fetchJson = async <T = unknown>(
  path: string,
  init?: RequestInit
): Promise<T> => {
  const text = await fetchText(path, init);
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new Error(
      `Failed to parse JSON response: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
};

server.registerTool(
  "hello",
  {
    description: "Simple connectivity check",
    inputSchema: z.object({ name: z.string() }),
  },
  async ({ name }) => ({
    content: [{ type: "text", text: `Hello, ${name}!` }],
  })
);

server.registerTool(
  "get_cube_list",
  {
    description:
      "Fetch a cube list from CubeCobra as an array of card names. Optional date/changelog fetch a historical snapshot.",
    inputSchema: z.object({
      shortId: z.string().optional(),
      date: z.string().optional(),
      changelog: z.string().optional(),
    }),
  },
  async ({ shortId, date, changelog }) => {
    const resolvedShortId = resolveShortId(shortId);
    const query = buildDownloadQuery({ date, changelog });
    const url = `${CUBECOBRA_BASE_URL}/cube/api/cubelist/${encodeURIComponent(
      resolvedShortId
    )}${query}`;

    let responseText: string;
    try {
      const response = await fetch(url);
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(
          `CubeCobra request failed (${response.status}): ${
            body || response.statusText
          }`
        );
      }
      responseText = await response.text();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Failed to fetch cube list: ${message}` },
        ],
      };
    }

    const cards = responseText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ cards }, null, 2),
        },
      ],
    };
  }
);

server.registerTool(
  "get_cube_csv_export",
  {
    description:
      "Fetch cube CSV export and return parsed rows. Supports documented shared download params: filter (CubeCobra filter syntax), boards, allBoards, showother, nosort, primary/secondary/tertiary/quaternary sort columns.",
    inputSchema: z.object({
      shortId: z.string().optional(),
      ...DOWNLOAD_PARAMS_SCHEMA,
    }),
  },
  async ({ shortId, ...downloadParams }) => {
    try {
      const resolvedShortId = resolveShortId(shortId);
      const csvText = await fetchText(
        `/cube/download/csv/${encodeURIComponent(resolvedShortId)}${buildDownloadQuery(downloadParams as DownloadParams)}`
      );
      const rows = parseCsvRows(csvText);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ rows }, null, 2),
          },
        ],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Failed to fetch cube CSV: ${message}` },
        ],
      };
    }
  }
);

server.registerTool(
  "get_cube_json",
  {
    description:
      "Fetch cube JSON (cards + metadata). Optional date/changelog for historical snapshots, metadataOnly to skip card bodies.",
    inputSchema: z.object({
      shortId: z.string().optional(),
      date: z.string().optional(),
      changelog: z.string().optional(),
      metadataOnly: z.boolean().optional(),
    }),
  },
  async ({ shortId, date, changelog, metadataOnly }) => {
    try {
      const resolvedShortId = resolveShortId(shortId);
      const data = await fetchJson(
        `/cube/api/cubeJSON/${encodeURIComponent(resolvedShortId)}${buildDownloadQuery(
          { date, changelog, metadataOnly }
        )}`
      );
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Failed to fetch cube JSON: ${message}` },
        ],
      };
    }
  }
);

const CARD_BOARDS = ["mainboard", "maybeboard", "basics"] as const;
type CardBoard = (typeof CARD_BOARDS)[number];

const CARD_FIELDS = [
  "name",
  "type",
  "cmc",
  "colors",
  "color_identity",
  "rarity",
  "scryfall_uri",
  "oracle_text",
  "tags",
  "status",
  "set",
  "image_small",
] as const;
type CardField = (typeof CARD_FIELDS)[number];

const CARD_FIELD_SOURCES: Record<
  CardField,
  (card: any) => unknown
> = {
  name: (card) => card.name ?? card.details?.name ?? null,
  type: (card) => card.details?.type ?? card.type_line ?? null,
  cmc: (card) => card.details?.cmc ?? card.cmc ?? null,
  colors: (card) => card.details?.colors ?? card.colors ?? null,
  color_identity: (card) => card.details?.color_identity ?? null,
  rarity: (card) => card.details?.rarity ?? card.rarity ?? null,
  scryfall_uri: (card) => card.details?.scryfall_uri ?? null,
  oracle_text: (card) => card.details?.oracle_text ?? null,
  tags: (card) => card.tags ?? [],
  status: (card) => card.status ?? null,
  set: (card) => card.details?.set ?? null,
  image_small: (card) => card.details?.image_small ?? null,
};

const DEFAULT_CARD_FIELDS: CardField[] = [
  "name",
  "type",
  "cmc",
  "colors",
  "color_identity",
  "rarity",
  "scryfall_uri",
];

const stripCard = (
  card: any,
  fields: CardField[]
): Record<string, unknown> => {
  const row: Record<string, unknown> = {};
  for (const field of fields) {
    const value = CARD_FIELD_SOURCES[field]?.(card);
    if (value !== undefined && value !== null) row[field] = value;
  }
  return row;
};

server.registerTool(
  "get_cube_board",
  {
    description:
      "Fetch a board (mainboard/maybeboard/basics) from a cube as compact stripped card rows. Use instead of get_cube_json for per-card work to keep payloads small. Default fields: name, type, cmc, colors, color_identity, rarity, scryfall_uri. Add 'oracle_text' for rules text.",
    inputSchema: z.object({
      shortId: z.string().optional(),
      board: z.enum(CARD_BOARDS).optional(),
      fields: z.array(z.enum(CARD_FIELDS)).optional(),
      limit: z.number().optional(),
    }),
  },
  async ({ shortId, board, fields, limit }) => {
    try {
      const resolvedShortId = resolveShortId(shortId);
      const resolvedBoard: CardBoard = board ?? "mainboard";
      const resolvedFields: CardField[] = fields ?? DEFAULT_CARD_FIELDS;
      const data = await fetchJson<{
        name?: string;
        cardCount?: number;
        cards?: Record<string, unknown[]>;
      }>(`/cube/api/cubeJSON/${encodeURIComponent(resolvedShortId)}`);
      const cards = data?.cards?.[resolvedBoard] ?? [];
      const stripped = cards.map((card) => stripCard(card, resolvedFields));
      const limited =
        limit && limit > 0 ? stripped.slice(0, limit) : stripped;
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                cube: {
                  shortId: resolvedShortId,
                  name: data?.name ?? null,
                  cardCount: data?.cardCount ?? null,
                },
                board: resolvedBoard,
                count: limited.length,
                cards: limited,
              },
              null,
              2
            ),
          },
        ],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Failed to fetch cube board: ${message}` },
        ],
      };
    }
  }
);

server.registerTool(
  "get_cube_metadata",
  {
    description: "Fetch cube metadata (no cards)",
    inputSchema: z.object({ shortId: z.string().optional() }),
  },
  async ({ shortId }) => {
    try {
      const resolvedShortId = resolveShortId(shortId);
      // CubeCobra POST /cubemetadata rejects cross-origin requests; fall back to cubeJSON
      const data = await fetchJson<Record<string, unknown>>(
        `/cube/api/cubeJSON/${encodeURIComponent(resolvedShortId)}`
      );
      const { cards, ...metadata } = data ?? {};
      return {
        content: [{ type: "text", text: JSON.stringify(metadata, null, 2) }],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Failed to fetch cube metadata: ${message}` },
        ],
      };
    }
  }
);

server.registerTool(
  "get_cube_plaintext",
  {
    description:
      "Fetch board-labeled plaintext export. Supports documented shared download params: filter (CubeCobra filter syntax), boards, allBoards, showother, nosort, primary/secondary/tertiary/quaternary sort columns.",
    inputSchema: z.object({
      shortId: z.string().optional(),
      ...DOWNLOAD_PARAMS_SCHEMA,
    }),
  },
  async ({ shortId, ...downloadParams }) => {
    try {
      const resolvedShortId = resolveShortId(shortId);
      const text = await fetchText(
        `/cube/download/plaintext/${encodeURIComponent(resolvedShortId)}${buildDownloadQuery(downloadParams as DownloadParams)}`
      );
      return { content: [{ type: "text", text }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Failed to fetch cube plaintext: ${message}` },
        ],
      };
    }
  }
);

server.registerTool(
  "analyze_cube_structure",
  {
    description:
      "Compute cube structure (color, types, CMC curve, tags) from cube JSON using overrides (colors array)",
    inputSchema: z.object({ shortId: z.string().optional() }),
  },
  async ({ shortId }) => {
    try {
      const resolvedShortId = resolveShortId(shortId);
      const data = await fetchJson(
        `/cube/api/cubeJSON/${encodeURIComponent(resolvedShortId)}`
      );
      const stats = analyzeStructureFromCube(data);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                cube: {
                  shortId: resolvedShortId,
                  name: (data as any)?.name ?? null,
                },
                summary: stats,
              },
              null,
              2
            ),
          },
        ],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [{ type: "text", text: `Failed to analyze cube: ${message}` }],
      };
    }
  }
);

server.registerTool(
  "compute_card_stats_for_cube",
  {
    description:
      "Aggregate per-card games/wins and maindeck counts from a cube's public records (GET /cube/records/export). Works for public cubes with logged playtest records; no auth needed.",
    inputSchema: z.object({
      cubeId: z.string().optional(),
      minGames: z.number().optional(),
      since: z.string().optional(), // ISO date
    }),
  },
  async ({ cubeId, minGames, since }) => {
    try {
      const resolvedCubeId = resolveCubeId(cubeId);
      const sinceTs = since ? parseDate(since) : undefined;
      const payload = await fetchJson<unknown>(
        `/cube/records/export/${encodeURIComponent(resolvedCubeId)}`
      );
      const records = normalizeExport(payload as { records?: ExportRecord[] });
      let stats = aggregateCardStats(records, sinceTs);
      if (minGames && minGames > 0) {
        stats = stats.filter((s) => s.games >= minGames);
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              { cubeId: resolvedCubeId, recordCount: records.length, cards: stats },
              null,
              2
            ),
          },
        ],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Failed to compute card stats: ${message}` },
        ],
      };
    }
  }
);

const fetchExportRecords = async (
  cubeIdInput: string | undefined,
  recordId?: string
): Promise<{ cubeId: string; records: NormalizedRecord[] }> => {
  const resolvedCubeId = resolveCubeId(cubeIdInput);
  const recordQuery = recordId
    ? `?record=${encodeURIComponent(resolveRecordId(recordId))}`
    : "";
  const payload = await fetchJson<unknown>(
    `/cube/records/export/${encodeURIComponent(resolvedCubeId)}${recordQuery}`
  );
  return {
    cubeId: resolvedCubeId,
    records: normalizeExport(payload as { records?: ExportRecord[] }),
  };
};

const requireRecordId = (recordId?: string): string => {
  if (recordId && recordId.trim().length > 0) return recordId.trim();
  if (DEFAULT_RECORD_ID) return DEFAULT_RECORD_ID;
  throw new Error(
    "recordId is required (provide input or set DEFAULT_RECORD_ID)"
  );
};

const requireCubeIdForRecord = (cubeId?: string): string => {
  if (cubeId && cubeId.trim().length > 0) return cubeId.trim();
  if (DEFAULT_CUBE_ID) return DEFAULT_CUBE_ID;
  throw new Error(
    "cubeId is required for record lookups (records are fetched via the cube's export; provide cubeId or set DEFAULT_CUBE_ID)"
  );
};

server.registerTool(
  "get_record_data",
  {
    description:
      "Fetch one cube record (players, match results, trophy) from the public records export. Needs cubeId (records are stored per cube); recordId may be omitted to fall back to DEFAULT_RECORD_ID.",
    inputSchema: z.object({
      cubeId: z.string().optional(),
      recordId: z.string().optional(),
    }),
  },
  async ({ cubeId, recordId }) => {
    try {
      const resolvedCubeId = requireCubeIdForRecord(cubeId);
      const resolvedRecordId = requireRecordId(recordId);
      const { records } = await fetchExportRecords(resolvedCubeId, resolvedRecordId);
      const rec = records[0];
      if (!rec) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Record ${resolvedRecordId} not found in export for cube ${resolvedCubeId}.`,
            },
          ],
        };
      }
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(recordDataEnvelope(rec), null, 2),
          },
        ],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Failed to fetch record data: ${message}` },
        ],
      };
    }
  }
);

server.registerTool(
  "get_record_decks",
  {
    description:
      "Fetch one cube record's per-player decks (mainboard/sideboard card names) plus match info from the public records export. Needs cubeId; recordId may be omitted to fall back to DEFAULT_RECORD_ID.",
    inputSchema: z.object({
      cubeId: z.string().optional(),
      recordId: z.string().optional(),
    }),
  },
  async ({ cubeId, recordId }) => {
    try {
      const resolvedCubeId = requireCubeIdForRecord(cubeId);
      const resolvedRecordId = requireRecordId(recordId);
      const { records } = await fetchExportRecords(resolvedCubeId, resolvedRecordId);
      const rec = records[0];
      if (!rec) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Record ${resolvedRecordId} not found in export for cube ${resolvedCubeId}.`,
            },
          ],
        };
      }
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(recordDecksEnvelope(rec), null, 2),
          },
        ],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Failed to fetch record decks: ${message}` },
        ],
      };
    }
  }
);

server.registerTool(
  "search_cubes",
  {
    description: "Search CubeCobra for cubes (public)",
    inputSchema: z.object({
      query: z.string(),
      order: z.enum(["pop", "alpha", "cards", "date"]).optional(),
      ascending: z.boolean().optional(),
      lastKey: z.string().optional(),
    }),
  },
  async ({ query, order, ascending, lastKey }) => {
    try {
      const data = await fetchJson<{
        success?: string;
        cubes?: unknown[];
        lastKey?: unknown;
        error?: string;
      }>("/search/getmoresearchitems", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          query,
          order: order ?? "pop",
          ascending: ascending ? "true" : "false",
          lastKey: lastKey ?? null,
        }),
      });
      if (data?.error) {
        return {
          isError: true,
          content: [
            { type: "text", text: `CubeCobra search error: ${data.error}` },
          ],
        };
      }
      const cubes = Array.isArray(data?.cubes) ? data.cubes : [];
      const results = cubes.map((c: any) => ({
        id: c.id,
        shortId: c.shortId,
        name: c.name,
        owner: c.owner?.username,
        cardCount: c.cardCount,
        categoryOverride: c.categoryOverride ?? undefined,
      }));
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              { results, lastKey: data?.lastKey ?? null },
              null,
              2
            ),
          },
        ],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [{ type: "text", text: `Failed to search cubes: ${message}` }],
      };
    }
  }
);

server.registerTool(
  "draftbot_predict",
  {
    description:
      "CubeCobra draftbot pick prediction for one pack (POST /api/draftbots/predict). Inputs are oracle IDs: callers resolve card names to oracle IDs themselves (e.g. via Scryfall).",
    inputSchema: draftbotPredictSchema,
  },
  async ({ pack, picks }) => {
    try {
      const data = await fetchJson<unknown>("/api/draftbots/predict/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pack, picks }),
      });
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [{ type: "text", text: `Draftbot predict failed: ${message}` }],
      };
    }
  }
);

server.registerTool(
  "draftbot_batchpredict",
  {
    description:
      "Batch draftbot pick predictions, at most 20 {pack, picks} inputs per call (POST /api/draftbots/batchpredict). Inputs are oracle IDs.",
    inputSchema: draftbotBatchPredictSchema,
  },
  async ({ inputs }) => {
    try {
      const data = await fetchJson<unknown>("/api/draftbots/batchpredict/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inputs }),
      });
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Draftbot batchpredict failed: ${message}` },
        ],
      };
    }
  }
);

server.registerTool(
  "cube_suggested_adds",
  {
    description:
      "CubeCobra draftbot's suggested cards to ADD to a cube (POST /cube/api/adds). Returns card IDs plus hasMoreAdds.",
    inputSchema: cubeSuggestedAddsSchema,
  },
  async ({ cubeId, filterText, printingPreference, skip, limit }) => {
    try {
      const resolvedCubeId = resolveCubeId(cubeId);
      const data = await fetchJson<unknown>("/cube/api/adds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cubeID: resolvedCubeId,
          filterText,
          printingPreference,
          skip,
          limit,
        }),
      });
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Suggested adds failed: ${message}` },
        ],
      };
    }
  }
);

server.registerTool(
  "cube_suggested_cuts",
  {
    description:
      "CubeCobra draftbot's suggested cards to CUT from a cube (POST /cube/api/cuts).",
    inputSchema: cubeSuggestedCutsSchema,
  },
  async ({ cubeId, filterText, printingPreference }) => {
    try {
      const resolvedCubeId = resolveCubeId(cubeId);
      const data = await fetchJson<unknown>("/cube/api/cuts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cubeID: resolvedCubeId,
          filterText,
          printingPreference,
        }),
      });
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Suggested cuts failed: ${message}` },
        ],
      };
    }
  }
);

server.registerTool(
  "deckbuild_pool",
  {
    description:
      "CubeCobra draftbot deckbuild simulation from a card pool (POST /cube/api/deckbuild). Inputs are oracle IDs.",
    inputSchema: deckbuildPoolSchema,
  },
  async ({ pool, basics, maxSpells, maxLands }) => {
    try {
      const data = await fetchJson<unknown>("/cube/api/deckbuild", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pool, basics, maxSpells, maxLands }),
      });
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [{ type: "text", text: `Deckbuild failed: ${message}` }],
      };
    }
  }
);

server.registerTool(
  "calculate_basics",
  {
    description:
      "CubeCobra draftbot's optimal basic-land distribution for a mainboard (POST /cube/api/calculatebasics). Inputs are oracle IDs.",
    inputSchema: calculateBasicsSchema,
  },
  async ({ mainboard, basics }) => {
    try {
      const data = await fetchJson<unknown>("/cube/api/calculatebasics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mainboard, basics }),
      });
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Calculate basics failed: ${message}` },
        ],
      };
    }
  }
);

server.registerTool(
  "get_combos",
  {
    description:
      "CubeCobra combo lookup for a list of oracle IDs (POST /cube/api/getcombos/).",
    inputSchema: getCombosSchema,
  },
  async ({ oracles }) => {
    try {
      const data = await fetchJson<unknown>("/cube/api/getcombos/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ oracles }),
      });
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [{ type: "text", text: `Combo lookup failed: ${message}` }],
      };
    }
  }
);

server.registerTool(
  "get_cube_history",
  {
    description:
      "Cube design history as changelog entries (GET /cube/api/history/:id). limit 1-100 (default 50); cursor paginates via nextCursor; includeChanges fetches full add/remove/swap bodies (one extra read per entry server-side).",
    inputSchema: getCubeHistorySchema,
  },
  async ({ cubeId, limit, cursor, includeChanges }) => {
    try {
      const resolvedCubeId = resolveCubeId(cubeId);
      const params = new URLSearchParams();
      if (limit !== undefined) params.set("limit", String(limit));
      if (cursor !== undefined) params.set("cursor", cursor);
      if (includeChanges === true) params.set("includeChanges", "1");
      const data = await fetchJson<unknown>(
        `/cube/api/history/${encodeURIComponent(resolvedCubeId)}${
          params.size > 0 ? `?${params.toString()}` : ""
        }`
      );
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Failed to fetch cube history: ${message}` },
        ],
      };
    }
  }
);

server.registerTool(
  "get_changelog_entry",
  {
    description:
      "One changelog entry with adds/removes/swaps/edits (GET /cube/api/changelog/:id/:changelogId).",
    inputSchema: getChangelogEntrySchema,
  },
  async ({ cubeId, changelogId }) => {
    try {
      const resolvedCubeId = resolveCubeId(cubeId);
      const data = await fetchJson<unknown>(
        `/cube/api/changelog/${encodeURIComponent(resolvedCubeId)}/${encodeURIComponent(changelogId)}`
      );
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Failed to fetch changelog entry: ${message}` },
        ],
      };
    }
  }
);

const DECK_FORMATS = [
  "txt",
  "arena",
  "mtgo",
  "xmage",
  "forge",
  "cockatrice",
  "topdecked",
] as const;
type DeckFormat = (typeof DECK_FORMATS)[number];

server.registerTool(
  "get_deck_list",
  {
    description:
      "Download one deck seat in a chosen format (GET /cube/deck/download/:format/:deckId/:seat). seat is 0-based (default 0). Formats: txt, arena, mtgo, xmage, forge, cockatrice, topdecked. Returns the raw file text. Deck IDs come from playtest drafts or records.",
    inputSchema: getDeckListSchema,
  },
  async ({ deckId, seat, format }) => {
    try {
      const resolvedFormat: DeckFormat = format ?? "txt";
      const resolvedSeat = seat ?? 0;
      const text = await fetchText(
        `/cube/deck/download/${resolvedFormat}/${encodeURIComponent(deckId)}/${resolvedSeat}`
      );
      return { content: [{ type: "text", text }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Failed to download deck list: ${message}` },
        ],
      };
    }
  }
);

server.registerTool(
  "get_cube_rss",
  {
    description:
      "Cube blog/changelog RSS feed (GET /cube/rss/:id). Returns raw XML.",
    inputSchema: z.object({ shortId: z.string().optional() }),
  },
  async ({ shortId }) => {
    try {
      const resolvedShortId = resolveShortId(shortId);
      const text = await fetchText(
        `/cube/rss/${encodeURIComponent(resolvedShortId)}`
      );
      return { content: [{ type: "text", text }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Failed to fetch cube RSS: ${message}` },
        ],
      };
    }
  }
);

server.registerTool(
  "get_cube_playtest_drafts",
  {
    description:
      "Human drafts of a public cube, pick-by-pick (POST /cube/analysis/playtestdata/:id). For each draft: the human seat's picks (cards seen in pack, choice, pack/pick number) plus mainboard/sideboard as oracle IDs; one human deck per draft. Paginated: pass the returned lastKey for the next page; one human deck per draft means multi-seat pulls use get_deck_list with the draft's id (verified to work as the deck-download deckId). Reads public playtest data via an undocumented JSON endpoint that CubeCobra's CSRF design permits for unauthenticated non-browser clients.",
    inputSchema: z.object({
      cubeId: z.string().optional(),
      lastKey: z.string().optional(),
    }),
  },
  async ({ cubeId, lastKey }) => {
    try {
      const resolvedCubeId = resolveCubeId(cubeId);
      const data = await fetchJson<unknown>(
        `/cube/analysis/playtestdata/${encodeURIComponent(resolvedCubeId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(playtestRequestBody(lastKey ?? null)),
        }
      );
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [
          { type: "text", text: `Failed to fetch playtest drafts: ${message}` },
        ],
      };
    }
  }
);

server.registerTool(
  "get_p1p1_pack",
  {
    description:
      "Fetch a shared P1P1 pack by id (GET /cube/p1p1/:packId). Pack pages are browser-rendered; if the site returns HTML instead of JSON this tool errors with the shareable page URL rather than scraping it.",
    inputSchema: z.object({ packId: z.string() }),
  },
  async ({ packId }) => {
    try {
      const text = await fetchText(`/cube/p1p1/${encodeURIComponent(packId)}`);
      if (looksLikeHtml(text)) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `P1P1 pack ${packId} is browser-rendered; open ${CUBECOBRA_BASE_URL}/cube/p1p1/${encodeURIComponent(packId)} in a browser instead.`,
            },
          ],
        };
      }
      return { content: [{ type: "text", text }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        isError: true,
        content: [{ type: "text", text: `Failed to fetch P1P1 pack: ${message}` }],
      };
    }
  }
);

const transport = new StdioServerTransport();

await server.connect(transport);

console.error("CubeCobra MCP server running over stdio");
