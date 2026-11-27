import { Module } from "@nestjs/common";
import { InvoicesController, PaymentsController } from "./payments.controller";
import { PaymentsService } from "./payments.service";
import { ReceiptExportService } from "./receipt-export.service";
import { ReceiptPdfService } from "./receipt-pdf.service";
import { AuditModule } from "../audit/audit.module";

@Module({
  imports: [AuditModule],
  controllers: [PaymentsController, InvoicesController],
  providers: [PaymentsService, ReceiptPdfService, ReceiptExportService],
  exports: [PaymentsService, ReceiptExportService],
})
export class PaymentsModule {}
