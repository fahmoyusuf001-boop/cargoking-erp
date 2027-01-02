import JSZip from "jszip";

const DROP_REL = /\/(comments|vmlDrawing|drawing|image|chart|table|oleObject|ctrlProp|printerSettings)$/i;
const DROP_PART = /^xl\/(comments\/|comments\d+\.xml$|drawings\/|charts\/|tables\/|media\/|embeddings\/|threadedComments\/)/i;

function xmlAttr(tag: string, name: string): string {
  const match = tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`));
  return match?.[1] || "";
}

function resolveZipPath(fromDir: string, target: string): string {
  if (target.startsWith("/")) return target.replace(/^\/+/, "");
  const parts = [...fromDir.split("/").filter(Boolean), ...target.split("/")];
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

function sheetRelsPath(sheetPath: string): string {
  const slash = sheetPath.lastIndexOf("/");
  const dir = slash >= 0 ? sheetPath.slice(0, slash) : "";
  const file = slash >= 0 ? sheetPath.slice(slash + 1) : sheetPath;
  return `${dir}/_rels/${file}.rels`;
}

function rewriteRelationships(xml: string, keep: (tag: string) => boolean): string {
  const tags = [...xml.matchAll(/<Relationship\b[^>]*\/?>/g)].map((match) => match[0]).filter(keep);
  const open = xml.match(/<Relationships\b[^>]*>/)?.[0] || '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
  return `${open}${tags.join("")}</Relationships>`;
}

/** Keep the first worksheet values. Drop comments, notes, drawings, extra sheets. */
export async function spareImportValuesOnlyWorkbook(buffer: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buffer);
  const workbookXml = await zip.file("xl/workbook.xml")?.async("string");
  const workbookRels = await zip.file("xl/_rels/workbook.xml.rels")?.async("string");
  if (!workbookXml || !workbookRels) throw new Error("The Excel file has no workbook");

  const sheetTags = [...workbookXml.matchAll(/<sheet\b[^>]*\/?>/g)].map((match) => match[0]);
  if (!sheetTags.length) throw new Error("The Excel file has no sheet");
  const firstSheet = sheetTags[0];
  const firstRid = xmlAttr(firstSheet, "r:id") || xmlAttr(firstSheet, "id");
  const relTags = [...workbookRels.matchAll(/<Relationship\b[^>]*\/?>/g)].map((match) => match[0]);
  const firstRel = relTags.find((tag) => xmlAttr(tag, "Id") === firstRid);
  if (!firstRel) throw new Error("The Excel file has no sheet");
  const firstSheetPath = resolveZipPath("xl", xmlAttr(firstRel, "Target"));
  const firstSheetRels = sheetRelsPath(firstSheetPath);

  zip.file("xl/workbook.xml", workbookXml.replace(/<sheets\b[^>]*>[\s\S]*?<\/sheets>/, `<sheets>${firstSheet}</sheets>`));
  zip.file("xl/_rels/workbook.xml.rels", rewriteRelationships(workbookRels, (tag) => {
    const type = xmlAttr(tag, "Type");
    if (/\/worksheet$/i.test(type)) return xmlAttr(tag, "Id") === firstRid;
    return true;
  }));

  const sheetRelsXml = await zip.file(firstSheetRels)?.async("string");
  if (sheetRelsXml) {
    zip.file(firstSheetRels, rewriteRelationships(sheetRelsXml, (tag) => !DROP_REL.test(xmlAttr(tag, "Type"))));
  }

  for (const name of Object.keys(zip.files)) {
    if (zip.files[name]?.dir) continue;
    if (/^xl\/worksheets\/.+\.xml$/i.test(name) && name !== firstSheetPath) zip.remove(name);
    else if (/^xl\/worksheets\/_rels\/.+\.rels$/i.test(name) && name !== firstSheetRels) zip.remove(name);
    else if (DROP_PART.test(name)) zip.remove(name);
  }

  const contentTypes = await zip.file("[Content_Types].xml")?.async("string");
  if (contentTypes) {
    zip.file("[Content_Types].xml", contentTypes.replace(/<Override\b[^>]*\/?>/g, (tag) => {
      const part = xmlAttr(tag, "PartName").replace(/^\//, "");
      if (!part) return tag;
      if (DROP_PART.test(part)) return "";
      if (/^xl\/worksheets\/.+\.xml$/i.test(part) && part !== firstSheetPath) return "";
      return tag;
    }));
  }

  return Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
}
