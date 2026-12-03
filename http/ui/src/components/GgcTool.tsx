import { useEffect, useState, type ReactNode } from "react";
import {
  Alert,
  Box,
  Button,
  Divider,
  IconButton,
  Link,
  Paper,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import CheckIcon from "@mui/icons-material/Check";
import {
  buildAirportRegex,
  buildHost,
  buildRegex,
  encodeCluster,
  isAirportCode,
  mappedCluster,
  MAPPING_URL,
  parseGgc,
  segments,
  type GgcInfo,
  type RegexScope,
} from "../utils/ggc";
import { GgcHistory } from "./GgcHistory";
import { place, usePlaces } from "../utils/iata";
import { Flag } from "./Flag";

export const GGC_PATH = "/ggc-decoder";
const EXAMPLE_HOST = "rr6---sn-8ph2xajvh-n8vs.googlevideo.com";

const recorded = new Set<string>(); // hosts already sent to the history this page visit

const mono = { fontFamily: "monospace" };

function CodeBox({ label, value }: Readonly<{ label: string; value: string }>) {
  const [copied, setCopied] = useState(false);
  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1,
        pl: 2,
        pr: 0.5,
        py: 0.5,
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        bgcolor: "action.hover",
      }}
    >
      <Typography component="code" sx={{ ...mono, flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
        {value}
      </Typography>
      <Tooltip title={copied ? "Copied" : `Copy ${label}`}>
        <IconButton
          aria-label={`Copy ${label}`}
          onClick={() => {
            navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
        </IconButton>
      </Tooltip>
    </Box>
  );
}

// One column of the segment map: encoded slice on top, decoded value and its meaning below.
function Column({
  enc,
  plain,
  label,
  muted,
}: Readonly<{ enc: string; plain?: string; label?: string; muted?: boolean }>) {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
      <Typography
        sx={{
          ...mono,
          fontSize: 18,
          color: muted ? "text.disabled" : "text.secondary",
          pb: 0.5,
          borderBottom: 2,
          borderColor: label ? "primary.main" : "transparent",
          whiteSpace: "pre",
        }}
      >
        {enc}
      </Typography>
      <Typography sx={{ ...mono, fontSize: 18, fontWeight: 600, pt: 0.5, minHeight: 32, whiteSpace: "pre" }}>
        {plain ?? ""}
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ minHeight: 20 }}>
        {label ?? ""}
      </Typography>
    </Box>
  );
}

function SegmentMap({ info }: Readonly<{ info: GgcInfo }>) {
  return (
    <Box
      role="group"
      aria-label="How the encoded host maps to the cluster name"
      sx={{ display: "flex", flexWrap: "wrap", columnGap: 1.5, rowGap: 2 }}
    >
      {info.node && <Column enc={info.node} plain={info.node} label="node" />}
      <Column enc={info.node ? "---sn-" : "sn-"} muted />
      {segments(info.name, info.cluster).map((s, i) => (
        <Column key={i} enc={s.enc} plain={s.plain} label={s.label} muted={!s.label && s.plain === "-"} />
      ))}
      {info.domain && <Column enc={"." + info.domain} muted />}
    </Box>
  );
}

// where: the airport code plus its flag and city when known, e.g. "SVO ([flag] Moscow)".
function summary(info: GgcInfo, where: ReactNode): ReactNode {
  const c = info.cluster;
  if (c.kind === "offnet") return <>Cache hosted inside ISP {c.isp} (off-net), airport {where}, site {c.index}</>;
  if (c.kind === "onnet") return <>Google's own network (on-net), airport {where}, metro {c.metro}, site {c.site}</>;
  if (c.kind === "lc") return <>lc-type cluster at airport {where}; what the other parts mean is not documented</>;
  return "Format not recognised, so the name is not broken into parts";
}

function scopeHint(info: GgcInfo, scope: RegexScope, host: string, where: ReactNode): ReactNode {
  const c = info.cluster;
  if (scope === "operator" && c.kind === "offnet") return `Matches every ${c.isp}-* cluster, on any node.`;
  if (scope === "location" && c.kind === "offnet")
    return <>Matches every ISP cluster at {where} (*-{c.iata}*), on any node.</>;
  if (scope === "location" && c.kind === "lc")
    return <>Matches every lc cluster at {where} (lc{c.iata}*-*), on any node.</>;
  if (scope === "location" && c.kind === "onnet")
    return <>Matches every Google cluster at {where} ({c.iata}*), on any node.</>;
  const dotted = host.replace(/^(r+\d+)---/, "$1.");
  return `Matches ${host}, ${dotted}, their c.youtube.com forms and the same cluster on any other node.`;
}

