/** Chinese packing-list headers and goods names used by the Duty Calculator regrouper. */

const CJK = /[\u4e00-\u9fff]/;

export const ZH_DESC = /材料名称|品名|货物名称|商品名称|^名称$|货物|商品/;
export const ZH_SPEC = /规格|型号/;
export const ZH_CTNS = /箱数|件数|包数|箱数\/|总件数/;
export const ZH_TT_KG = /总重量|总毛重|毛重/;
export const ZH_UNIT_KG = /件重量|单重|单位重量/;
export const ZH_TT_CBM = /总体积|总立方/;
export const ZH_CBM = /体积|方数|立方/;
export const ZH_FOB = /金额|总价|货值/;
export const ZH_QTY = /数量/;
export const ZH_HEADER_HINT = /材料名称|品名|货物名称|商品名称|名称|规格|型号|箱数|件数|包数|总重量|毛重|总毛重|件重量|单重|总体积|体积|方数|金额|总价|货值|数量|重量/;

const GLOSSARY: { test: RegExp; en: string; hs?: string }[] = [
  { test: /瓷砖/, en: "Ceramic tiles", hs: "69072100" },
  { test: /钢质入户门|入户门|防盗门/, en: "Steel security doors", hs: "73083000" },
  { test: /安装拉片/, en: "Installation pull tabs", hs: "83024100" },
  { test: /门修色膏/, en: "Door touch-up paste", hs: "32141000" },
  { test: /床垫/, en: "Mattresses", hs: "94042100" },
  { test: /门套/, en: "Door frames", hs: "44182000" },
  { test: /^门$|门 830/, en: "Doors", hs: "44182000" },
  { test: /线条/, en: "Moulding strips", hs: "44189900" },
  { test: /游泳池砂缸|砂缸/, en: "Pool sand filters", hs: "84212100" },
  { test: /循环水泵|水泵/, en: "Circulation pumps", hs: "84137000" },
  { test: /紫外线杀菌灯|杀菌灯/, en: "UV sterilizers", hs: "85437099" },
  { test: /自动投药箱|投药/, en: "Automatic chemical dosers", hs: "84248900" },
  { test: /海绵贴/, en: "Sponge pads", hs: "39269090" },
  { test: /鸭嘴出水瀑布|出水瀑布/, en: "Duckbill waterfall outlets", hs: "73269090" },
  { test: /风动纱幔|纱幔/, en: "Wind-driven sheer curtains", hs: "63039200" },
  { test: /木纹拉纹器/, en: "Wood-grain texturing tools", hs: "82055900" },
  { test: /花篮螺栓|拉紧器/, en: "Turnbuckles", hs: "73181500" },
  { test: /钢丝绳卡扣|卡扣/, en: "Wire rope clips", hs: "73269090" },
  { test: /活套法兰|法兰套件|法兰/, en: "Flange kits", hs: "73079100" },
  { test: /法兰垫片|垫片/, en: "Flange gaskets", hs: "40169300" },
  { test: /螺栓套装|螺栓/, en: "Bolt sets", hs: "73181500" },
  { test: /止回阀/, en: "Check valves", hs: "84813000" },
  { test: /投影仪专用吊顶支架|吊顶支架/, en: "Projector ceiling mounts", hs: "85299000" },
  { test: /投影幕布|幕布/, en: "Projector screens", hs: "90106000" },
  { test: /投影仪/, en: "Projectors", hs: "85286200" },
  { test: /钢丝绳/, en: "PVC-coated steel wire rope", hs: "73121000" },
  { test: /PPR管|ppr管/i, en: "PPR pipes", hs: "39172200" },
  { test: /橡胶地垫|地垫/, en: "Rubber gym mats", hs: "40169100" },
  { test: /扣子/, en: "Fastener buttons", hs: "96062100" },
  { test: /防潮模|防潮膜/, en: "Moisture barrier film", hs: "39201000" },
  { test: /结构胶/, en: "Structural sealant", hs: "32141000" },
  { test: /耐侯胶|耐候胶/, en: "Weatherproof sealant", hs: "32141000" },
  { test: /美纹纸/, en: "Masking tape", hs: "48114100" },
  { test: /水槽/, en: "Sinks", hs: "73241000" },
  { test: /夏凉被/, en: "Summer quilts", hs: "94044000" },
  { test: /被套/, en: "Quilt covers", hs: "63023200" },
  { test: /枕头/, en: "Pillows", hs: "94049000" },
  { test: /李子柒/, en: "Packaged food (Li Ziqi)", hs: "21069090" },
  { test: /米线/, en: "Rice noodles", hs: "19023000" },
  { test: /好巴食/, en: "Packaged snacks", hs: "19059000" },
  { test: /快递/, en: "Courier parcels", hs: "98040000" },
  { test: /台面/, en: "Countertops", hs: "68022100" },
  { test: /切断机绝缘板/, en: "Cutter insulation boards", hs: "85469000" },
  { test: /切断机挡板/, en: "Cutter guards", hs: "84669100" },
  { test: /切断机刀片/, en: "Cutter blades", hs: "82023900" },
  { test: /断路器/, en: "Circuit breakers", hs: "85362000" },
  { test: /火钳/, en: "Fire tongs", hs: "82055100" },
  { test: /螺丝批/, en: "Screwdrivers", hs: "82054000" },
  { test: /安全帽内衬/, en: "Helmet liners", hs: "65070000" },
  { test: /两用扳手|扳手/, en: "Combination wrenches", hs: "82041100" },
  { test: /六角匙/, en: "Hex keys", hs: "82041100" },
  { test: /V型轮/, en: "V-groove wheels", hs: "73269090" },
  { test: /铸钢地轮|地轮/, en: "Cast-steel floor wheels", hs: "73269090" },
  { test: /内外丝/, en: "Threaded pipe fittings", hs: "73079900" },
  { test: /尖咀钳|尖嘴钳/, en: "Long-nose pliers", hs: "82032000" },
  { test: /机油/, en: "Engine oil", hs: "27101981" },
  { test: /挂衣杆/, en: "Clothes hanging rods", hs: "83024100" },
  { test: /有格胶板/, en: "Compartment plastic boards", hs: "39269090" },
  { test: /钳形表/, en: "Clamp meters", hs: "90303100" },
  { test: /表笔/, en: "Test probes", hs: "90309000" },
  { test: /三爪拉码|二爪拉码|拉码/, en: "Gear pullers", hs: "82055900" },
  { test: /毛巾架/, en: "Towel racks", hs: "83024100" },
];

