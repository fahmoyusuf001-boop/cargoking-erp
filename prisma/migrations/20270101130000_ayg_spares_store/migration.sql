-- AYG AUTO SPARES. Additive only. Existing users gain an unused manager flag.
ALTER TABLE "User" ADD COLUMN "sparesManager" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "SpareStore" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SpareStore_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SparePart" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "reorderLevel" INTEGER NOT NULL DEFAULT 0,
    "barcode" TEXT,
    "costKes" INTEGER NOT NULL DEFAULT 0,
    "sellPriceKes" INTEGER NOT NULL DEFAULT 0,
    "pendingSellPriceKes" INTEGER,
    "pendingPriceById" TEXT,
    "pendingPriceAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SparePart_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SparePart_code_key" ON "SparePart"("code");

CREATE TABLE "SpareStock" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "partId" TEXT NOT NULL,
    "qty" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "SpareStock_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SpareStock_storeId_partId_key" ON "SpareStock"("storeId", "partId");

CREATE TABLE "SpareSupplier" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "balanceKes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SpareSupplier_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpareCustomer" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "balanceKes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SpareCustomer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SparePurchaseOrder" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ORDERED',
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SparePurchaseOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SparePurchaseLine" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "partId" TEXT NOT NULL,
    "qtyOrdered" INTEGER NOT NULL,
    "qtyReceived" INTEGER NOT NULL DEFAULT 0,
    "unitCostKes" INTEGER NOT NULL,
    CONSTRAINT "SparePurchaseLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpareReceipt" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "invoiceMime" TEXT,
    "invoiceName" TEXT,
    "invoiceBytes" BYTEA,
    "receivedById" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SpareReceipt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpareReceiptLine" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "partId" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "unitCostKes" INTEGER NOT NULL,
    CONSTRAINT "SpareReceiptLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpareIssue" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "truckId" TEXT,
    "plate" TEXT NOT NULL,
    "jobCardNo" TEXT,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "payMode" TEXT NOT NULL,
    "duplicateHold" BOOLEAN NOT NULL DEFAULT false,
    "duplicateOk" BOOLEAN NOT NULL DEFAULT false,
    "requestedById" TEXT NOT NULL,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SpareIssue_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SpareIssue_plate_createdAt_idx" ON "SpareIssue"("plate", "createdAt");
CREATE INDEX "SpareIssue_status_createdAt_idx" ON "SpareIssue"("status", "createdAt");

CREATE TABLE "SpareIssueLine" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "partId" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "unitCostKes" INTEGER NOT NULL DEFAULT 0,
    "unitPriceKes" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "SpareIssueLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SparePayment" (
    "id" TEXT NOT NULL,
    "customerId" TEXT,
    "supplierId" TEXT,
    "amountKes" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "recordedById" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SparePayment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpareStockCount" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "countedById" TEXT NOT NULL,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SpareStockCount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpareStockCountLine" (
    "id" TEXT NOT NULL,
    "countId" TEXT NOT NULL,
    "partId" TEXT NOT NULL,
    "systemQty" INTEGER NOT NULL,
    "countedQty" INTEGER NOT NULL,
    CONSTRAINT "SpareStockCountLine_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "SpareStock" ADD CONSTRAINT "SpareStock_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "SpareStore"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpareStock" ADD CONSTRAINT "SpareStock_partId_fkey" FOREIGN KEY ("partId") REFERENCES "SparePart"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SparePurchaseOrder" ADD CONSTRAINT "SparePurchaseOrder_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "SpareStore"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SparePurchaseOrder" ADD CONSTRAINT "SparePurchaseOrder_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "SpareSupplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SparePurchaseLine" ADD CONSTRAINT "SparePurchaseLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "SparePurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SparePurchaseLine" ADD CONSTRAINT "SparePurchaseLine_partId_fkey" FOREIGN KEY ("partId") REFERENCES "SparePart"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SpareReceipt" ADD CONSTRAINT "SpareReceipt_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "SparePurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SpareReceipt" ADD CONSTRAINT "SpareReceipt_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "SpareStore"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SpareReceiptLine" ADD CONSTRAINT "SpareReceiptLine_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "SpareReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpareIssue" ADD CONSTRAINT "SpareIssue_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "SpareStore"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SpareIssue" ADD CONSTRAINT "SpareIssue_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "SpareCustomer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SpareIssue" ADD CONSTRAINT "SpareIssue_truckId_fkey" FOREIGN KEY ("truckId") REFERENCES "Truck"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SpareIssueLine" ADD CONSTRAINT "SpareIssueLine_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "SpareIssue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpareIssueLine" ADD CONSTRAINT "SpareIssueLine_partId_fkey" FOREIGN KEY ("partId") REFERENCES "SparePart"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SparePayment" ADD CONSTRAINT "SparePayment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "SpareCustomer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SparePayment" ADD CONSTRAINT "SparePayment_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "SpareSupplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SpareStockCount" ADD CONSTRAINT "SpareStockCount_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "SpareStore"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SpareStockCountLine" ADD CONSTRAINT "SpareStockCountLine_countId_fkey" FOREIGN KEY ("countId") REFERENCES "SpareStockCount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpareStockCountLine" ADD CONSTRAINT "SpareStockCountLine_partId_fkey" FOREIGN KEY ("partId") REFERENCES "SparePart"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
