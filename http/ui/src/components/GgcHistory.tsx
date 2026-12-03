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
import { buildHost, decodeCluster, classify, type ClusterKind } from "../utils/ggc";
import { countryName, place, usePlaces } from "../utils/iata";
import { Flag } from "./Flag";

interface HistoryEntry {
  label: string;
  nodes: string[];
  count: number;
  first_seen: string;
  last_seen: string;
}

interface Row extends HistoryEntry {
  name: string;
  cluster: ClusterKind;
  isp: string;
  airport: string;
  place: [string, string] | null; // [city, ISO country] of the airport
}

const KIND_LABEL: Record<ClusterKind["kind"], string> = {
  offnet: "ISP cache",
  onnet: "Google network",
  lc: "lc cluster",
  unknown: "Unknown",
};

const MAX_ROWS = 100;
const ANY = "";

const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort();

export function GgcHistory({
  refreshKey,
  airport: airportFilter,
  onPick,
}: Readonly<{ refreshKey: number; airport?: string; onPick: (host: string) => void }>) {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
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
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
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

  const rows: Row[] = useMemo(
    () =>
      (entries ?? []).map((e) => {
        const name = decodeCluster(e.label);
        const cluster = classify(name);
        return {
          ...e,
          name,
          cluster,
          isp: cluster.kind === "offnet" ? cluster.isp : "",
          airport: cluster.kind === "unknown" ? "" : cluster.iata.toUpperCase(),
          place: cluster.kind === "unknown" ? null : place(places, cluster.iata),
        };
      }),
    [entries, places]
  );
  const placeOf = new Map(rows.map((r) => [r.airport, r.place]));
  // Filter order: country, then city, then code; codes with no known place go last.
  const byPlace = (a: string, b: string) => {
    const pa = placeOf.get(a);
    const pb = placeOf.get(b);
    if (!pa || !pb) return pa ? -1 : pb ? 1 : a.localeCompare(b);
    return countryName(pa[1]).localeCompare(countryName(pb[1])) || pa[0].localeCompare(pb[0]) || a.localeCompare(b);
  };

  const q = search.trim().toLowerCase();
  const filtered = rows.filter(
    (r) =>
      (kind === ANY || r.cluster.kind === kind) &&
      (isp === ANY || r.isp === isp) &&
      (airport === ANY || r.airport === airport) &&
      (!q || r.name.includes(q) || r.label.includes(q) || (!!r.place && `${r.place[0]} ${countryName(r.place[1])}`.toLowerCase().includes(q)))
  );

  return (
    <Box>
      <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600, mb: 0.5 }}>
        Lookup history
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Clusters people have decoded here. Pick one to open it in the decoder.
      </Typography>

      {error && <Alert severity="error">Could not load the history ({error}). Reload the page to try again.</Alert>}
      {!error && entries === null && (
        <Stack direction="row" spacing={1} alignItems="center" sx={{ py: 2 }}>
          <CircularProgress size={20} aria-label="Loading history" />
          <Typography color="text.secondary">Loading history</Typography>
        </Stack>
      )}
      {!error && entries?.length === 0 && (
        <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>
          No lookups yet. Decode a googlevideo host above and it shows up here.
        </Typography>
      )}

      {!error && !!entries?.length && (
        <>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 2 }}>
            <TextField
              size="small"
              label="Search"
              placeholder="vimpelcom, fra24, Moscow…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              sx={{ flex: 1 }}
            />
            <TextField select size="small" SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }} label="Type" value={kind} onChange={(e) => setKind(e.target.value)} sx={{ minWidth: 160 }}>
              <MenuItem value={ANY}>All types</MenuItem>
              {Object.entries(KIND_LABEL).map(([k, label]) => (
                <MenuItem key={k} value={k}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
            <TextField select size="small" SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }} label="ISP" value={isp} onChange={(e) => setIsp(e.target.value)} sx={{ minWidth: 160 }}>
              <MenuItem value={ANY}>All ISPs</MenuItem>
              {uniq(rows.map((r) => r.isp)).map((v) => (
                <MenuItem key={v} value={v}>
                  {v}
                </MenuItem>
              ))}
            </TextField>
            <TextField select size="small" SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }} label="Location" value={airport} onChange={(e) => setAirport(e.target.value)} sx={{ minWidth: 160 }}>
              <MenuItem value={ANY}>All locations</MenuItem>
              {uniq([...rows.map((r) => r.airport), airport]) /* keep a typed code with no rows selectable */
                .sort(byPlace)
                .map((v) => {
                  const p = placeOf.get(v);
                  return (
                    <MenuItem key={v} value={v}>
                      {p ? (
                        <>
                          <Flag cc={p[1]} />
                          {p[0]}
                          <Box component="span" sx={{ ml: 1, color: "text.secondary", fontFamily: "monospace" }}>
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

          <Typography variant="caption" color="text.secondary" sx={{ display: { xs: "block", md: "none" }, mb: 0.5 }}>
            Swipe the table sideways to see all columns.
          </Typography>
          <TableContainer sx={{ border: 1, borderColor: "divider", borderRadius: 1 }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Cluster</TableCell>
                  <TableCell>Type</TableCell>
                  <TableCell>ISP</TableCell>
                  <TableCell>Location</TableCell>
                  <TableCell>Nodes seen</TableCell>
                  <TableCell align="right">Lookups</TableCell>
                  <TableCell>Last seen</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filtered.slice(0, MAX_ROWS).map((r) => (
                  <TableRow key={r.label} hover>
                    <TableCell>
                      <Button
                        size="small"
                        onClick={() => onPick(buildHost(r.name, r.nodes[0] ?? "rr1"))}
                        sx={{ fontFamily: "monospace", textTransform: "none", p: 0, minWidth: 0, justifyContent: "flex-start" }}
                      >
                        {r.name}
                      </Button>
                      <Typography variant="caption" color="text.secondary" component="div" sx={{ fontFamily: "monospace" }}>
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
                        <Typography variant="caption" color="text.secondary" component="div" sx={{ fontFamily: "monospace" }}>
                          {r.airport}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell sx={{ fontFamily: "monospace" }}>{r.nodes.join(", ")}</TableCell>
                    <TableCell align="right">{r.count}</TableCell>
                    <TableCell sx={{ whiteSpace: "nowrap" }}>{new Date(r.last_seen).toLocaleString()}</TableCell>
                  </TableRow>
                ))}
                {filtered.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} sx={{ textAlign: "center", color: "text.secondary", py: 3 }}>
                      No clusters match these filters. Clear a filter to see more.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            {filtered.length > MAX_ROWS
              ? `Showing the ${MAX_ROWS} most recent of ${filtered.length} matching clusters. Narrow the filters to see others.`
              : `${filtered.length} of ${rows.length} clusters`}
          </Typography>
        </>
      )}
    </Box>
  );
}
