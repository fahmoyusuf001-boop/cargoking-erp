from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer
from reportlab.lib.units import mm
import sys
out = sys.argv[1]
st = getSampleStyleSheet()
b = st["BodyText"].clone("b", fontSize=9, leading=11.5, spaceAfter=2)
h = st["Heading3"].clone("h", fontSize=10.5, spaceBefore=5, spaceAfter=2, textColor="#1F4E78")
t = st["Title"].clone("t", fontSize=15, spaceAfter=4)
P = lambda x, s=b: Paragraph(x, s)
el = [P("Duty Calculator – staff guide (1 page)", t),
 P("<b>Open it:</b> on the host PC double-click <b>Start Duty Calculator.bat</b> (keep the black window open). On any other PC or phone on the same Wi-Fi/LAN, type the address shown at the top of the screen (<i>Open from other devices: http://192.168.x.x:8765</i>). Enter the office PIN and your initials. No internet? It still works – the top bar just says <i>Offline</i>."),
 P("1. Shipment details and rates", h),
 P("Fill Consignee, BL, <b>Container size/count</b> (e.g. 2x40, 1x20+2x40 – No. of containers fills itself),  Invoice No. and date. Check the <b>exchange rate</b> (B6), <b>total freight</b> (B7), VAT 16%, IDF/RDL 4.5% (change if needed), default specific duty (B10) and MSS 1.5 (B11). No insurance: CV = FOB + freight; freight is shared by weight."),
 P("2. Load the packing list", h),
 P("Click <b>Choose File</b> and pick the supplier's packing list (.xlsx, .xls or .et). The lines, gross weights, CBM, and invoice amounts / HS codes (if the file has an invoice sheet) come in automatically. Wrong sheet? Pick another in <b>Sheet</b>. Wrong columns? Click <b>Fix columns…</b>, choose the right columns and press the button – the app remembers this supplier's layout next time."),
 P("3. Check every line in the workings grid (yellow = you type)", h),
 P("• <b>HS code</b>: start typing a code or a word – a list from the EAC tariff and our past sheets pops up.<br/>"
   "• <b>FOB</b>: choose per line – <i>Invoice</i> (amount from the invoice), <i>Typed</i>, <i>USD/kg × GW</i> (the last USD/kg used for that HS is suggested) or <i>USD/unit × Qty</i>.<br/>"
   "• <b>Duty %</b> (0/10/25/35/45 or type), <b>Spec USD/t</b> (0 = use B10; the higher of specific and % is charged), <b>Excise %</b> or <b>Excise spec. amount</b> with Basis kg/unit (the amount replaces the %), <b>EIP %</b>.<br/>"
   "• Merge or split lines: tick them and use <b>Merge selected</b> / <b>Split line</b>. The total weight is checked against the packing list.<br/>"
   "• All amounts and the payment summary update as you type. <b>Optional formulas:</b> start a number box with <b>=</b>, e.g. <i>=3.6*QTY</i> or type <i>=3.6*</i> and click the Qty cell, then Enter; red = error."),
 P("4. Comments / checks box (below the workings)", h),
 P("The app checks as you type and writes comments such as <i>“Line 4: HS 9403 does not apply to GLASS CUPS – 9403 is furniture. Confirm (suggest 70132800)”</i>. For each one either press <b>Apply suggestion</b>, fix the line yourself, or press <b>Keep mine (confirm)</b> and type your initials. Notes about rate history are folded under “notes”. Use the <b>Staff note</b> box for anything the boss should read. All comments, confirmations and the note are printed under the totals on the Excel and PDF."),
 P("5. Export and save", h),
 P("Press <b>Export Excel + PDF</b>. You get the normal template (formulas intact, containers and payable per container filled) named like <i>MSINGIFULL-2X40-MIF-004 ACD DUTY 2.6M.xlsx</i> plus a PDF – click to download, then send as usual. Copies stay in the <i>data\\output</i> folder on the host. <b>Save</b> keeps the job to reopen later with <b>Open saved</b>. The rates you used are remembered for next time."),
 P("6. Confirm IDF DUTY (from a KRA IDF)", h),
 P("Press <b>Confirm IDF DUTY</b> and choose the IDF PDF. Items, HS codes, quantities, FOB, invoice, importer, seller and the <b>exchange rate (B6)</b> are filled in; the net mass is used as GW (type gross weights if you have them, or confirm). The IDF has no container size, so <b>type the freight (USD) or the container size</b> in the orange box. Check the comments box, then export as usual."),
 P("7. Cross Check ACD (read-only)", h),
 P("Press <b>Cross Check ACD</b> and choose a completed sheet – our Excel template (.xlsx/.xls) or its PDF. The app recalculates it and shows a verdict: <b>ALL MATCH</b> (within KES 0.50) or <b>N differences</b>, with each different figure, the difference and the likely reason (formula typed over, VAT 0 on solar, rounded PDF inputs, a row that could not be read …). Nothing on your sheet is changed. Download the report as PDF or Excel. <b>Freight:</b> if B7 does not match the containers (40ft USD 3,000, 20ft USD 2,000) you get a check to fix or confirm – B7 is never changed by the app."),
 P("8. Current rates (today's Kenya duty and excise)", h),
 P("The app checks every line against <b>Current rates</b>: the EAC CET 2022 book plus the latest EAC Gazette stays/amendments for Kenya (Gazette No. 16 of 30 June 2026, e.g. furniture 9403 at 45%) and Finance Act excise. A line that differs gets <i>“Furniture 9403: current rate 45% ID + 30% excise (you entered 35%, no excise) — confirm”</i>. Nothing is changed – fix the line or confirm. Rates from old sheets are marked <i>old rate</i>. When a rate changes, press <b>Current rates</b> on the host PC, find the HS code, edit ID % / excise / source and press <b>Save current rates</b>. <b>Tiles/glass:</b> the % is charged; each line shows <i>“… or USD 3/sqm … — confirm SQM quantity”</i>: check the SQM by hand."),
 P("Good to know", h),
 P("• The app never changes the template maths; it only warns. If it disagrees with you and you are sure, confirm with your initials.<br/>"
   "• VAT-exempt solar: set VAT (B8) to 0. More than 25 lines is fine (rows are added to the Excel).<br/>"
   "• <b>Loose Cargo</b> tab: loose packing list (Excel, PDF or photo – check orange cells), costs, quotation PDF.<br/>"
   "• Address: top of the host screen. Firewall blocked? Run <i>Allow other PCs (run as administrator).bat</i> on the host."),
]
SimpleDocTemplate(out, pagesize=A4, leftMargin=14 * mm, rightMargin=14 * mm, topMargin=11 * mm, bottomMargin=10 * mm).build(el)
