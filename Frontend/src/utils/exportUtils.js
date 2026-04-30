import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

// ─────────────────────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────────────────────
const ORG_NAME     = "NATIONAL NEPHROLOGY HOSPITAL";
const ORG_ADDRESS  = "No. 12, Hospital Road, Colombo 10, Sri Lanka";
const ORG_CONTACT  = "Tel: +94 11 234 5678  |  Email: info@nnhospital.lk";
const BRAND_COLOR  = [26, 35, 126];   // deep blue  [r, g, b]
const ACCENT_COLOR = [63, 81, 181];   // lighter blue
const MUTED        = [120, 120, 120];
const DARK         = [33, 33, 33];

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────
const formatHeader = (key) =>
    key
        .replace(/_/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());

const formatCellValue = (val) => {
    if (val === null || val === undefined) return "-";
    if (typeof val === "boolean") return val ? "Yes" : "No";
    // Try to detect ISO date strings and format them nicely
    if (typeof val === "string" && /^\d{4}-\d{2}-\d{2}(T[\d:.Z+-]+)?$/.test(val)) {
        try {
            return new Date(val).toLocaleString("en-GB", {
                day: "2-digit", month: "short", year: "numeric",
                hour: "2-digit", minute: "2-digit"
            });
        } catch {
            return val;
        }
    }
    return String(val);
};

const formatDateValue = (val) => {
    if (!val) return "-";
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(val))) {
        // date-only  e.g. 2025-06-01
        try {
            return new Date(val + "T00:00:00").toLocaleDateString("en-GB", {
                day: "2-digit", month: "short", year: "numeric"
            });
        } catch { return val; }
    }
    return formatCellValue(val);
};

/**
 * Draw the standard letterhead on the current jsPDF page.
 * Returns the Y coordinate right after the decorative line.
 */
const drawLetterhead = (doc, title) => {
    const pageW = doc.internal.pageSize.getWidth();

    // ── Hospital Name ──────────────────────────────────────────────────────
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.setTextColor(...BRAND_COLOR);
    doc.text(ORG_NAME, pageW / 2, 20, { align: "center" });

    // ── Address ────────────────────────────────────────────────────────────
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...MUTED);
    doc.text(ORG_ADDRESS, pageW / 2, 27, { align: "center" });
    doc.text(ORG_CONTACT, pageW / 2, 32, { align: "center" });

    // ── Full-width divider ─────────────────────────────────────────────────
    doc.setDrawColor(...BRAND_COLOR);
    doc.setLineWidth(0.6);
    doc.line(14, 36, pageW - 14, 36);

    // ── Report title ───────────────────────────────────────────────────────
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(...DARK);
    doc.text(title, pageW / 2, 44, { align: "center" });

    // ── Issue metadata row ─────────────────────────────────────────────────
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    const refNo    = `Ref: #${Date.now().toString().slice(-8)}`;
    const issued   = `Issued: ${new Date().toLocaleString("en-GB", { day:"2-digit", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit" })}`;
    doc.text(refNo, 14, 51);
    doc.text(issued, pageW - 14, 51, { align: "right" });

    // ── Thin secondary divider ─────────────────────────────────────────────
    doc.setDrawColor(200, 200, 200);
    doc.setLineWidth(0.3);
    doc.line(14, 54, pageW - 14, 54);

    return 58; // tableStartY
};

/**
 * Draw the footer + signature block on every page.
 */