function SectionTitle({ children }: Readonly<{ children: string }>) {
  return (
    <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600, mb: 1.5 }}>
      {children}
    </Typography>
  );
}

export function GgcTool({ active }: Readonly<{ active: boolean }>) {
  const [input, setInput] = useState(
    () => new URLSearchParams(globalThis.location.search).get("host") ?? ""
  );
  const [node, setNode] = useState("");
  const [scope, setScope] = useState<RegexScope>("cluster");
  const [historyKey, setHistoryKey] = useState(0);

  // Keep the address shareable: /ggc-decoder?host=<input> while this tab is shown.
  useEffect(() => {
    if (!active) return;
    const q = input.trim() ? `?host=${encodeURIComponent(input.trim())}` : "";
    globalThis.history.replaceState({}, "", GGC_PATH + q);
  }, [active, input]);

  // A bare 3-letter code is an airport, not a cluster: no host can be built from it, only a regex.
  const airport = isAirportCode(input) ? input.trim().toLowerCase() : null;
  const info = input.trim() && !airport ? parseGgc(input) : null;
  const c = info?.cluster;
  const places = usePlaces();
  const code = airport ?? (c && c.kind !== "unknown" ? c.iata : null);
  const p = code ? place(places, code) : null;
  const where = code && (
    <>
      {code.toUpperCase()}
      {p && (
        <>
          {" ("}
          <Flag cc={p[1]} />
          {p[0]})
        </>
      )}
    </>
  );
  const scopeValid =
    scope === "cluster" ||
    (scope === "location" && c?.kind !== "unknown") ||
    (scope === "operator" && c?.kind === "offnet");
  const effectiveScope: RegexScope = scopeValid ? scope : "cluster";
  // Only pasted hosts are saved: typed or edited text, shared links and history picks are not.
  // The pasted text is checked on its own, so pasting part of a host into the box saves nothing.
  const recordPaste = (text: string) => {
    const p = parseGgc(text);
    if (!p?.node || p.cluster.kind === "unknown") return;
    const host = buildHost(p.name, p.node);
    if (recorded.has(host)) return;
    recorded.add(host);
    fetch("/api/ggc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ host }),
    })
      .then((r) => r.ok && setHistoryKey((k) => k + 1))
      .catch(() => recorded.delete(host)); // history is best-effort; a later paste can retry
  };

  const nodeValue = node || info?.node || "rr1";
  const host = info ? buildHost(info.name, nodeValue) : "";

  return (
    <Paper sx={{ p: { xs: 2, sm: 3 }, mb: 4 }}>
      <Typography variant="h6" component="h2" gutterBottom>
        Google cache (GGC) host decoder
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Paste a googlevideo.com or c.youtube.com host or URL to decode it, or type a cluster name
        such as vimpelcom-svo3 to build its host, or an airport code such as svo
        for a regex that matches every cluster there.
      </Typography>

      <TextField
        fullWidth
        label="Host, URL or cluster name"
        placeholder={EXAMPLE_HOST}
        value={input}
        onPaste={(e) => {
          const text = e.clipboardData.getData("text");
          // A mapping line starts with the visitor's IP: keep only the cluster name, so the IP
          // never reaches the box, the shareable address or the server.
          const mapped = mappedCluster(text);
          if (mapped) {
            e.preventDefault();
            setInput(mapped);
            setNode("");
          }
          recordPaste(mapped ? buildHost(mapped) : text); // every live cluster has rr1
        }}
        onChange={(e) => {
          setInput(e.target.value);
          setNode("");
        }}
        error={!!input.trim() && !info && !airport}
        helperText={
          input.trim() && !info && !airport
            ? "Not a googlevideo/c.youtube.com host or cluster name. Use a host like rr1---sn-xxxx.googlevideo.com, or letters, digits and hyphens."
            : " "
        }
      />

      {!input.trim() && (
        <Box sx={{ py: 4, textAlign: "center" }}>
          <Typography color="text.secondary">
            Paste a googlevideo host to see what each part means.
          </Typography>
          <Button
            onClick={() => setInput(EXAMPLE_HOST)}
            sx={{ mt: 1, textTransform: "none", fontFamily: "monospace" }}
          >
            Try {EXAMPLE_HOST}
          </Button>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            Not sure which cache YouTube gives you? Open{" "}
            <Link href={MAPPING_URL} target="_blank" rel="noopener noreferrer">
              YouTube's mapping page
            </Link>
            , copy the line it shows and paste it here.
          </Typography>
        </Box>
      )}

      {airport && (
        <Stack spacing={3} sx={{ mt: 1 }}>
          <Box>
            <Typography variant="caption" color="text.secondary">
              Airport
            </Typography>
            <Typography variant="h4" component="p" sx={{ ...mono, fontWeight: 600 }}>
              {where}
            </Typography>
            <Typography color="text.secondary">
              {p
                ? <>Encoded as <Box component="code" sx={mono}>{encodeCluster(airport)}</Box> in ISP and Google cluster names and <Box component="code" sx={mono}>{encodeCluster("lc" + airport)}</Box> in lc ones.</>
                : "Not in the airport list. Google also uses its own metro codes, so the regex may still match."}{" "}
              A host needs the full cluster name, such as isp-{airport}1 or {airport}05s12.
            </Typography>
          </Box>
          <Box>
            <SectionTitle>Firewall regex</SectionTitle>
            <CodeBox label="regex" value={buildAirportRegex(airport)} />
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              Matches every ISP, Google and lc cluster at {where}, on any node. Known clusters there are
              listed below.
            </Typography>
          </Box>
        </Stack>
      )}

      {info && c && (
        <Stack spacing={3} sx={{ mt: 1 }}>
          <Box>
            <Typography variant="caption" color="text.secondary">
              Cluster
            </Typography>
            <Typography variant="h4" component="p" sx={{ ...mono, fontWeight: 600, overflowWrap: "anywhere" }}>
              {info.name}
            </Typography>
            <Typography color="text.secondary">{summary(info, where)}</Typography>
          </Box>

          <Box sx={{ overflowX: "auto" }}>
            <SegmentMap info={info} />
          </Box>
          {c.kind === "unknown" && (
            <Alert severity="info">
              Known formats are isp-airport# (an ISP-hosted cache, like vimpelcom-svo3),
              airport##s## (a Google site, like fra24s25) and lc&lt;airport&gt;&lt;unit&gt;-&lt;suffix&gt;
              (like lcarnb-ac). This name decodes but follows none of them.
            </Alert>
          )}

          <Divider />

          <Box>
            <SectionTitle>Build a host</SectionTitle>
            <TextField
              label="Node"
              size="small"
              value={nodeValue}
              onChange={(e) => setNode(e.target.value.toLowerCase().replace(/[^r0-9]/g, ""))}
              helperText="r or rr plus a number, e.g. rr1"
              sx={{ width: 200, mb: 1.5 }}
            />
            <CodeBox label="host" value={host} />
          </Box>

          <Box>
            <SectionTitle>Firewall regex</SectionTitle>
            <ToggleButtonGroup
              exclusive
              size="small"
              color="primary"
              value={effectiveScope}
              onChange={(_, v: RegexScope | null) => v && setScope(v)}
              aria-label="What the regex should match"
              sx={{ mb: 1.5, flexWrap: "wrap" }}
            >
              <ToggleButton value="cluster" sx={{ textTransform: "none" }}>
                This cluster
              </ToggleButton>
              {c.kind === "offnet" && (
                <ToggleButton value="operator" sx={{ textTransform: "none" }}>
                  All {c.isp}
                </ToggleButton>
              )}
              {c.kind !== "unknown" && (
                <ToggleButton value="location" sx={{ textTransform: "none" }}>
                  {{ offnet: "All ISPs", onnet: "All Google sites", lc: "All lc clusters" }[c.kind]} at{" "}
                  {c.iata.toUpperCase()}
                </ToggleButton>
              )}
            </ToggleButtonGroup>
            <CodeBox label="regex" value={buildRegex(info, effectiveScope)} />
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1, overflowWrap: "anywhere" }}>
              {scopeHint(info, effectiveScope, host, where)}
            </Typography>
          </Box>
        </Stack>
      )}

      <Divider sx={{ my: 3 }} />
      <GgcHistory
        refreshKey={historyKey}
        airport={airport?.toUpperCase()}
        onPick={(h) => {
          setInput(h);
          setNode("");
          globalThis.scrollTo({ top: 0, behavior: "smooth" });
        }}
      />
    </Paper>
  );
}
