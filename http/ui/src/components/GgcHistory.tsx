import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import CheckIcon from "@mui/icons-material/Check";
import {
  buildHost,
  buildLabelsRegex,
  decodeCluster,
  classify,
  type ClusterKind,
} from "../utils/ggc";
import { countryName, place, usePlaces } from "../utils/iata";
import { Flag } from "./Flag";

interface HistoryEntry {
  label: string;
  nodes: string[];
  count: number;
  first_seen: string;
  last_seen: string;
}

// Live clusters from the server's daily DNS check. A cluster's nodes are rr1 to rr<nodes>.
interface Catalog {
  updated: string;
  clusters: { label: string; nodes: number; sources: string[] }[] | null;
}

interface Row {
  label: string;
  name: string;
  cluster: ClusterKind;
  isp: string;
  airport: string;
  place: [string, string] | null; // [city, ISO country] of the airport
  nodes: string[];
  nodesText: string;
  sources: string[];
  count: number;
  last_seen?: string;
}

const KIND_LABEL: Record<ClusterKind["kind"], string> = {
  offnet: "ISP cache",
  onnet: "Google network",
  lc: "lc cluster",
  unknown: "Unknown",
};

const SOURCE_LABEL: Record<string, string> = {
  user: "Lookups",
  crt: "crt.name",
  guess: "Guessed",
};

const MAX_ROWS = 100;
const ANY = "";

const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort();

// text is a function so the (possibly long) list is only built on click.
function CopyButton({
  label,
  text,
  disabled,
}: Readonly<{ label: string; text: () => string; disabled: boolean }>) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="small"
      variant="outlined"
      disabled={disabled}
      startIcon={copied ? <CheckIcon /> : <ContentCopyIcon />}
      onClick={() => {
        navigator.clipboard.writeText(text());
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
      sx={{ textTransform: "none" }}
    >
      {copied ? "Copied" : label}
    </Button>
  );
}