export function looksLikeChineseHeader(text: string) {
  return ZH_HEADER_HINT.test(text);
}

export function englishGoodsName(desc: string, descCn = "") {
  const primary = (desc || descCn).trim();
  const blob = `${desc} ${descCn}`.trim();
  if (!primary) return "";
  if (!CJK.test(primary) && /[A-Za-z]/.test(primary)) return desc || descCn;
  const hit = GLOSSARY.find((item) => item.test.test(primary) || item.test.test(descCn) || item.test.test(blob));
  if (hit) return hit.en;
  if (CJK.test(desc) && descCn && !CJK.test(descCn)) return descCn;
  return desc || descCn;
}

export function hsForChineseGoods(desc: string, descCn = "") {
  const primary = (desc || descCn).trim();
  return GLOSSARY.find((item) => item.test.test(primary) || item.test.test(descCn) || item.test.test(`${desc} ${descCn}`))?.hs || "";
}

export function moneyAmount(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "boolean") return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "object") {
    const item = value as { result?: unknown; error?: unknown };
    if (item.error != null) return null;
    if (item.result != null) return moneyAmount(item.result);
  }
  const text = String(value).replace(/\u3000/g, " ").replace(/,/g, "").replace(/，/g, "").trim();
  if (!text) return null;
  if (CJK.test(text) && !/^-?\d/.test(text)) return null;
  const cleaned = text
    .replace(/^(?:usd|us\$|\$|rmb|cny|¥|￥|eur|€|aed|inr|kes|ksh)\s*/i, "")
    .replace(/\s*(?:usd|us\$|\$|rmb|cny|¥|￥|eur|€|元)$/i, "")
    .trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}
