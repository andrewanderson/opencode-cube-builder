// Shared download/query parameter builder for CubeCobra documented endpoints.
// Pure: no fetch, no state.

export interface DownloadParams {
  /** ISO date for historical snapshots (cubelist/cubeJSON documented). */
  date?: string | undefined;
  /** Changelog id for point-in-time views (cubelist/cubeJSON documented). */
  changelog?: string | undefined;
  /** CubeCobra filter expression (download endpoints). */
  filter?: string | undefined;
  /** Board list to include, e.g. ["mainboard", "maybeboard"]. */
  boards?: string[] | undefined;
  /** Include all boards (download endpoints). */
  allBoards?: boolean | undefined;
  /** Include unsorted cards. */
  showother?: boolean | undefined;
  /** Skip sorting; use the cube's stored order. */
  nosort?: boolean | undefined;
  /** cubeJSON only: omit card bodies, return metadata. */
  metadataOnly?: boolean | undefined;
  /** Sort columns. */
  primary?: string | undefined;
  secondary?: string | undefined;
  tertiary?: string | undefined;
  quaternary?: string | undefined;
}

const downloadParamsToEntries = (params: DownloadParams): [string, string][] => {
  const entries: [string, string][] = [];
  const strings: [string, string | undefined][] = [
    ["date", params.date],
    ["changelog", params.changelog],
    ["filter", params.filter],
    ["primary", params.primary],
    ["secondary", params.secondary],
    ["tertiary", params.tertiary],
    ["quaternary", params.quaternary],
  ];
  for (const [key, value] of strings) {
    if (value !== undefined && value !== null && value !== "") entries.push([key, value]);
  }
  if (params.boards && params.boards.length > 0) {
    entries.push(["boards", params.boards.join(",")]);
  }
  const flags: [string, boolean | undefined][] = [
    ["allBoards", params.allBoards],
    ["showother", params.showother],
    ["nosort", params.nosort],
    ["metadataOnly", params.metadataOnly],
  ];
  for (const [key, value] of flags) {
    if (value === true) entries.push([key, "1"]);
  }
  return entries;
};

export const buildDownloadQuery = (params: DownloadParams): string => {
  const entries = downloadParamsToEntries(params);
  if (entries.length === 0) return "";
  const search = new URLSearchParams();
  for (const [key, value] of entries) search.append(key, value);
  return `?${search.toString()}`;
};
