// googlevideo "sn-" labels are a per-character substitution of the cluster name.
// Table as used by Tstat / pytomo: cipher char at index i decodes to PLAIN[i].
const CIPHER = "0123456789abcdefghijklmnopqrstuvwxyz";
const PLAIN = "uzpkfa50vqlgb61wrmhc72xsnid83ytoje94";

const map = (s: string, from: string, to: string) =>
  [...s].map((c) => (c === "-" ? c : to[from.indexOf(c)])).join("");

export const decodeCluster = (enc: string) => map(enc, CIPHER, PLAIN);
export const encodeCluster = (name: string) => map(name, PLAIN, CIPHER);

const NAME_RE = /^[a-z0-9-]+$/;
const HOST_RE = /^(r+)(\d+)(?:---|\.)sn-([a-z0-9-]+)\.googlevideo\.com$/;

export type ClusterKind =
  | { kind: "offnet"; isp: string; iata: string; index: string }
  | { kind: "onnet"; iata: string; metro: string; site: string }
  // lc<airport><unit>-<suffix>, e.g. lcarnb-ac; only the airport part is understood.
  | { kind: "lc"; iata: string; unit: string; suffix: string }
  | { kind: "unknown" };

export interface GgcInfo {
  node: string | null; // e.g. "rr6", null when the input was a bare name
  encoded: string;
  name: string;
  cluster: ClusterKind;
}

export function classify(name: string): ClusterKind {
  let m = /^([a-z0-9]+)-([a-z]{3})(\d+)$/.exec(name);
  if (m) return { kind: "offnet", isp: m[1], iata: m[2], index: m[3] };
  m = /^([a-z]{3})(\d+)s(\d+)$/.exec(name);
  if (m) return { kind: "onnet", iata: m[1], metro: m[2], site: m[3] };
  m = /^lc([a-z]{3})([a-z0-9])-([a-z0-9]+)$/.exec(name);
  if (m) return { kind: "lc", iata: m[1], unit: m[2], suffix: m[3] };
  return { kind: "unknown" };
}

export interface Segment {
  plain: string;
  enc: string;
  label?: string;
}

// Cipher is per-character, so encoding each decoded part gives the matching slice of the label.
export function segments(name: string, c: ClusterKind): Segment[] {
  const parts: [string, string?][] =
    c.kind === "offnet"
      ? [[c.isp, "isp"], ["-"], [c.iata, "airport"], [c.index, "site"]]
      : c.kind === "onnet"
        ? [[c.iata, "airport"], [c.metro, "metro"], ["s" + c.site, "site"]]
        : c.kind === "lc"
          ? [["lc", "prefix"], [c.iata, "airport"], [c.unit, "unit"], ["-"], [c.suffix, "suffix"]]
          : [[name]];
  return parts.map(([plain, label]) => ({ plain, enc: encodeCluster(plain), label }));
}

// Accepts a full URL, a hostname (--- or . form), a bare "sn-xxx" label, or a decoded name.
export function parseGgc(input: string): GgcInfo | null {
  let s = input.trim().toLowerCase();
  if (/^[a-z]+:\/\//.test(s)) {
    try {
      s = new URL(s).hostname;
    } catch {
      return null;
    }
  }
  s = s.replace(/\.$/, "");
  const host = HOST_RE.exec(s);
  if (host) {
    const name = decodeCluster(host[3]);
    return { node: host[1] + host[2], encoded: host[3], name, cluster: classify(name) };
  }
  const bare = /^sn-([a-z0-9-]+)$/.exec(s);
  if (bare) {
    const name = decodeCluster(bare[1]);
    return { node: null, encoded: bare[1], name, cluster: classify(name) };
  }
  if (!NAME_RE.test(s) || s.startsWith("-") || s.endsWith("-")) return null;
  return { node: null, encoded: encodeCluster(s), name: s, cluster: classify(s) };
}

export const buildHost = (name: string, node = "rr1") =>
  `${node}---sn-${encodeCluster(name)}.googlevideo.com`;

export type RegexScope = "cluster" | "operator" | "location";

// Encoded chars are [a-z0-9-] only, so they need no regex escaping.
export function buildRegex(info: GgcInfo, scope: RegexScope): string {
  const c = info.cluster;
  let sn = info.encoded;
  if (scope === "operator" && c.kind === "offnet") {
    sn = `${encodeCluster(c.isp + "-")}[a-z0-9]+`;
  } else if (scope === "location" && c.kind === "offnet") {
    sn = `[a-z0-9]+-${encodeCluster(c.iata)}[a-z0-9]+`;
  } else if (scope === "location" && c.kind === "lc") {
    sn = `${encodeCluster("lc" + c.iata)}[a-z0-9]-[a-z0-9]+`;
  } else if (scope === "location" && c.kind === "onnet") {
    sn = `${encodeCluster(c.iata)}[a-z0-9]+`;
  }
  return `^r+[0-9]+(---|\\.)sn-${sn}\\.googlevideo\\.com$`;
}
