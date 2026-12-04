/**
 * 保守的最后一公里运营商允许列表（org / ISP / ASN）。
 *
 * 只在正面命中时表示「较像家宽」：地址更像住宅或移动运营商，
 * 不表示线路独占、不表示更干净。住宅代理池的出口只要运营商证据对得上，
 * 也可以标成较像家宽——那是地址类型，不是线路成色。
 *
 * 拿不准就保持沉默（调用方不会给类型标签）。故意不收：
 * - 过境 / 批发品牌。它们由 matchesTransitNetwork 标成疑似机房，不靠「global」这种泛词
 * - 名字像电信、实际常做企业或混合业务的，例如单独的 PCCW、
 *   NTT Communications / NTT Docomo Business（AS4713 同时覆盖 OCN 和企业，
 *   没有 OCN 等零售字样时不标）。「business / enterprise」本身也不当成机房
 * - IDC / 托管品牌（Chief、Hetzner 等）。机房关键词另由 inferHosting 处理；
 *   机房或过境优先于家宽。
 *
 * 匹配的是 ipwho.is / api.ip.sb / geojs 已经返回的 org、ISP、ASN 文本。
 * 若调用方手里已有 rDNS，可以当作额外字段传进来。这里不发起新的网络请求。
 */

/** 名字里出现这些词时，不当成最后一公里（即便 ASN 在表内）。 */
const NOT_LAST_MILE =
  /\b(?:global|wholesale|transit|enterprise|business|international|idc)\b|\bctidc\b|colocation/;

/**
 * 只收录把握较高、且用户在港/日/美/新/台等常见落地里会见到的零售 ASN。
 * 不收录：AS3491 PCCW Global、AS4515 PCCW Business、AS9381 HKBN Enterprise、
 * AS4713（OCN 与企业混在同一 ASN）、AS701 Verizon 过境、AS2497 IIJ。
 */
const LAST_MILE_ASNS = new Set<number>([
  // 香港零售
  4760, // HKT Limited / Netvigator
  9269, // HKBN
  10103, // HK Broadband Network（HKBN 零售下游）
  9908, // i-CABLE
  38819, // HKCSL 移动（HKT 的移动网，零售）
  17924, // SmarTone Mobile Communications，香港零售移动
  // 日本零售（不含 AS4713：OCN 与企业混在同一 ASN）
  17676, // SoftBank
  2516, // KDDI
  9605, // NTT DOCOMO
  2527, // So-net / Sony Network Communications
  2518, // BIGLOBE，日本消费宽带
  9824, // J:COM / Jupiter Telecommunications，日本有线电视零售
  4685, // ASAHI Net，日本零售 ISP
  17511, // OPTAGE（关西 eo），零售光纤
  // 美国零售
  7922, // Comcast
  20115, // Charter
  20001, // Charter 另一零售 ASN
  12271, // Charter Communications
  10796, // Time Warner Cable，零售有线，现属 Charter
  11426, // Time Warner Cable
  11351, // Road Runner，TWC 零售
  22773, // Cox
  7018, // AT&T Internet
  20057, // AT&T Mobility，零售移动。不是 AS701（UUNET 过境）
  22394, // Verizon Wireless / Cellco
  19262, // Verizon Online / Fios 住宅。不是 Verizon Business
  5650, // Frontier
  6128, // Optimum / Cablevision
  30036, // Mediacom
  6079, // RCN / Astound 住宅有线
  209, // CenturyLink 零售
  16591, // Google Fiber
  21928, // T-Mobile USA
  // 新加坡 / 台湾
  3758, // SingNet
  4657, // StarHub
  4773, // M1 / MobileOne，新加坡零售移动
  3462, // 中华电信 / HiNet
  9674, // 远传 Far EasTone，台湾零售移动
  24158, // 台湾大哥大 Taiwan Mobile，零售移动
  // 其他常见零售
  4134, // 中国电信 CHINANET
  4837, // 中国联通
  9808, // 中国移动 CMNET（不是 China Mobile International）
  3320, // Deutsche Telekom
  2856, // BT 零售
  5089, // Virgin Media
  13285, // TalkTalk
  5607, // Sky UK
  1221, // Telstra
  4804, // Optus
  4764, // Aussie Broadband
  577, // Bell Canada
  812, // Rogers
  852, // Telus
  6327, // Shaw
  5769, // Videotron
  1136, // KPN
  33915, // Ziggo
  3215, // Orange France
  12322, // Free / Proxad
  15557, // SFR
  5410, // Bouygues
  4766, // Korea Telecom
  9318, // SK Broadband
  9644, // SK Telecom，韩国零售移动
  17858, // LG U+，韩国零售移动/光纤
]);

