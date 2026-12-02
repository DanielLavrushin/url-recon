// Run: node --experimental-strip-types scripts/ggc.check.ts
import { parseGgc, buildHost, buildRegex, decodeCluster, encodeCluster, segments } from "../src/utils/ggc.ts";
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
eq(buildRegex(v, "cluster"), "^r+[0-9]+(---|\\.)sn-8ph2xajvh-n8vs\\.googlevideo\\.com$");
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
const places = iata as unknown as Places;
eq(place(places, "SVO"), ["Moscow", "RU"]);
eq(place(places, "par"), ["Paris", "FR"]); // metro code, not an airport
eq(place(places, "zzz"), null);
eq(place(null, "svo"), null);
eq(countryName("DE"), "Germany");
console.log("ggc ok");
