import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import { CROSS_CHECK_ORIGINALS_REQUIRED, crossCheckOriginalsError } from "../src/lib/crosscheck-originals";

const dutyFetch = vi.fn();

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/server/duty-host", () => ({ dutyFetch: (...args: unknown[]) => dutyFetch(...args) }));
vi.mock("@/server/previous-values", () => ({ rememberPreviousRows: vi.fn(async () => undefined) }));
vi.mock("@/server/acd-compare", () => ({ rememberComparisons: vi.fn(async () => undefined) }));
vi.mock("@/server/price-check", () => ({ checkDeclaredPrice: vi.fn(async () => ({ advisory: "" })) }));

function form(parts: { packing?: boolean; invoice?: boolean; plReason?: string; invoiceReason?: string }) {
  const data = new FormData();
  data.set("file", new File(["acd"], "sheet.xlsx"));
  if (parts.packing) data.set("packingList", new File(["pl"], "packing.xlsx"));
  if (parts.invoice) data.set("invoice", new File(["inv"], "invoice.pdf"));
  if (parts.plReason) data.set("plReason", parts.plReason);
  if (parts.invoiceReason) data.set("invoiceReason", parts.invoiceReason);
  return data;
}

describe("Cross Check ACD originals", () => {
  beforeEach(() => {
    dutyFetch.mockReset();
    dutyFetch.mockImplementation(async () => new Response(JSON.stringify({ file: "sheet.xlsx", source: "xlsx", lines: [], header: {} }), { status: 200, headers: { "content-type": "application/json" } }));
  });

  it("rejects a check when both the Original PL and the Original Invoice are Not provided", () => {
    expect(crossCheckOriginalsError(form({ plReason: "Not provided", invoiceReason: "Not provided" }))).toBe(CROSS_CHECK_ORIGINALS_REQUIRED);
    expect(crossCheckOriginalsError(form({}))).toBe(CROSS_CHECK_ORIGINALS_REQUIRED);
  });

  it("allows the Original PL when the invoice is Not provided, and the invoice when the PL is Not provided", () => {
    expect(crossCheckOriginalsError(form({ packing: true, invoiceReason: "Not provided" }))).toBeNull();
    expect(crossCheckOriginalsError(form({ invoice: true, plReason: "Not provided" }))).toBeNull();
  });

  it("returns 400 from the Cross Check API when both originals are missing, and accepts either one", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["CUSTOMS"]));
    const { POST } = await import("../src/app/api/customs/engine/[[...path]]/route");
    const ctx = { params: Promise.resolve({ path: ["crosscheck"] }) };

    const bothMissing = await POST(new Request("http://local/api/customs/engine/crosscheck", { method: "POST", body: form({ plReason: "Not provided", invoiceReason: "Not provided" }) }), ctx);
    expect(bothMissing.status).toBe(400);
    expect(await bothMissing.json()).toEqual({ error: CROSS_CHECK_ORIGINALS_REQUIRED });
    expect(dutyFetch).not.toHaveBeenCalled();

    const packingOnly = await POST(new Request("http://local/api/customs/engine/crosscheck", { method: "POST", body: form({ packing: true, invoiceReason: "Not provided" }) }), ctx);
    expect(packingOnly.status).toBe(200);
    expect(dutyFetch).toHaveBeenCalled();

    dutyFetch.mockClear();
    const invoiceOnly = await POST(new Request("http://local/api/customs/engine/crosscheck", { method: "POST", body: form({ invoice: true, plReason: "Not provided" }) }), ctx);
    expect(invoiceOnly.status).toBe(200);
    expect(dutyFetch).toHaveBeenCalled();
  });
});
