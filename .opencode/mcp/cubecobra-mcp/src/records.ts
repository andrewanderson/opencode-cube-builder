// Record tools data layer, fed by the documented public endpoint
// GET /cube/records/export/:id (no auth, no cookie).

export interface NormalizedSeat {
  name: string;
  mainboard: string[]; // card names, maindeck order
  sideboard: string[];
}

export interface NormalizedRecord {
  id: string;
  name: string;
  description: string;
  date: number;
  players: string[];
  matches: { p1: string; p2: string; results: [number, number, number] }[];
  trophy: string[];
  seats: NormalizedSeat[];
}

export interface ExportDeckCard {
  name: string;
  oracleId?: string;
}

export interface ExportRecord {
  id?: string;
  name?: string;
  date?: number | string;
  description?: string;
  players?: { name?: string; userId?: string }[];
  rounds?: { matches?: { p1?: string; p2?: string; results?: number[] }[] }[];
  trophy?: string[];
  decks?: Record<string, { mainboard?: ExportDeckCard[]; sideboard?: ExportDeckCard[] }>;
  // Tolerated alternates in case upstream shifts shape
  matches?: { matches?: { p1?: string; p2?: string; results?: number[] }[] }[];
  draft?: { seats?: { name?: string; title?: string; mainboard?: ExportDeckCard[]; sideboard?: ExportDeckCard[] }[] };
}

const namesOf = (cards?: ExportDeckCard[]): string[] =>
  Array.isArray(cards) ? cards.map((c) => c?.name).filter((n): n is string => typeof n === "string") : [];

const normalizeRounds = (rec: ExportRecord) =>
  rec.rounds ?? rec.matches ?? [];

export const normalizeExportRecord = (raw: ExportRecord): NormalizedRecord => {
  const players = (raw.players ?? []).map((p) => p?.name ?? "").filter(Boolean);

  // Decks come keyed by player name; fall back to any draft-shaped seats.
  const decks = raw.decks ?? {};
  const seats: NormalizedSeat[] = [];
  for (const player of players) {
    const deck = decks[player];
    seats.push({
      name: player,
      mainboard: namesOf(deck?.mainboard),
      sideboard: namesOf(deck?.sideboard),
    });
  }
  if (seats.length === 0 && raw.draft?.seats) {
    for (const seat of raw.draft.seats) {
      seats.push({
        name: seat?.name ?? seat?.title ?? "",
        mainboard: namesOf(seat?.mainboard),
        sideboard: namesOf(seat?.sideboard),
      });
    }
  }

  const date = typeof raw.date === "number" ? raw.date : Number.isFinite(Date.parse(raw.date ?? "")) ? Date.parse(raw.date as string) : 0;

  return {
    id: raw.id ?? "",
    name: raw.name ?? "",
    description: raw.description ?? "",
    date,
    players,
    matches: normalizeRounds(raw).flatMap((round) =>
      (round?.matches ?? []).map((m) => ({
        p1: m?.p1 ?? "",
        p2: m?.p2 ?? "",
        results: (Array.isArray(m?.results) ? m.results : [0, 0, 0]) as [number, number, number],
      }))
    ),
    trophy: Array.isArray(raw.trophy) ? raw.trophy : [],
    seats,
  };
};

// The export endpoint returns { format, version, exportedAt, source, records }.
export const normalizeExport = (
  payload: { records?: ExportRecord[] } | ExportRecord[]
): NormalizedRecord[] => {
  const raw = Array.isArray(payload) ? payload : (payload?.records ?? []);
  return raw.map(normalizeExportRecord);
};

export interface CardAgg {
  name: string;
  games: number;
  wins: number;
  timesInMain: number;
}export const aggregateCardStats = (
  records: NormalizedRecord[],
  since?: number
): CardAgg[] => {
  const byName: Record<string, CardAgg> = {};

  for (const rec of records) {
    if (since && rec.date && rec.date < since) continue;

    // Games per player across all matches of this record.
    const gamesByPlayer: Record<string, { games: number; wins: number }> = {};
    for (const m of rec.matches) {
      const g1 = m.results[0] ?? 0;
      const g2 = m.results[1] ?? 0;
      const total = g1 + g2 + (m.results[2] ?? 0);
      const p1Stats = (gamesByPlayer[m.p1] ??= { games: 0, wins: 0 });
      const p2Stats = (gamesByPlayer[m.p2] ??= { games: 0, wins: 0 });
      p1Stats.games += total;
      p2Stats.games += total;
      p1Stats.wins += g1;
      p2Stats.wins += g2;
    }

    // Attribute games/wins to each card in each player's mainboard.
    for (const seat of rec.seats) {
      const gameStats = gamesByPlayer[seat.name];
      for (const cardName of seat.mainboard) {
        if (!byName[cardName]) {
          byName[cardName] = { name: cardName, games: 0, wins: 0, timesInMain: 0 };
        }
        byName[cardName].timesInMain += 1;
        if (gameStats) {
          byName[cardName].games += gameStats.games;
          byName[cardName].wins += gameStats.wins;
        }
      }
    }
  }

  return Object.values(byName).sort(
    (a, b) => b.games - a.games || a.name.localeCompare(b.name)
  );
};

// Response envelopes. The pre-redesign record tools answered from parsed HTML
// pages; keep their outer shapes so existing callers keep working. The export
// carries no draft id, so draft metadata is nulled out.
const recordSummary = (rec: NormalizedRecord) => ({
  id: rec.id,
  name: rec.name,
  description: rec.description,
  date: rec.date,
  players: rec.players,
  trophy: rec.trophy,
  matches: rec.matches,
});

export const recordDataEnvelope = (rec: NormalizedRecord) => ({
  data: { record: recordSummary(rec) },
});

export const recordDecksEnvelope = (rec: NormalizedRecord) => ({
  record: { ...recordSummary(rec), matches: rec.matches },
  draft: { id: null, name: null, seats: rec.seats },
});