/** 零售品牌。短词用词边界，避免卷进别的组织名。 */
const LAST_MILE_NAMES: RegExp[] = [
  // 香港
  /\bhkt\b/,
  /hong kong telecommunications/,
  /netvigator/,
  /pccw-hkt/,
  /pccw ims/,
  /\bhkbn\b/,
  /hong kong broadband/,
  /i[- ]?cable/,
  /smartone/,
  /hutchison telephone/,
  /\b3hk\b/,
  /3 hong kong/,
  /china mobile hong kong/,
  /\bcmhk\b/,
  /hkcsl/,
  // 日本：不匹配光秃的 NTT / NTT Communications
  /softbank/,
  /\bkddi\b/,
  /docomo/,
  /\bocn\b/,
  /\bjcom\b|j:com/,
  /jupiter telecommunications/,
  /biglobe/,
  /so-net|sony network communications/,
  /asahi[- ]net/,
  /optage/,
  /\bplala\b/,
  /rakuten mobile/,
  /\bqtnet\b/,
  // 美国
  /comcast/,
  /xfinity/,
  /charter communications/,
  /time warner/,
  /\bspectrum\b/,
  /cox communications/,
  /at&t/,
  /verizon (?:fios|online|wireless)/,
  /cellco/,
  /centurylink|century ?link/,
  /\bqwest\b/,
  /frontier communications/,
  /\boptimum\b|cablevision/,
  /mediacom/,
  /wideopenwest/,
  /rcn telecom|\bastound\b/,
  /google fiber/,
  /t-?mobile/,
  /starlink/,
  // 新加坡 / 台湾
  /singtel|singnet|singapore telecommunications/,
  /starhub/,
  /mobileone|\bm1 limited\b/,
  /myrepublic/,
  /viewqwest/,
  /chunghwa|\bhinet\b/,
  /fareastone|far eastone|far easytone/,
  /taiwan mobile/,
  /\bkbro\b/,
  /\bseednet\b/,
  // 其他常见零售
  /china telecom|\bchinanet\b/,
  /china unicom/,
  /china mobile/,
  /deutsche telekom|\bt-online\b/,
  /virgin media/,
  /talktalk|talk talk/,
  /british telecommunications|\bbt broadband\b|\bbt internet\b/,
  /\bkpn\b/,
  /\bziggo\b/,
  /france telecom|orange s\.a|orange france/,
  /proxad|\bfree\.fr\b/,
  /\bsfr\b/,
  /bouygues/,
  /telstra/,
  /\boptus\b/,
  /aussie broadband/,
  /tpg (?:telecom|internet)/,
  /rogers (?:communications|cable)/,
  /bell canada|bell mobility/,
  /\btelus\b/,
  /shaw communications/,
  /vid[eé]otron/,
  /korea telecom|\bkt corporation\b|\bkt corp\b/,
  /sk broadband|sk telecom/,
  /lg u\+|lg uplus|lguplus/,
  /vodafone (?:gmbh|deutschland|germany|kabel)/,
  /unitymedia/,
];

function blobOf(fields: (string | null | undefined)[]): string {
  return fields
    .map((field) => (typeof field === "string" ? field.trim() : ""))
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function asnsIn(blob: string): number[] {
  const found: number[] = [];
  const re = /\bas\s*(\d+)\b/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(blob)) !== null) {
    const n = Number(match[1]);
    if (Number.isFinite(n) && n > 0) found.push(n);
  }
  return found;
}

/**
 * org / ISP / ASN / 已有 rDNS 是否像最后一公里零售运营商。
 * 过境、批发、IDC 字样直接否决。没命中返回 false，调用方应保持无标签。
 */
export function matchesLastMileIsp(...fields: (string | null | undefined)[]): boolean {
  const blob = blobOf(fields);
  if (!blob) return false;
  if (NOT_LAST_MILE.test(blob)) return false;
  if (asnsIn(blob).some((asn) => LAST_MILE_ASNS.has(asn))) return true;
  return LAST_MILE_NAMES.some((re) => re.test(blob));
}

/**
 * 明确的过境 / 批发网络。命中后标「疑似机房」，证据句是「组织名指向过境或批发网络」。
 * 只收认得出的品牌和 ASN。单独出现 business / enterprise / global 不算。
 */
const TRANSIT_ASNS = new Set<number>([
  3491, // PCCW Global，香港过境，不是 HKT 零售（AS4760）
  174, // Cogent
  3356, // Level 3 / Lumen
  6939, // Hurricane Electric
  2914, // NTT America
  1299, // Arelion（原 Telia Carrier）
  6453, // Tata Communications，国际批发
  3257, // GTT
  6461, // Zayo
  701, // UUNET / Verizon Business 过境。不是 Verizon Fios（AS19262）
  58453, // China Mobile International，批发，不是 CMHK / CMNET
  9304, // HGC Global Communications，香港批发
]);

const TRANSIT_NAMES: RegExp[] = [
  /pccw global/,
  /\bcogent\b/,
  /\blumen\b/,
  /level\s*3/,
  /hurricane electric/,
  /ntt america/,
  /\barelion\b/,
  /telia carrier/,
  /tata communications/,
  /\bgtt\b/,
  /\bzayo\b/,
  /\buunet\b/,
  /verizon business/,
  /china mobile international/,
  /hutchison global/,
  /hgc global/,
];

/** org / ISP / ASN 是否明确是过境或批发网络。 */
export function matchesTransitNetwork(...fields: (string | null | undefined)[]): boolean {
  const blob = blobOf(fields);
  if (!blob) return false;
  if (asnsIn(blob).some((asn) => TRANSIT_ASNS.has(asn))) return true;
  return TRANSIT_NAMES.some((re) => re.test(blob));
}
