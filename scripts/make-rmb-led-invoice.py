#!/usr/bin/env python3
"""Recreate AYG's Chinese RMB LED invoice/packing list as a test fixture."""
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, Border, Side, PatternFill
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "tests" / "fixtures" / "rmb-led-invoice-packing.xlsx"


def main():
    wb = Workbook()
    ws = wb.active
    ws.title = "Invoice"
    ws.merge_cells("A1:J1")
    ws["A1"] = "COMMERCIAL INVOICE / PACKING LIST  发票 / 装箱单"
    ws["A1"].font = Font(bold=True, size=14)
    ws.merge_cells("A2:J2")
    ws["A2"] = "Currency: RMB  人民币    PRICE--RMB / AMOUNT--RMB"

    headers = ["品牌", "品名", "型号", "QTY", "PRICE--RMB", "AMOUNT--RMB", "CTN", "SIZE", "WEIGHT", "CBM"]
    for col, title in enumerate(headers, 1):
        cell = ws.cell(4, col, title)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1F4E78")
        cell.alignment = Alignment(horizontal="center")

    rows = [
        ("BILAL", "LED panel 18W round", "18W-R", 1020, 3.5, 34, "69*20.5*50", "8.7/9.5KG", (69, 20.5, 50)),
        ("BILAL", "LED panel 19W SQ", "19W-SQ", 300, 4.1, 30, "69*20.5*50", "8.7/9.5KG", (69, 20.5, 50)),
        ("DESIGNER", "LED panel 24W round", "DS-3625RLP-1", 15460, 6.3, 773, "47.5 X 17.5 X 52 CM", "7 /7.5KG", (47.5, 17.5, 52)),
        ("DESIGNER", "LED panel 24W round", "DS-3625RLP-1B", 10080, 6.3, 504, "47.5 X 17.5 X 52 CM", "7/7.5KG", (47.5, 17.5, 52)),
    ]
    thin = Border(
        left=Side(style="thin"), right=Side(style="thin"), top=Side(style="thin"), bottom=Side(style="thin")
    )
    for i, (brand, name, model, qty, price, ctn, size, weight, dims) in enumerate(rows):
        r = 5 + i
        ws.cell(r, 1, brand)
        ws.cell(r, 2, name)
        ws.cell(r, 3, model)
        ws.cell(r, 4, qty)
        ws.cell(r, 5, price)
        ws.cell(r, 6, f"=D{r}*E{r}")
        ws.cell(r, 7, ctn)
        ws.cell(r, 8, size)
        ws.cell(r, 9, weight)
        l, w, h = dims
        ws.cell(r, 10, f"=G{r}*{l}*{w}*{h}/1000000")
        for c in range(1, 11):
            ws.cell(r, c).border = thin

    ws.merge_cells("A5:A6")
    ws.merge_cells("A7:A8")
    ws.merge_cells("B7:B8")
    ws["A5"].alignment = Alignment(vertical="center")
    ws["A7"].alignment = Alignment(vertical="center")
    ws["B7"].alignment = Alignment(vertical="center")

    ws["A9"] = "合计"
    ws["D9"] = "=SUM(D5:D8)"
    ws["F9"] = "=SUM(F5:F8)"
    ws["G9"] = "=SUM(G5:G8)"
    ws["J9"] = "=SUM(J5:J8)"
    ws["A9"].font = Font(bold=True)

    for col in range(1, 11):
        ws.column_dimensions[chr(64 + col)].width = 18

    OUT.parent.mkdir(parents=True, exist_ok=True)
    wb.save(OUT)
    print(OUT)


if __name__ == "__main__":
    main()