export function GgcHistory({
  refreshKey,
  airport: airportFilter,
  onPick,
}: Readonly<{
  refreshKey: number;
  airport?: string;
  onPick: (host: string) => void;
}>) {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState(ANY);
  const [isp, setIsp] = useState(ANY);
  const [airport, setAirport] = useState(ANY);
  const places = usePlaces();
  // Follow the airport typed in the decoder; leaving airport mode clears the filter again.
  useEffect(() => setAirport(airportFilter ?? ANY), [airportFilter]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/ggc")
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)),
      )
      .then((data: HistoryEntry[]) => {
        if (!cancelled) {
          setEntries(data);
          setError(null);
        }
      })
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  // The catalog changes once a day, so it is fetched once, not after every lookup.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/ggc/catalog")
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)),
      )
      .then((data: Catalog) => !cancelled && setCatalog(data))
      .catch((e: Error) => {
        if (!cancelled) {
          setCatalogError(e.message);
          setCatalog({ updated: "", clusters: [] });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const checked =
    catalog?.updated && !catalog.updated.startsWith("0001")
      ? new Date(catalog.updated)
      : null;

  // Looked-up clusters first, most recent first, then the rest of the catalog by name.
  const rows: Row[] = useMemo(() => {
    const known = new Map((catalog?.clusters ?? []).map((c) => [c.label, c]));
    // A lookup the last daily DNS check did not find has gone away since.
    const gone = (e: HistoryEntry) =>
      !!checked && new Date(e.last_seen) < checked && !known.has(e.label);
    const lookedUp = new Map(
      (entries ?? []).filter((e) => !gone(e)).map((e) => [e.label, e]),
    );
    const toRow = (label: string): Row => {
      const name = decodeCluster(label);
      const cluster = classify(name);
      const e = lookedUp.get(label);
      const k = known.get(label);
      // The catalog knows every node; a lookup only the ones people pasted.
      const nodes = k
        ? Array.from({ length: k.nodes }, (_, i) => `rr${i + 1}`)
        : (e?.nodes ?? []);
      return {
        label,
        name,
        cluster,
        isp: cluster.kind === "offnet" ? cluster.isp : "",
        airport: cluster.kind === "unknown" ? "" : cluster.iata.toUpperCase(),
        place: cluster.kind === "unknown" ? null : place(places, cluster.iata),
        nodes,
        nodesText: k && k.nodes > 1 ? `rr1–rr${k.nodes}` : nodes.join(", "),
        sources: [...new Set([...(e ? ["user"] : []), ...(k?.sources ?? [])])],
        count: e?.count ?? 0,
        last_seen: e?.last_seen,
      };
    };
    const rest = [...known.keys()]
      .filter((l) => !lookedUp.has(l))
      .map(toRow)
      .sort((a, b) => a.name.localeCompare(b.name));
    return [...[...lookedUp.keys()].map(toRow), ...rest];
  }, [entries, catalog, places]);
  const placeOf = new Map(rows.map((r) => [r.airport, r.place]));
  // Filter order: country, then city, then code; codes with no known place go last.
  const byPlace = (a: string, b: string) => {
    const pa = placeOf.get(a);
    const pb = placeOf.get(b);
    if (!pa || !pb) return pa ? -1 : pb ? 1 : a.localeCompare(b);
    return (
      countryName(pa[1]).localeCompare(countryName(pb[1])) ||
      pa[0].localeCompare(pb[0]) ||
      a.localeCompare(b)
    );
  };

  const q = search.trim().toLowerCase();
  // skip leaves one filter out, so each dropdown lists only what the other filters leave.
  const matches = (r: Row, skip?: "isp" | "airport") =>
    (kind === ANY || r.cluster.kind === kind) &&
    (skip === "isp" || isp === ANY || r.isp === isp) &&
    (skip === "airport" || airport === ANY || r.airport === airport) &&
    (!q ||
      r.name.includes(q) ||
      r.label.includes(q) ||
      (!!r.place &&
        `${r.place[0]} ${countryName(r.place[1])}`
          .toLowerCase()
          .includes(q)));
  const filtered = rows.filter((r) => matches(r));
  // The selected value stays listed even when nothing else matches it.
  const ispOptions = uniq([
    ...rows.filter((r) => matches(r, "isp")).map((r) => r.isp),
    isp,
  ]);
  const airportOptions = uniq([
    ...rows.filter((r) => matches(r, "airport")).map((r) => r.airport),
    airport, // also keeps a code typed in the decoder selectable when no cluster has it
  ]).sort(byPlace);
  const hostCount = filtered.reduce((n, r) => n + r.nodes.length, 0);
  const loading = entries === null || catalog === null;

  return (
    <Box>
      <Typography
        variant="subtitle1"
        component="h3"
        sx={{ fontWeight: 600, mb: 0.5 }}
      >
        Known clusters
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Filter by town or ISP, then copy the hosts or a regex, or pick a cluster
        to open it in the decoder.
      </Typography>

      {error && (
        <Alert severity="error">
          Could not load the lookup history ({error}). Reload the page to try
          again.
        </Alert>
      )}
      {catalogError && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Could not load the cluster catalog ({catalogError}), so only lookups
          made here are listed.
        </Alert>
      )}
      {!error && !catalogError && catalog && !checked && (
        <Alert severity="info" sx={{ mb: 2 }}>
          The first DNS check of the catalog is still running, so only lookups
          made here are listed for now.
        </Alert>
      )}
      {!error && loading && (
        <Stack direction="row" spacing={1} alignItems="center" sx={{ py: 2 }}>
          <CircularProgress size={20} aria-label="Loading clusters" />
          <Typography color="text.secondary">Loading clusters</Typography>
        </Stack>
      )}
      {!error && !loading && rows.length === 0 && (
        <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>
          No clusters yet. Decode a googlevideo host above and it shows up here.
        </Typography>
      )}

      {!error && !loading && rows.length > 0 && (
        <>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={2}
            sx={{ mb: 2 }}
          >
            <TextField
              size="small"
              label="Search"
              placeholder="vimpelcom, fra24, Moscow…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              sx={{ flex: 1 }}
            />
            <TextField
              select
              size="small"
              SelectProps={{ displayEmpty: true }}
              InputLabelProps={{ shrink: true }}
              label="Type"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              sx={{ minWidth: 160 }}
            >
              <MenuItem value={ANY}>All types</MenuItem>
              {Object.entries(KIND_LABEL).map(([k, label]) => (
                <MenuItem key={k} value={k}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              size="small"
              SelectProps={{ displayEmpty: true }}
              InputLabelProps={{ shrink: true }}
              label="ISP"
              value={isp}
              onChange={(e) => setIsp(e.target.value)}
              sx={{ minWidth: 160 }}
            >
              <MenuItem value={ANY}>All ISPs</MenuItem>
              {ispOptions.map((v) => (
                <MenuItem key={v} value={v}>
                  {v}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              size="small"
              SelectProps={{ displayEmpty: true }}
              InputLabelProps={{ shrink: true }}
              label="Location"
              value={airport}
              onChange={(e) => setAirport(e.target.value)}
              sx={{ minWidth: 160 }}
            >
              <MenuItem value={ANY}>All locations</MenuItem>
              {airportOptions.map((v) => {
                  const p = placeOf.get(v);
                  return (
                    <MenuItem key={v} value={v}>
                      {p ? (
                        <>
                          <Flag cc={p[1]} />
                          {p[0]}
                          <Box
                            component="span"
                            sx={{
                              ml: 1,
                              color: "text.secondary",
                              fontFamily: "monospace",
                            }}
                          >
                            {v}
                          </Box>
                        </>
                      ) : (
                        v
                      )}
                    </MenuItem>
                  );
                })}
            </TextField>
          </Stack>

          <Stack
            direction="row"
            spacing={1}
            alignItems="center"
            useFlexGap
            flexWrap="wrap"
            sx={{ mb: 2 }}
          >
            <CopyButton
              label={`Copy ${hostCount} hosts`}
              disabled={hostCount === 0}
              text={() =>
                filtered
                  .flatMap((r) => r.nodes.map((n) => buildHost(r.name, n)))
                  .join("\n")
              }
            />
            <CopyButton
              label="Copy regex"
              disabled={filtered.length === 0}
              text={() => buildLabelsRegex(filtered.map((r) => r.label))}
            />
            <Typography variant="body2" color="text.secondary">
              For the {filtered.length} clusters that match. The regex covers
              exactly these; type an airport code such as svo above for one that
              also matches clusters nobody has found yet.
            </Typography>
          </Stack>

          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: { xs: "block", md: "none" }, mb: 0.5 }}
          >
            Swipe the table sideways to see all columns.
          </Typography>
          <TableContainer
            sx={{ border: 1, borderColor: "divider", borderRadius: 1 }}
          >
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Cluster</TableCell>
                  <TableCell>Type</TableCell>
                  <TableCell>ISP</TableCell>
                  <TableCell>Location</TableCell>
                  <TableCell>Nodes</TableCell>
                  <TableCell>Source</TableCell>
                  <TableCell align="right">Lookups</TableCell>
                  <TableCell>Last lookup</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filtered.slice(0, MAX_ROWS).map((r) => (
                  <TableRow key={r.label} hover>
                    <TableCell>
                      <Button
                        size="small"
                        onClick={() =>
                          onPick(buildHost(r.name, r.nodes[0] ?? "rr1"))
                        }
                        sx={{
                          fontFamily: "monospace",
                          textTransform: "none",
                          p: 0,
                          minWidth: 0,
                          justifyContent: "flex-start",
                        }}
                      >
                        {r.name}
                      </Button>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        component="div"
                        sx={{ fontFamily: "monospace" }}
                      >
                        sn-{r.label}
                      </Typography>
                    </TableCell>
                    <TableCell>{KIND_LABEL[r.cluster.kind]}</TableCell>
                    <TableCell>{r.isp || "–"}</TableCell>
                    <TableCell>
                      {r.place ? (
                        <>
                          <Flag cc={r.place[1]} />
                          {r.place[0]}
                        </>
                      ) : (
                        r.airport || "–"
                      )}
                      {r.place && (
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          component="div"
                          sx={{ fontFamily: "monospace" }}
                        >
                          {r.airport}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell
                      sx={{ fontFamily: "monospace", whiteSpace: "nowrap" }}
                    >
                      {r.nodesText}
                    </TableCell>
                    <TableCell>
                      {r.sources.map((s) => SOURCE_LABEL[s] ?? s).join(", ")}
                    </TableCell>
                    <TableCell align="right">{r.count || "–"}</TableCell>
                    <TableCell sx={{ whiteSpace: "nowrap" }}>
                      {r.last_seen
                        ? new Date(r.last_seen).toLocaleString()
                        : "–"}
                    </TableCell>
                  </TableRow>
                ))}
                {filtered.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      sx={{
                        textAlign: "center",
                        color: "text.secondary",
                        py: 3,
                      }}
                    >
                      No clusters match these filters. Clear a filter to see
                      more.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            {filtered.length > MAX_ROWS
              ? `Showing ${MAX_ROWS} of ${filtered.length} matching clusters, recent lookups first. Narrow the filters to see others.`
              : `${filtered.length} of ${rows.length} clusters`}
          </Typography>
        </>
      )}
    </Box>
  );
}