const drawFooterAndSignature = (doc, finalY) => {
    const pageCount = doc.internal.getNumberOfPages();
    const pageW     = doc.internal.pageSize.getWidth();
    const pageH     = doc.internal.pageSize.getHeight();

    for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);

        // ── Signature block (last page only) ──────────────────────────────
        if (i === pageCount) {
            const sigY = Math.min(Math.max(finalY + 20, pageH - 55), pageH - 40);

            // thin top rule for the signature zone
            doc.setDrawColor(200, 200, 200);
            doc.setLineWidth(0.3);
            doc.line(14, sigY - 4, pageW - 14, sigY - 4);

            // Prepared By
            doc.setDrawColor(100, 100, 100);
            doc.setLineWidth(0.4);
            doc.line(20, sigY + 14, 80, sigY + 14);
            doc.setFont("helvetica", "normal");
            doc.setFontSize(8);
            doc.setTextColor(80, 80, 80);
            doc.text("Prepared By", 50, sigY + 19, { align: "center" });

            // Authorized Signature
            doc.line(pageW - 80, sigY + 14, pageW - 20, sigY + 14);
            doc.text("Authorized Signature", pageW - 50, sigY + 19, { align: "center" });
            doc.setTextColor(...MUTED);
            doc.setFontSize(7.5);
            doc.text("(Director / Store Manager)", pageW - 50, sigY + 24, { align: "center" });
        }

        // ── Footer bar ────────────────────────────────────────────────────
        doc.setDrawColor(...BRAND_COLOR);
        doc.setLineWidth(0.5);
        doc.line(14, pageH - 14, pageW - 14, pageH - 14);

        doc.setFont("helvetica", "italic");
        doc.setFontSize(7.5);
        doc.setTextColor(...MUTED);
        doc.text(
            "This is an electronically generated official report — no physical seal required unless specified.",
            pageW / 2, pageH - 9, { align: "center" }
        );
        doc.text(`Page ${i} of ${pageCount}`, pageW - 14, pageH - 9, { align: "right" });
        doc.text(ORG_NAME, 14, pageH - 9);
    }
};

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Export an array of objects to a neat, formally-formatted CSV.
 * Includes BOM so Excel opens it correctly, proper header labels,
 * and formatted date values.
 */
export const exportToCSV = (data, filename, title) => {
    try {
        if (!data || !data.length) {
            console.warn("exportToCSV: no data to export");
            return;
        }

        const headers    = Object.keys(data[0]);
        const issuedAt   = new Date().toLocaleString("en-GB", {
            day: "2-digit", month: "short", year: "numeric",
            hour: "2-digit", minute: "2-digit"
        });

        // ─── Metadata rows ─────────────────────────────────────────────────
        const lines = [];
        lines.push(`"${ORG_NAME}"`);
        lines.push(`"${ORG_ADDRESS}"`);
        lines.push(`"${ORG_CONTACT}"`);
        lines.push(""); // blank separator
        lines.push(`"Report:","${title}"`);
        lines.push(`"Generated:","${issuedAt}"`);
        lines.push(`"Total Records:","${data.length}"`);
        lines.push(""); // blank separator

        // ─── Column headers ────────────────────────────────────────────────
        lines.push(headers.map(h => `"${formatHeader(h)}"`).join(","));

        // ─── Data rows ─────────────────────────────────────────────────────
        data.forEach((row) => {
            const values = headers.map((h) => {
                const raw = row[h];
                const formatted = /date|timestamp|created|updated|approved/i.test(h)
                    ? formatDateValue(raw)
                    : formatCellValue(raw);
                return `"${String(formatted).replace(/"/g, '""')}"`;
            });
            lines.push(values.join(","));
        });

        // ─── BOM + download ────────────────────────────────────────────────
        // \uFEFF = UTF-8 BOM so Excel opens it correctly
        const csvContent = "\uFEFF" + lines.join("\r\n");
        const blob       = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url        = URL.createObjectURL(blob);
        const link       = document.createElement("a");
        link.href        = url;
        link.download    = `${filename}_${new Date().toISOString().slice(0, 10)}.csv`;
        link.style.visibility = "hidden";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

    } catch (err) {
        console.error("CSV Export Error:", err);
        throw err;
    }
};

/**
 * Export an array of objects to a formally-formatted PDF with letterhead,
 * styled table, signature block, and footer on every page.
 */
