# CubeCobra MCP Server

> **Fork of [plrdev/cubecobra-mcp](https://github.com/plrdev/cubecobra-mcp)** by
> **Juha Linnanen** (2025-12-05). This repository extends the original server
> with additional tooling and fixes (see git history); all original work and
> credit belongs to the upstream author.
>
> **License:** ISC (matching the upstream `package.json`; see [LICENSE](LICENSE)).

## Local setup

```bash
npm install
npm run build
```

## Running locally

```bash
npm start
```

Or, for iterating in TypeScript:

```bash
npm run dev
```

## Environment configuration

The server uses optional environment variables:

- `CUBECOBRA_BASE_URL` — override the base URL (defaults to `https://cubecobra.com`).
- `DEFAULT_CUBE_SHORT_ID` — fallback short ID for cube tools (list/csv/json/plaintext/RSS).
- `DEFAULT_CUBE_ID` — fallback cube ID for records/draftbot/playtest tools.
- `DEFAULT_RECORD_ID` — fallback record ID for record data/decks tools.

### Notes on CubeCobra auth

- **No authentication.** The server sends no cookie and no provenance headers.
  CubeCobra's CSRF guard (`packages/server/src/serverutils/csrf.ts` upstream)
  permits unauthenticated non-browser clients for reads; the failure mode it
  guards against is a forged request riding a login session, which this server
  cannot do. `CUBECOBRA_COOKIE` and `CUBECOBRA_CSRF` are obsolete: requests that
  carried the session cookie without browser `Origin`/`Referer` headers were
  exactly what got 403-blocked.
- All cube reads (list, csv, json, plaintext, history, changelog, records export,
  deck downloads, playtest data, draftbot endpoints) work without auth on
  public cubes. Private cubes are out of scope.
- `POST /cube/analysis/playtestdata/:id` (the `get_cube_playtest_drafts` tool)
  is not in the documented API; it is the JSON feed behind the site's playtest
  analytics page and is used cookieless, which the CSRF design explicitly
  allows. Everything else maps to the documented API
  (https://cubecobra.com/help/apidocs).

## Tools

| Tool | Endpoint |
| ---- | -------- |
| `get_cube_list` | `GET /cube/api/cubelist/:id` (+`?date`, `?changelog`) |
| `get_cube_csv_export` | `GET /cube/download/csv/:id` (filter/boards/sort params) |
| `get_cube_json` | `GET /cube/api/cubeJSON/:id` (+`?date`, `?changelog`, `?metadataOnly`) |
| `get_cube_board` | `GET /cube/api/cubeJSON/:id` (stripped per-board rows) |
| `get_cube_metadata` | `GET /cube/api/cubeJSON/:id` (metadata only) |
| `get_cube_plaintext` | `GET /cube/download/plaintext/:id` (filter/boards/sort params) |
| `analyze_cube_structure` | local math over `cubeJSON` |
| `get_cube_history` | `GET /cube/api/history/:id` (+`?limit`, `?cursor`, `?includeChanges`) |
| `get_changelog_entry` | `GET /cube/api/changelog/:id/:changelogId` |
| `get_cube_rss` | `GET /cube/rss/:id` |
| `get_deck_list` | `GET /cube/deck/download/{txt,arena,mtgo,xmage,forge,cockatrice,topdecked}/:deckId/:seat` |
| `get_record_data` | `GET /cube/records/export/:id?record=<recordId>` |
| `get_record_decks` | `GET /cube/records/export/:id?record=<recordId>` |
| `compute_card_stats_for_cube` | `GET /cube/records/export/:id` + local aggregation |
| `get_cube_playtest_drafts` | `POST /cube/analysis/playtestdata/:id` (undocumented, see auth notes) |
| `get_p1p1_pack` | `GET /cube/p1p1/:packId` (HTML pages are refused, not scraped) |
| `draftbot_predict` | `POST /api/draftbots/predict/` |
| `draftbot_batchpredict` | `POST /api/draftbots/batchpredict/` (max 20 inputs) |
| `cube_suggested_adds` | `POST /cube/api/adds` |
| `cube_suggested_cuts` | `POST /cube/api/cuts` |
| `deckbuild_pool` | `POST /cube/api/deckbuild` |
| `calculate_basics` | `POST /cube/api/calculatebasics` |
| `get_combos` | `POST /cube/api/getcombos/` |
| `search_cubes` | `POST /search/getmoresearchitems` |

Deleted in this redesign: `list_cube_records` (redundant with the export), and
`get_record_page` (HTML preloaded-state scraping, no longer used).
