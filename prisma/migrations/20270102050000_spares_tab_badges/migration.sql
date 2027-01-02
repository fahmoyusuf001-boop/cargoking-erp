-- Indexes for role-aware pending counts on the AYG AUTO SPARES tab row.
CREATE INDEX "SparePurchaseOrder_status_deletedAt_idx" ON "SparePurchaseOrder"("status", "deletedAt");
CREATE INDEX "SpareIssue_invoiceStatus_deletedAt_idx" ON "SpareIssue"("invoiceStatus", "deletedAt");
CREATE INDEX "SpareIssueLine_handedOverAt_idx" ON "SpareIssueLine"("handedOverAt");
CREATE INDEX "SpareIssueLine_noOldPart_noOldPartApproved_idx" ON "SpareIssueLine"("noOldPart", "noOldPartApproved");
CREATE INDEX "SparePart_pendingSellPriceKes_idx" ON "SparePart"("pendingSellPriceKes");
CREATE INDEX "SpareStockCount_status_deletedAt_idx" ON "SpareStockCount"("status", "deletedAt");
CREATE INDEX "TyreCheckLine_mismatch_idx" ON "TyreCheckLine"("mismatch");