export const exportToPDF = (data, filename, title) => {
    try {
        if (!data || !data.length) {
            console.warn("exportToPDF: no data to export");
            return;
        }

        const doc       = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        const tableStartY = drawLetterhead(doc, title);

        const headers = Object.keys(data[0]);
        const colHeaders = headers.map(h => formatHeader(h));
        const body = data.map(row =>
            headers.map(h => {
                const raw = row[h];
                return /date|timestamp|created|updated|approved/i.test(h)
                    ? formatDateValue(raw)
                    : formatCellValue(raw);
            })
        );

        autoTable(doc, {
            head: [colHeaders],
            body: body,
            startY: tableStartY,
            theme: "striped",
            headStyles: {
                fillColor: BRAND_COLOR,
                textColor: [255, 255, 255],
                fontSize: 9,
                fontStyle: "bold",
                halign: "center",
                cellPadding: { top: 4, bottom: 4, left: 3, right: 3 },
            },
            bodyStyles: {
                fontSize: 8.5,
                cellPadding: { top: 3, bottom: 3, left: 3, right: 3 },
                textColor: DARK,
                valign: "middle",
            },
            alternateRowStyles: {
                fillColor: [245, 247, 255],
            },
            columnStyles: {
                // Make all columns wrap nicely
                0: { cellWidth: "auto" },
            },
            tableLineColor: [220, 220, 220],
            tableLineWidth: 0.2,
            margin: { top: tableStartY, left: 14, right: 14, bottom: 35 },
            didDrawPage: () => {
                // Re-draw letterhead on continuation pages
            },
            willDrawCell: (hookData) => {
                // Highlight "approved" status cells
                if (hookData.section === "body") {
                    const cellText = String(hookData.cell.text).toLowerCase();
                    if (cellText === "approved") {
                        doc.setTextColor(22, 101, 52);
                        doc.setFont("helvetica", "bold");
                    } else if (cellText === "rejected") {
                        doc.setTextColor(153, 27, 27);
                        doc.setFont("helvetica", "bold");
                    } else if (cellText === "pending") {
                        doc.setTextColor(120, 53, 15);
                        doc.setFont("helvetica", "bold");
                    }
                }
            },
        });

        const finalY = (doc.lastAutoTable?.finalY || tableStartY) + 10;
        drawFooterAndSignature(doc, finalY);

        const blobUrl = doc.output("bloburl");
        window.open(blobUrl, "_blank");

    } catch (err) {
        console.error("PDF Export Error:", err);
        throw err;
    }
};

/**
 * Excel-compatible .xls export.
 */
