// Run: node --experimental-strip-types scripts/ggc.check.ts
import { parseGgc, buildHost, buildRegex, buildAirportRegex, buildLabelsRegex, mappedCluster, isAirportCode, decodeCluster, encodeCluster, segments } from "../src/utils/ggc.ts";
import { countryName, place, type Places } from "../src/utils/iata.ts";
import iata from "../src/data/iata.json" with { type: "json" };

const eq = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} !== ${JSON.stringify(b)}`);
};

eq(decodeCluster("8ph2xajvh-n8vs"), "vimpelcom-svo3");
eq(decodeCluster("q4flrnez"), "dfw28s14");
eq(decodeCluster("aj4g55-52"), "lcfraa-ap");
for (const c of "0123456789abcdefghijklmnopqrstuvwxyz") eq(decodeCluster(encodeCluster(c)), c);

const v = parseGgc("https://RR6---sn-8ph2xajvh-n8vs.googlevideo.com/videoplayback?x=1")!;
eq([v.node, v.name, v.cluster.kind], ["rr6", "vimpelcom-svo3", "offnet"]);
eq(parseGgc("r1.sn-q4flrnez.googlevideo.com.")!.cluster, { kind: "onnet", iata: "dfw", metro: "28", site: "14" });
eq(parseGgc("vimpelcom-svo3")!.encoded, "8ph2xajvh-n8vs");
eq(parseGgc("not a host"), null);
eq(buildHost("vimpelcom-svo3", "rr6"), "rr6---sn-8ph2xajvh-n8vs.googlevideo.com");

const re = (s: string, scope: "cluster" | "operator" | "location") => new RegExp(buildRegex(parseGgc(s)!, scope));
eq(buildRegex(v, "cluster"), "^r+[0-9]+(---|\\.)sn-8ph2xajvh-n8vs\\.(googlevideo\\.com|c\\.youtube\\.com)$");
const yt = parseGgc("RR1---SN-AJ5GO5-5P.C.YOUTUBE.COM")!;
eq([yt.node, yt.domain, yt.name, yt.cluster.kind], ["rr1", "c.youtube.com", "lcarna-ai", "lc"]);
eq(re("vimpelcom-svo3", "cluster").test("rr6---sn-8ph2xajvh-n8vs.c.youtube.com"), true);
eq(re("vimpelcom-svo3", "cluster").test("rr6---sn-8ph2xajvh-n8vs.youtube.com"), false);
eq(parseGgc("rr1---sn-aj5go5-5p.youtube.com"), null);
eq(re("vimpelcom-svo3", "operator").test(buildHost("vimpelcom-led1", "rr12")), true);
eq(re("vimpelcom-svo3", "operator").test(buildHost("mts-svo1")), false);
eq(re("vimpelcom-svo3", "location").test(buildHost("mts-svo1")), true);
eq(re("dfw28s14", "location").test("r3.sn-" + encodeCluster("dfw06s02") + ".googlevideo.com"), true);
eq(re("dfw28s14", "location").test(buildHost("dfwnet-dfw1")), false);
for (const h of ["rr6---sn-8ph2xajvh-n8vs.googlevideo.com", "rr3---sn-4g5lznl6.googlevideo.com", "sn-aj4g55-52", "rr3.sn-aj5goc-5j.googlevideo.com"]) {
  const i = parseGgc(h)!;
  eq(segments(i.name, i.cluster).map((s) => s.enc).join(""), i.encoded);
}
eq(segments("fra24s25", parseGgc("fra24s25")!.cluster).map((s) => s.label), ["airport", "metro", "site"]);
eq(parseGgc("rr3.sn-aj5goc-5j.googlevideo.com")!.cluster, { kind: "lc", iata: "arn", unit: "b", suffix: "ac" });
eq(parseGgc("lcfraa-ap")!.cluster.kind, "lc");
eq(parseGgc("vimpelcom-svo3")!.cluster.kind, "offnet");
eq(re("lcarnb-ac", "location").test(buildHost("lcarnc-xy", "rr9")), true);
eq(re("lcarnb-ac", "location").test(buildHost("lcfraa-ap")), false);
const svo = new RegExp(buildAirportRegex("SVO"));
for (const n of ["vimpelcom-svo3", "mts-svo12", "svo05s12", "lcsvoa-ap"]) eq([n, svo.test(buildHost(n, "rr4"))], [n, true]);
eq(svo.test("r2.sn-" + encodeCluster("svo05s12") + ".c.youtube.com"), true);
for (const n of ["vimpelcom-led1", "dme01s02", "lcarnb-ac", "svoboda-led1"]) eq([n, svo.test(buildHost(n))], [n, false]);
const two = new RegExp(buildLabelsRegex([encodeCluster("vimpelcom-svo3"), encodeCluster("mts-svo1")]));
for (const [n, want] of [["vimpelcom-svo3", true], ["mts-svo1", true], ["mts-svo12", false]] as const) eq([n, two.test(buildHost(n, "rr7"))], [n, want]);
eq(mappedCluster("94.189.12.34 => tdc-cph5 (94.189.0.0/17)"), "tdc-cph5");
eq(mappedCluster("2a00:1450::1 => FRA16S25 (2a00:1450::/32)\n"), "fra16s25");
eq(mappedCluster("rr1---sn-8ph2xajvh-n8vs.googlevideo.com"), null);
eq([isAirportCode(" Svo "), isAirportCode("svo1"), isAirportCode("sv")], [true, false, false]);
const places = iata as unknown as Places;
eq(place(places, "SVO"), ["Moscow", "RU"]);
eq(place(places, "par"), ["Paris", "FR"]); // metro code, not an airport
eq(place(places, "zzz"), null);
eq(place(null, "svo"), null);
eq(countryName("DE"), "Germany");
console.log("ggc ok");