export const exportToExcel = (data, filename, title) => {
    try {
        if (!data || !data.length) {
            console.warn("exportToExcel: no data to export");
            return;
        }

        const headers = Object.keys(data[0]);
        const rows = data
            .map((row) =>
                `<tr>${headers
                    .map((h) => `<td>${String(row[h] ?? "").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</td>`)
                    .join("")}</tr>`
            )
            .join("");

        const html = `<html><head><meta charset="UTF-8"/><title>${title}</title></head>
<body>
<h2>${ORG_NAME}</h2>
<h3>${title}</h3>
<p>Generated: ${new Date().toLocaleString()}</p>
<table border="1" cellpadding="6" cellspacing="0">
  <thead><tr>${headers.map((h) => `<th style="background:#1a237e;color:#fff;">${formatHeader(h)}</th>`).join("")}</tr></thead>
  <tbody>${rows}</tbody>
</table>
</body></html>`;

        const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8" });
        const url  = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href     = url;
        link.download = `${filename}_${Date.now()}.xls`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

    } catch (err) {
        console.error("Excel Export Error:", err);
        throw err;
    }
};

// ─────────────────────────────────────────────────────────────────────────────
// PURCHASE ORDER – dedicated PDF export
// ─────────────────────────────────────────────────────────────────────────────
export const exportPurchaseOrderPDF = (data, supplierName, filename, purchaseDate = null, specialNote = null) => {
    try {
        if (!data || !data.length) {
            console.warn("exportPurchaseOrderPDF: no data");
            return;
        }

        const doc   = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
        const pageW = doc.internal.pageSize.getWidth();

        // ── PURCHASE ORDER title ───────────────────────────────────────────
        doc.setFont("helvetica", "bold");
        doc.setFontSize(20);
        doc.setTextColor(...BRAND_COLOR);
        doc.text("PURCHASE ORDER", pageW / 2, 18, { align: "center" });

        // ── Hospital name / contact ────────────────────────────────────────
        doc.setFontSize(12);
        doc.setTextColor(...ACCENT_COLOR);
        doc.text(ORG_NAME, pageW / 2, 26, { align: "center" });

        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(...MUTED);
        doc.text(ORG_ADDRESS, pageW / 2, 32, { align: "center" });
        doc.text(ORG_CONTACT, pageW / 2, 37, { align: "center" });

        // ── Divider ────────────────────────────────────────────────────────
        doc.setDrawColor(...BRAND_COLOR);
        doc.setLineWidth(0.6);
        doc.line(14, 41, pageW - 14, 41);

        // ── Supplier / Ref / Date row ──────────────────────────────────────
        const issued = new Date().toLocaleString("en-GB", { day:"2-digit", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit" });

        doc.setFont("helvetica", "bold");
        doc.setFontSize(9);
        doc.setTextColor(...DARK);
        doc.text("Supplier:", 14, 49);
        doc.setFont("helvetica", "normal");
        doc.text(supplierName, 34, 49);

        doc.setTextColor(...MUTED);
        doc.setFontSize(8);
        doc.text(`Ref: #PO-${Date.now().toString().slice(-8)}`, 14, 55);
        doc.text(`Issued: ${issued}`, pageW - 14, 55, { align: "right" });

        let tableStartY = 62;

        // ── Optional purchase date & note ──────────────────────────────────
        if (purchaseDate || specialNote) {
            doc.setDrawColor(210, 210, 210);
            doc.setLineWidth(0.3);
            doc.line(14, 59, pageW - 14, 59);

            let infoY = 65;
            if (purchaseDate) {
                doc.setFont("helvetica", "bold");
                doc.setFontSize(8.5);
                doc.setTextColor(...DARK);
                doc.text("Purchase Date:", 14, infoY);
                doc.setFont("helvetica", "normal");
                doc.text(
                    new Date(purchaseDate).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" }),
                    48, infoY
                );
                infoY += 6;
            }
            if (specialNote) {
                doc.setFont("helvetica", "bold");
                doc.setFontSize(8.5);
                doc.setTextColor(...DARK);
                doc.text("Special Note:", 14, infoY);
                doc.setFont("helvetica", "italic");
                doc.setTextColor(80, 80, 80);
                const splitNote = doc.splitTextToSize(specialNote, 130);
                doc.text(splitNote, 48, infoY);
                infoY += splitNote.length * 4.5 + 2;
            }
            tableStartY = infoY + 3;
        }

        // ── Data table ─────────────────────────────────────────────────────
        const headers    = Object.keys(data[0]);
        const colHeaders = headers.map(h => formatHeader(h));
        const body       = data.map(row =>
            headers.map(h => {
                const raw = row[h];
                return /date|timestamp|created|updated/i.test(h)
                    ? formatDateValue(raw)
                    : formatCellValue(raw);
            })
        );

        autoTable(doc, {
            head: [colHeaders],
            body: body,
            startY: tableStartY,
            theme: "striped",
            headStyles: {
                fillColor: BRAND_COLOR,
                textColor: [255, 255, 255],
                fontSize: 9,
                fontStyle: "bold",
                halign: "center",
                cellPadding: { top: 4, bottom: 4, left: 3, right: 3 },
            },
            bodyStyles: {
                fontSize: 8.5,
                cellPadding: { top: 3, bottom: 3, left: 3, right: 3 },
                textColor: DARK,
            },
            alternateRowStyles: { fillColor: [245, 247, 255] },
            tableLineColor: [220, 220, 220],
            tableLineWidth: 0.2,
            margin: { left: 14, right: 14, bottom: 35 },
        });

        const finalY = (doc.lastAutoTable?.finalY || tableStartY) + 10;
        drawFooterAndSignature(doc, finalY);

        window.open(doc.output("bloburl"), "_blank");

    } catch (err) {
        console.error("Purchase Order PDF Export Error:", err);
        throw err;
    }
};
