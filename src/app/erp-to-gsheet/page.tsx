
"use client";

import { ChangeEvent, DragEvent, useRef, useState } from "react";
import ExcelJS from "exceljs";

import {
    ArrowDownToLine,
    Check,
    CheckCircle2,
    Copy,
    RefreshCw,
    ShieldCheck,
    UploadCloud,
    X,
} from "lucide-react";

import Navbar from "@/components/Navbar";

type OutputRow = {
    date: string;
    materialDesc: string;
    materialCode: string;
    materialModel: string;
    incomingQty: number | string;
    sampleQty: number | string;
    ngQty: number | string;
    result: string;
    ppm: string;
    defectName: string;
    customerName: string;
    inspectorName: string;
    inputBy: string;
    shift: string;
};

type InspectorSetting = {
    originalName: string;
    editedName: string;
    shift: string;
};

const OUTPUT_HEADERS = [
    "Date",
    "Material Desc",
    "Material Code",
    "Material Model",
    "Incoming/Inspection Qty",
    "Sample Qty",
    "NG Qty",
    "Result",
    "PPM",
    "Defect Name",
    "Customer Name",
    "Inspector Name",
    "Input by",
    "Shift",
];

const HEADER_ALIASES: Record<keyof OutputRow, string[]> = {
    date: ["date"],
    materialDesc: ["material desc", "material description"],
    materialCode: ["material code", "material part code", "part code"],
    materialModel: ["material model", "model"],
    incomingQty: [
        "incoming/inspection qty",
        "incoming inspection qty",
        "inspection qty",
    ],
    sampleQty: ["sample qty", "sampling qty"],
    ngQty: ["ng qty", "reject qty"],
    result: ["result"],
    ppm: ["ppm"],
    defectName: ["defect name", "defect"],
    customerName: ["customer name", "customer"],
    inspectorName: ["inspector name", "inspector"],
    inputBy: ["input by", "inputby"],
    shift: ["shift"],
};

const REQUIRED_KEYS: (keyof OutputRow)[] = [
    "date",
    "materialDesc",
    "materialCode",
    "materialModel",
    "incomingQty",
    "sampleQty",
    "ngQty",
    "defectName",
    "inspectorName",
    "customerName",
];

const MATERIAL_DESC_MAP: Record<string, string> = {
    "3136.613.04P": "FAN NON GCC",
    "3136.613.04R": "FAN GCC",
    "3135.104.04S": "SHROUD ASSY GCC",
    "3135.104.04P": "SHROUD ASSY NON GCC",
};

const CUSTOMER_NAME_MAP: Record<string, string> = {
    "PT.HYUNDAI MOTOR MANUFACTURING INDONESIA": "HMMI",
    "PT.APM HYUNDAI TRANSYS INDONESIA": "AHTI",
    "PT.ROBERT BOSCH AUTOMOTIVE": "BOSCH",
    "PT.APM ARMADA AUTOPARTS": "AAA",
    "PT.DAECHANG AUTOMOTIVE INDONESIA": "DAECHANG",
    "PT.SUMMIT SEOYON AUTOMOTIVE INDONESIA": "SSA",
};

const EXCLUDED_CUSTOMERS = [
    "SAMSUNG ELECTRONICS HCMC CE COMPLEX CO., LTD.",
    "MEXPIA S.A DE C.V. BLVD.INSURGENTES 20252.",
    "SAMSUNG ELECTRONICS HCMC CE COMPLEX CO., LTD",
    "SAMSUNG ELECTRONICS EGYPT S.A.E",
    "SAMSUNG ELETRONICA DA AMAZONIA LTDA",
];

const CUSTOMER_PRIORITY: Record<string, number> = {
    AHTI: 1,
    DAECHANG: 2,
    AAA: 3,
    SSA: 4,
    BOSCH: 5,
    HMMI: 6,
};

function normalizeHeader(value: unknown): string {
    return String(value ?? "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");
}

function cleanNumber(value: number): number {
    return Number(value.toFixed(6));
}

function normalizeQty(value: unknown): number | string {
    if (value === null || value === undefined || value === "") {
        return 0;
    }

    if (typeof value === "number") {
        return Number.isFinite(value)
            ? cleanNumber(Math.abs(value) >= 1000 ? value / 1000 : value)
            : "";
    }

    if (typeof value === "object" && value !== null && "result" in value) {
        return normalizeQty((value as { result: unknown }).result);
    }

    let raw = String(value).trim();

    if (!raw) {
        return 0;
    }

    raw = raw.replace(/\s/g, "").replace(/[^\d,.-]/g, "");

    if (raw.includes(".") && raw.includes(",")) {
        raw = raw.replace(/\./g, "").replace(",", ".");
    } else if (raw.includes(",")) {
        raw = raw.replace(",", ".");
    } else if (/^-?\d{1,3}(\.\d{3})+$/.test(raw)) {
        raw = raw.replace(/\./g, "");
    }

    const parsed = Number(raw);

    if (!Number.isFinite(parsed)) {
        return String(value);
    }

    return cleanNumber(parsed / 1000);
}

function cellToText(value: unknown): string {
    if (value === null || value === undefined) {
        return "";
    }

    if (value instanceof Date) {
        const yyyy = value.getFullYear();
        const mm = String(value.getMonth() + 1).padStart(2, "0");
        const dd = String(value.getDate()).padStart(2, "0");

        return `${yyyy}-${mm}-${dd}`;
    }

    if (typeof value === "object") {
        if ("text" in value) {
            return String(
                (value as { text: unknown }).text ?? ""
            );
        }

        if ("result" in value) {
            return cellToText(
                (value as { result: unknown }).result
            );
        }

        if ("richText" in value) {
            return (
                (value as {
                    richText: { text: string }[];
                }).richText ?? []
            )
                .map((part) => part.text)
                .join("");
        }
    }

    return String(value).trim();
}

// ==========================================
// CUSTOMER FUNCTIONS
// ==========================================

function normalizeCustomerText(value: unknown): string {
    return cellToText(value)
        .replace(/\s+/g, " ")
        .trim()
        .toUpperCase()
        .replace(/^PT\.\s*/, "PT.");
}

function isExcludedCustomer(value: unknown): boolean {
    const customer = normalizeCustomerText(value);

    return EXCLUDED_CUSTOMERS.some(
        (excluded) => customer === normalizeCustomerText(excluded)
    );
}

function normalizeCustomerName(value: unknown): string {
    const customerName = cellToText(value)
        .replace(/\s+/g, " ")
        .trim();

    const normalized = normalizeCustomerText(customerName);

    return CUSTOMER_NAME_MAP[normalized] ?? customerName;
}

// ==========================================
// DEFECT FUNCTIONS
// ==========================================

function normalizeDefectName(value: unknown): string {
    const text = cellToText(value).trim();

    if (/^NO\s+DEF{1,2}ECT$/i.test(text)) {
        return "";
    }

    return text;
}

// ==========================================
// INSPECTOR FUNCTIONS
// ==========================================

function normalizeInspectorName(value: unknown): string {
    const name = cellToText(value).trim();
    const separatorIndex = name.indexOf("_");

    if (separatorIndex < 0) return name;

    const prefix = name.slice(0, separatorIndex).trim();

    return prefix || name;
}

// ==========================================
// QUANTITY FUNCTIONS
// ==========================================

// NG Qty dibagi 1000.
function normalizeNgQty(value: unknown): number | string {
    const parsed = parseQtyForComparison(value);

    if (parsed === null) return cellToText(value);

    return cleanNumber(parsed / 1000);
}

// Mengubah nilai Qty mentah menjadi angka sebelum dibagi 1000.
function parseQtyForComparison(value: unknown): number | null {
    if (value === null || value === undefined || value === "") {
        return 0;
    }

    if (typeof value === "number") {
        return Number.isFinite(value) ? value : null;
    }

    if (typeof value === "object" && value !== null && "result" in value) {
        return parseQtyForComparison(
            (value as { result: unknown }).result
        );
    }

    let raw = cellToText(value).trim();

    if (!raw) {
        return 0;
    }

    raw = raw.replace(/\s/g, "").replace(/[^\d,.-]/g, "");

    if (raw.includes(".") && raw.includes(",")) {
        raw = raw.replace(/\./g, "").replace(",", ".");
    } else if (/^-?\d{1,3}(\.\d{3})+$/.test(raw)) {
        raw = raw.replace(/\./g, "");
    } else if (raw.includes(",")) {
        raw = raw.replace(",", ".");
    }

    const parsed = Number(raw);

    return Number.isFinite(parsed) ? parsed : null;
}

function formatQtyForWarning(value: number): string {
    return new Intl.NumberFormat("id-ID", {
        maximumFractionDigits: 6,
    }).format(value);
}

// ==========================================
// EXCEL HEADER FUNCTIONS
// ==========================================

function findHeaderRow(sheet: ExcelJS.Worksheet) {
    const scanLimit = Math.min(sheet.rowCount, 30);

    for (let rowNumber = 1; rowNumber <= scanLimit; rowNumber++) {
        const row = sheet.getRow(rowNumber);
        const values = row.values as unknown[];
        const normalized = values.map(normalizeHeader);

        const hasDate = normalized.includes("date");
        const hasMaterialCode = normalized.includes("material code");
        const hasDefect = normalized.includes("defect name");

        if (hasDate && hasMaterialCode && hasDefect) {
            return { rowNumber, row };
        }
    }

    return null;
}

function makeHeaderMap(headerRow: ExcelJS.Row) {
    const map: Partial<Record<keyof OutputRow, number>> = {};

    headerRow.eachCell((cell, columnNumber) => {
        const header = normalizeHeader(cell.value);

        (Object.keys(HEADER_ALIASES) as (keyof OutputRow)[]).forEach(
            (key) => {
                if (HEADER_ALIASES[key].includes(header)) {
                    map[key] = columnNumber;
                }
            }
        );
    });

    return map;
}

function getCell(row: ExcelJS.Row, column?: number): unknown {
    if (!column) {
        return "";
    }

    return row.getCell(column).value;
}

// ==========================================
// DATE FUNCTIONS
// ==========================================

function formatDate(value: unknown): string {
    if (value instanceof Date) {
        return cellToText(value);
    }

    if (typeof value === "number") {
        const date = new Date(
            Date.UTC(1899, 11, 30) + value * 86400000
        );

        return date.toISOString().slice(0, 10);
    }

    return cellToText(value);
}

function dateToTimestamp(value: string): number {
    const text = String(value ?? "").trim();

    if (!text) {
        return Number.POSITIVE_INFINITY;
    }

    let year: number;
    let month: number;
    let day: number;

    let match = text.match(
        /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/
    );

    if (match) {
        year = Number(match[1]);
        month = Number(match[2]);
        day = Number(match[3]);
    } else {
        match = text.match(
            /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/
        );

        if (match) {
            day = Number(match[1]);
            month = Number(match[2]);
            year = Number(match[3]);
        } else {
            const parsed = new Date(text);

            return Number.isNaN(parsed.getTime())
                ? Number.POSITIVE_INFINITY
                : parsed.getTime();
        }
    }

    const timestamp = new Date(year, month - 1, day).getTime();
    const check = new Date(timestamp);

    if (
        Number.isNaN(timestamp) ||
        check.getFullYear() !== year ||
        check.getMonth() !== month - 1 ||
        check.getDate() !== day
    ) {
        return Number.POSITIVE_INFINITY;
    }

    return timestamp;
}

// ==========================================
// PARSE WORKBOOK
// ==========================================

type ParseWorkbookResult = {
    rows: OutputRow[];
    warning: string;
};

async function parseWorkbook(
    file: File,
    inputBy: string
): Promise<ParseWorkbookResult> {
    const workbook = new ExcelJS.Workbook();
    const buffer = await file.arrayBuffer();

    await workbook.xlsx.load(buffer);

    const worksheet = workbook.worksheets[0];

    if (!worksheet) {
        throw new Error("File Excel tidak memiliki worksheet.");
    }

    const header = findHeaderRow(worksheet);

    if (!header) {
        throw new Error(
            "Header tidak ditemukan. Pastikan file memiliki kolom Date, Material Code, dan Defect Name."
        );
    }

    const headerMap = makeHeaderMap(header.row);

    // Defect Qty opsional dan hanya digunakan untuk validasi.
    let defectQtyColumn: number | undefined;

    header.row.eachCell((cell, columnNumber) => {
        const headerName = normalizeHeader(cell.value);

        if (
            ["defect qty", "defect quantity"].includes(headerName)
        ) {
            defectQtyColumn = columnNumber;
        }
    });

    const missing = REQUIRED_KEYS.filter(
        (key) => !headerMap[key]
    );

    if (missing.length) {
        const labels: Record<keyof OutputRow, string> = {
            date: "Date",
            materialDesc: "Material Desc",
            materialCode: "Material Code",
            materialModel: "Material Model",
            incomingQty: "Incoming/Inspection Qty",
            sampleQty: "Sample Qty",
            ngQty: "NG Qty",
            result: "Result",
            ppm: "PPM",
            defectName: "Defect Name",
            customerName: "Customer Name",
            inspectorName: "Inspector Name",
            inputBy: "Input by",
            shift: "Shift",
        };

        throw new Error(
            `Kolom wajib tidak ditemukan: ${missing
                .map((key) => labels[key])
                .join(", ")}`
        );
    }

    const rows: OutputRow[] = [];
    const validationIssues: string[] = [];
    const qtyMismatchIssues: string[] = [];

    for (
        let rowNumber = header.rowNumber + 1;
        rowNumber <= worksheet.rowCount;
        rowNumber++
    ) {
        const row = worksheet.getRow(rowNumber);

        // ==========================================
        // MATERIAL CODE & MATERIAL DESC MAPPING
        // ==========================================

        const materialCode = cellToText(
            getCell(row, headerMap.materialCode)
        );

        const originalMaterialDesc = cellToText(
            getCell(row, headerMap.materialDesc)
        );

        const normalizedMaterialCode = materialCode
            .trim()
            .toUpperCase();

        let materialDesc = originalMaterialDesc;

        // PRIORITAS 1: Mapping FAN dan SHROUD.
        if (MATERIAL_DESC_MAP[normalizedMaterialCode]) {
            materialDesc = MATERIAL_DESC_MAP[normalizedMaterialCode];
        }

        // PRIORITAS 2: Mapping O/S REAR VIEW MIRROR LH.
        else if (
            normalizedMaterialCode.startsWith("87610-I7") ||
            normalizedMaterialCode.startsWith("87610-I6")
        ) {
            materialDesc = "O/S REAR VIEW MIRROR LH";
        }

        // PRIORITAS 3: Mapping O/S REAR VIEW MIRROR RH.
        else if (
            normalizedMaterialCode.startsWith("87620-I7") ||
            normalizedMaterialCode.startsWith("87620-I6")
        ) {
            materialDesc = "O/S REAR VIEW MIRROR RH";
        }

        const rawCustomerName = getCell(
            row,
            headerMap.customerName
        );

        // Abaikan baris yang tidak memiliki Material Code dan Material Desc.
        if (!materialCode && !materialDesc) {
            continue;
        }

        // Hapus seluruh baris jika Customer Name kosong.
        if (!cellToText(rawCustomerName).trim()) {
            continue;
        }

        // Hapus customer yang dikecualikan.
        if (isExcludedCustomer(rawCustomerName)) {
            continue;
        }

        // ==========================================
        // DEFECT NAME & NG QTY
        // ==========================================

        const defectName = normalizeDefectName(
            getCell(row, headerMap.defectName)
        );

        const ngQty = normalizeNgQty(
            getCell(row, headerMap.ngQty)
        );

        const ngQtyNumber = Number(
            String(ngQty).trim().replace(",", ".")
        );

        // Defect Name terisi tetapi NG Qty = 0.
        // Hanya pemberitahuan, bukan error.
        if (defectName && ngQtyNumber === 0) {
            validationIssues.push(
                `Baris Excel ${rowNumber}: Date ${formatDate(
                    getCell(row, headerMap.date)
                )}, Material Code ${materialCode}, Defect Name "${defectName}", NG Qty 0`
            );
        }

        // ==========================================
        // VALIDASI NG QTY DAN DEFECT QTY
        // ==========================================

        if (defectQtyColumn !== undefined) {
            const ngQtyRaw = parseQtyForComparison(
                getCell(row, headerMap.ngQty)
            );

            const defectQtyRaw = parseQtyForComparison(
                getCell(row, defectQtyColumn)
            );

            // KEDUA nilai dibagi 1000 sebelum dibandingkan.
            const ngQtyForComparison =
                ngQtyRaw !== null
                    ? ngQtyRaw / 1000
                    : null;

            const defectQtyForComparison =
                defectQtyRaw !== null
                    ? defectQtyRaw / 1000
                    : null;

            if (
                ngQtyForComparison !== null &&
                defectQtyForComparison !== null &&
                Math.abs(
                    ngQtyForComparison - defectQtyForComparison
                ) > 0.000001
            ) {
                qtyMismatchIssues.push(
                    `Baris Excel ${rowNumber}:\n` +
                    `Date: ${formatDate(
                        getCell(row, headerMap.date)
                    )}\n` +
                    `Material Code: ${materialCode}\n` +
                    `NG Qty : ${formatQtyForWarning(
                        ngQtyForComparison
                    )}\n` +
                    `Defect Qty : ${formatQtyForWarning(
                        defectQtyForComparison
                    )}`
                );
            }
        }

        // ==========================================
        // MASUKKAN DATA KE OUTPUT
        // ==========================================

        rows.push({
            date: formatDate(
                getCell(row, headerMap.date)
            ),

            materialDesc,

            materialCode,

            materialModel: cellToText(
                getCell(row, headerMap.materialModel)
            ),

            incomingQty: normalizeQty(
                getCell(row, headerMap.incomingQty)
            ),

            sampleQty: normalizeQty(
                getCell(row, headerMap.sampleQty)
            ),

            ngQty,

            // Result dan PPM selalu kosong.
            result: "",
            ppm: "",

            defectName,

            customerName: normalizeCustomerName(
                rawCustomerName
            ),

            inspectorName: normalizeInspectorName(
                getCell(row, headerMap.inspectorName)
            ),

            inputBy: inputBy.trim().toUpperCase(),

            shift: "",
        });
    }

    if (!rows.length) {
        throw new Error(
            "Tidak ada baris data yang bisa dikonversi setelah proses filter customer."
        );
    }

    // ==========================================
    // SORTING DATA
    // ==========================================

    rows.sort((a, b) => {
        const dateDifference =
            dateToTimestamp(a.date) -
            dateToTimestamp(b.date);

        if (dateDifference !== 0) {
            return dateDifference;
        }

        return (
            (CUSTOMER_PRIORITY[a.customerName] ?? 999) -
            (CUSTOMER_PRIORITY[b.customerName] ?? 999)
        );
    });

    // ==========================================
    // WARNING / NOTIFICATION
    // ==========================================

    const warningSections: string[] = [];

    if (validationIssues.length > 0) {
        warningSections.push(
            [
                `Ditemukan ${validationIssues.length} data perlu diperiksa: Defect Name terisi, tetapi NG Qty = 0.`,
                ...validationIssues.slice(0, 20),
                ...(validationIssues.length > 20
                    ? [
                        `...dan ${validationIssues.length - 20} baris lainnya.`,
                    ]
                    : []),
            ].join("\n")
        );
    }

    if (qtyMismatchIssues.length > 0) {
        warningSections.push(
            [
                `Ditemukan ${qtyMismatchIssues.length} data dengan NG Qty dan Defect Qty tidak sama.`,
                ...qtyMismatchIssues.slice(0, 20),
                ...(qtyMismatchIssues.length > 20
                    ? [
                        `...dan ${qtyMismatchIssues.length - 20} baris lainnya.`,
                    ]
                    : []),
            ].join("\n")
        );
    }

    const warning =
        warningSections.length > 0
            ? warningSections.join("\n\n") +
              "\n\nSilakan periksa kembali data tersebut pada file Excel."
            : "";

    return { rows, warning };
}

// ==========================================
// DISPLAY FUNCTION
// ==========================================

function displayValue(value: string | number): string {
    if (typeof value === "number") {
        return new Intl.NumberFormat("id-ID", {
            maximumFractionDigits: 6,
        }).format(value);
    }

    return value;
}

// ==========================================
// MAIN COMPONENT
// ==========================================

export default function Home() {
    const inputRef = useRef<HTMLInputElement>(null);

    const [file, setFile] = useState<File | null>(null);
    const [rows, setRows] = useState<OutputRow[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [warning, setWarning] = useState("");
    const [dragging, setDragging] = useState(false);
    const [sheetName] = useState("Converted Data");
    const [inputBy, setInputBy] = useState("");
    const [copied, setCopied] = useState(false);

    const [inspectorSettings, setInspectorSettings] =
        useState<InspectorSetting[]>([]);

    // Terapkan nama Inspector dan Shift ke seluruh baris terkait.
    const previewRows = rows.map((row) => {
        const setting = inspectorSettings.find(
            (item) =>
                item.originalName.toUpperCase() ===
                row.inspectorName.toUpperCase()
        );

        return {
            ...row,
            inspectorName:
                setting?.editedName ?? row.inspectorName,
            shift: setting?.shift ?? "",
        };
    });

    // ==========================================
    // PROCESS FILE
    // ==========================================

    async function processFile(selectedFile: File) {
        setError("");
        setWarning("");
        setRows([]);
        setInspectorSettings([]);

        if (!selectedFile.name.toLowerCase().endsWith(".xlsx")) {
            setFile(null);

            setError(
                "Format belum didukung. Silakan upload file .xlsx (Excel Workbook)."
            );

            return;
        }

        if (!inputBy.trim()) {
            setFile(null);

            setError(
                "Input by wajib diisi sebelum upload file Excel."
            );

            return;
        }

        setFile(selectedFile);
        setBusy(true);

        try {
            const result = await parseWorkbook(
                selectedFile,
                inputBy.trim().toUpperCase()
            );

            setRows(result.rows);
            setWarning(result.warning);

            // Buat satu pengaturan untuk setiap Inspector unik.
            const uniqueInspectors = Array.from(
                new Map(
                    result.rows
                        .map((row) => row.inspectorName.trim())
                        .filter(Boolean)
                        .map(
                            (name) => [
                                name.toUpperCase(),
                                name,
                            ] as const
                        )
                ).values()
            );

            setInspectorSettings(
                uniqueInspectors.map((name) => ({
                    originalName: name,
                    editedName: name,
                    shift: "",
                }))
            );
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Terjadi kesalahan saat membaca file."
            );

            setFile(null);
        } finally {
            setBusy(false);
        }
    }

    // ==========================================
    // UPLOAD EVENTS
    // ==========================================

    function onInputChange(
        event: ChangeEvent<HTMLInputElement>
    ) {
        const selected = event.target.files?.[0];

        if (selected) {
            void processFile(selected);
        }

        event.target.value = "";
    }

    function onDrop(event: DragEvent<HTMLDivElement>) {
        event.preventDefault();
        setDragging(false);

        const selected = event.dataTransfer.files?.[0];

        if (selected) {
            void processFile(selected);
        }
    }

    // ==========================================
    // COPY PREVIEW
    // ==========================================

    async function copyPreviewData() {
        if (!rows.length) return;

        // Copy data tanpa header kolom.
        const data = previewRows.map((row) => [
            row.date,
            row.materialDesc,
            row.materialCode,
            row.materialModel,
            displayValue(row.incomingQty),
            displayValue(row.sampleQty),
            row.ngQty,
            row.result,
            row.ppm,
            row.defectName,
            row.customerName,
            row.inspectorName,
            row.inputBy,
            row.shift,
        ]);

        const tsv = data
            .map((row) =>
                row
                    .map((value) =>
                        String(value ?? "")
                            .replace(/\t/g, " ")
                            .replace(/\r?\n/g, " ")
                    )
                    .join("\t")
            )
            .join("\n");

        try {
            await navigator.clipboard.writeText(tsv);

            setError("");
            setCopied(true);

            window.setTimeout(
                () => setCopied(false),
                2000
            );
        } catch {
            setError(
                "Gagal menyalin data. Pastikan website dibuka melalui HTTPS atau localhost, lalu coba kembali."
            );
        }
    }

    // ==========================================
    // DOWNLOAD EXCEL
    // ==========================================

    async function downloadExcel() {
        if (!previewRows.length) {
            return;
        }

        const workbook = new ExcelJS.Workbook();

        workbook.creator = "Excel Converter";
        workbook.created = new Date();

        const worksheet = workbook.addWorksheet(sheetName);

        worksheet.columns = [
            { header: OUTPUT_HEADERS[0], key: "date", width: 14 },
            { header: OUTPUT_HEADERS[1], key: "materialDesc", width: 30 },
            { header: OUTPUT_HEADERS[2], key: "materialCode", width: 22 },
            { header: OUTPUT_HEADERS[3], key: "materialModel", width: 16 },
            { header: OUTPUT_HEADERS[4], key: "incomingQty", width: 24 },
            { header: OUTPUT_HEADERS[5], key: "sampleQty", width: 15 },
            { header: OUTPUT_HEADERS[6], key: "ngQty", width: 12 },
            { header: OUTPUT_HEADERS[7], key: "result", width: 15 },
            { header: OUTPUT_HEADERS[8], key: "ppm", width: 15 },
            { header: OUTPUT_HEADERS[9], key: "defectName", width: 20 },
            { header: OUTPUT_HEADERS[10], key: "customerName", width: 25 },
            { header: OUTPUT_HEADERS[11], key: "inspectorName", width: 24 },
            { header: OUTPUT_HEADERS[12], key: "inputBy", width: 20 },
            { header: OUTPUT_HEADERS[13], key: "shift", width: 14 },
        ];

        previewRows.forEach((item) => {
            worksheet.addRow(item);
        });

        // Styling header.
        const headerRow = worksheet.getRow(1);

        headerRow.height = 25;

        headerRow.eachCell((cell) => {
            cell.font = {
                bold: true,
                color: { argb: "FFFFFFFF" },
            };

            cell.fill = {
                type: "pattern",
                pattern: "solid",
                fgColor: { argb: "FF173B67" },
            };

            cell.alignment = {
                vertical: "middle",
                horizontal: "center",
                wrapText: true,
            };

            cell.border = {
                bottom: {
                    style: "thin",
                    color: { argb: "FFCBD5E1" },
                },
            };
        });

        // Freeze header dan aktifkan filter.
        worksheet.views = [
            { state: "frozen", ySplit: 1 },
        ];

        worksheet.autoFilter = {
            from: "A1",
            to: "N1",
        };

        // Styling baris data.
        worksheet.eachRow((row, rowNumber) => {
            if (rowNumber === 1) {
                return;
            }

            row.alignment = {
                vertical: "middle",
            };

            row.eachCell((cell) => {
                cell.border = {
                    bottom: {
                        style: "hair",
                        color: { argb: "FFE2E8F0" },
                    },
                };
            });
        });

        // Format angka Incoming Qty dan Sample Qty.
        ["E", "F"].forEach((column) => {
            worksheet.getColumn(column).numFmt =
                "#,##0.######";
        });

        const buffer = await workbook.xlsx.writeBuffer();

        const blob = new Blob([buffer], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });

        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");

        anchor.href = url;

        anchor.download = `${
            file?.name.replace(/\.xlsx$/i, "") ?? "data"
        }_converted.xlsx`;

        anchor.click();

        window.setTimeout(
            () => URL.revokeObjectURL(url),
            1000
        );
    }

    // ==========================================
    // RESET
    // ==========================================

    function reset() {
        setFile(null);
        setRows([]);
        setInspectorSettings([]);
        setError("");
        setWarning("");

        if (inputRef.current) {
            inputRef.current.value = "";
        }
    }

    // ==========================================
    // RENDER UI
    // ==========================================

    return (
        <>
            <Navbar />

            <main className="page-shell">
                <section className="hero">
                    <div className="eyebrow">
                        DATA TRANSFORMATION TOOLS
                    </div>

                    <h1>
                        Rapikan data ERP
                        <br />
                        <span>dalam hitungan detik.</span>
                    </h1>
                </section>

                {/* STEP 01 */}
                <section className="workspace">
                    <div className="section-heading">
                        <div>
                            <h2>Upload file Excel</h2>
                            <p>
                                Upload file Excel dan konversi kolom
                                secara otomatis.
                            </p>
                        </div>

                        <span className="step-pill">
                            STEP 01
                        </span>
                    </div>

                    {/* INPUT BY */}
                    <div
                        style={{
                            marginBottom: "18px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "8px",
                        }}
                    >
                        <label
                            htmlFor="input-by"
                            style={{
                                fontSize: "14px",
                                fontWeight: 600,
                                color: "inherit",
                            }}
                        >
                            Input by
                        </label>

                        <input
                            id="input-by"
                            type="text"
                            value={inputBy}
                            onChange={(event) =>
                                setInputBy(
                                    event.target.value.toUpperCase()
                                )
                            }
                            placeholder="Masukkan nama penginput"
                            autoComplete="off"
                            style={{
                                width: "100%",
                                maxWidth: "420px",
                                padding: "12px 14px",
                                border: "1px solid #cbd5e1",
                                borderRadius: "10px",
                                outline: "none",
                                fontSize: "14px",
                                textTransform: "uppercase",
                                background: "#ffffff",
                                color: "#0f172a",
                            }}
                        />
                    </div>

                    {/* DROPZONE */}
                    <div
                        className={`dropzone ${
                            dragging ? "dragging" : ""
                        } ${file ? "has-file" : ""}`}
                        onDragOver={(event) => {
                            event.preventDefault();
                            setDragging(true);
                        }}
                        onDragLeave={() => setDragging(false)}
                        onDrop={onDrop}
                    >
                        <input
                            ref={inputRef}
                            type="file"
                            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                            onChange={onInputChange}
                            hidden
                        />

                        {busy ? (
                            <div className="upload-content">
                                <div className="upload-icon spinning">
                                    <RefreshCw size={27} />
                                </div>

                                <strong>
                                    Membaca dan mengolah Excel...
                                </strong>

                                <span>
                                    Mohon tunggu sebentar.
                                </span>
                            </div>
                        ) : file && rows.length ? (
                            <div className="upload-content">
                                <div className="upload-icon success">
                                    <CheckCircle2 size={28} />
                                </div>

                                <strong>{file.name}</strong>

                                <span>
                                    {rows.length.toLocaleString("id-ID")}{" "}
                                    baris data berhasil dibaca.
                                </span>

                                <div className="file-actions">
                                    <button
                                        className="secondary-button"
                                        onClick={() =>
                                            inputRef.current?.click()
                                        }
                                    >
                                        Ganti file
                                    </button>

                                    <button
                                        className="text-button"
                                        onClick={reset}
                                    >
                                        <X size={15} /> Hapus
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div className="upload-content">
                                <div className="upload-icon">
                                    <UploadCloud size={29} />
                                </div>

                                <strong>
                                    Drag &amp; drop file Excel di sini
                                </strong>

                                <span>
                                    atau pilih file dari komputer
                                </span>

                                <button
                                    className="primary-button"
                                    onClick={() =>
                                        inputRef.current?.click()
                                    }
                                >
                                    Pilih file Excel
                                </button>

                                <small>
                                    Format .xlsx · Maksimum mengikuti
                                    batas memori browser
                                </small>
                            </div>
                        )}
                    </div>

                    {/* ERROR */}
                    {error && (
                        <div
                            className="error-message"
                            style={{
                                whiteSpace: "pre-line",
                                alignItems: "flex-start",
                            }}
                        >
                            <X size={17} /> {error}
                        </div>
                    )}

                    {/* WARNING */}
                    {warning && (
                        <div
                            role="status"
                            style={{
                                marginTop: "16px",
                                padding: "14px 16px",
                                border: "1px solid #f59e0b",
                                borderRadius: "10px",
                                background: "#fffbeb",
                                color: "#92400e",
                                whiteSpace: "pre-line",
                                lineHeight: 1.6,
                                fontSize: "13px",
                            }}
                        >
                            <strong
                                style={{
                                    display: "block",
                                    marginBottom: "6px",
                                }}
                            >
                                <span aria-hidden="true">
                                    ⚠️{" "}
                                </span>
                                Pemberitahuan pemeriksaan data
                            </strong>

                            {warning}

                            <div
                                style={{
                                    marginTop: "8px",
                                    fontWeight: 600,
                                }}
                            >
                                Data tetap dapat di-preview, di-copy,
                                dan di-download.
                            </div>
                        </div>
                    )}

                    <div className="info-strip">
                        <ShieldCheck size={18} />

                        <span>
                            Data tidak dikirim ke server atau disimpan
                            ke database.
                        </span>
                    </div>
                </section>

                {/* STEP 02 - SETTING INSPECTOR */}
                {rows.length > 0 &&
                    inspectorSettings.length > 0 && (
                        <section
                            className="workspace"
                            style={{ marginTop: "20px" }}
                        >
                            <div className="section-heading">
                                <div>
                                    <h2>
                                        Setting Shift Inspector
                                    </h2>

                                    <p>
                                        Atur Shift untuk setiap Inspector.
                                    </p>
                                </div>

                                <span className="step-pill">
                                    STEP 02
                                </span>
                            </div>

                            <div className="table-wrap">
                                <table>
                                    <thead>
                                        <tr>
                                            <th>
                                                Inspector Name (dari ERP)
                                            </th>

                                            <th>
                                                Nama Inspector (bisa diedit)
                                            </th>

                                            <th>Shift</th>
                                        </tr>
                                    </thead>

                                    <tbody>
                                        {inspectorSettings.map((item) => (
                                            <tr key={item.originalName}>
                                                <td>
                                                    {item.originalName}
                                                </td>

                                                <td>
                                                    <input
                                                        type="text"
                                                        value={item.editedName}
                                                        onChange={(event) => {
                                                            const value =
                                                                event.target.value;

                                                            setInspectorSettings(
                                                                (current) =>
                                                                    current.map(
                                                                        (setting) =>
                                                                            setting.originalName ===
                                                                            item.originalName
                                                                                ? {
                                                                                    ...setting,
                                                                                    editedName: value,
                                                                                }
                                                                                : setting
                                                                    )
                                                            );
                                                        }}
                                                        aria-label={`Edit nama Inspector ${item.originalName}`}
                                                        style={{
                                                            width: "100%",
                                                            minWidth: "180px",
                                                            padding: "9px 11px",
                                                            border: "1px solid #cbd5e1",
                                                            borderRadius: "8px",
                                                            fontSize: "13px",
                                                            color: "#0f172a",
                                                            background: "#ffffff",
                                                        }}
                                                    />
                                                </td>

                                                <td>
                                                    <select
                                                        value={item.shift}
                                                        onChange={(event) => {
                                                            const value =
                                                                event.target.value;

                                                            setInspectorSettings(
                                                                (current) =>
                                                                    current.map(
                                                                        (setting) =>
                                                                            setting.originalName ===
                                                                            item.originalName
                                                                                ? {
                                                                                    ...setting,
                                                                                    shift: value,
                                                                                }
                                                                                : setting
                                                                    )
                                                            );
                                                        }}
                                                        aria-label={`Pilih Shift ${item.originalName}`}
                                                        style={{
                                                            minWidth: "130px",
                                                            padding: "9px 11px",
                                                            border: "1px solid #cbd5e1",
                                                            borderRadius: "8px",
                                                            fontSize: "13px",
                                                            color: "#0f172a",
                                                            background: "#ffffff",
                                                        }}
                                                    >
                                                        <option value="">
                                                            Pilih Shift
                                                        </option>

                                                        <option value="Shift 1">
                                                            Shift 1
                                                        </option>

                                                        <option value="Shift 2">
                                                            Shift 2
                                                        </option>

                                                        <option value="Shift 3">
                                                            Shift 3
                                                        </option>
                                                    </select>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>

                            <div
                                style={{
                                    marginTop: "12px",
                                    fontSize: "13px",
                                    color: "#64748b",
                                }}
                            >
                                {inspectorSettings.length} Inspector unik
                                ditemukan. Nama dan Shift yang dipilih
                                akan diterapkan otomatis ke semua baris
                                terkait.
                            </div>
                        </section>
                    )}

                {/* STEP 03 - PREVIEW */}
                {rows.length > 0 && (
                    <section className="workspace preview-section">
                        <div className="section-heading">
                            <div>
                                <h2>Preview hasil</h2>

                                <p>
                                    Menampilkan {previewRows.length} dari{" "}
                                    {rows.length.toLocaleString("id-ID")}{" "}
                                    baris data. Urutan tanggal: paling lama
                                    ke paling baru; customer mengikuti
                                    prioritas.
                                </p>
                            </div>

                            <span className="step-pill">
                                STEP 03
                            </span>
                        </div>

                        <div className="table-wrap">
                            <table>
                                <thead>
                                    <tr>
                                        {OUTPUT_HEADERS.map((header) => (
                                            <th key={header}>
                                                {header}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>

                                <tbody>
                                    {previewRows.map((row, index) => (
                                        <tr
                                            key={`${row.materialCode}-${index}`}
                                        >
                                            <td>{row.date}</td>
                                            <td>{row.materialDesc}</td>
                                            <td>{row.materialCode}</td>
                                            <td>{row.materialModel}</td>

                                            <td className="numeric">
                                                {displayValue(
                                                    row.incomingQty
                                                )}
                                            </td>

                                            <td className="numeric">
                                                {displayValue(
                                                    row.sampleQty
                                                )}
                                            </td>

                                            <td>{row.ngQty}</td>
                                            <td>{row.result}</td>
                                            <td>{row.ppm}</td>
                                            <td>{row.defectName}</td>
                                            <td>{row.customerName}</td>
                                            <td>{row.inspectorName}</td>
                                            <td>{row.inputBy}</td>
                                            <td>{row.shift}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        {/* DOWNLOAD SECTION */}
                        <div className="download-row">
                            <div>
                                <strong>Data siap digunakan</strong>

                                <span>
                                    {rows.length.toLocaleString("id-ID")}{" "}
                                    baris · 14 kolom · 1 worksheet
                                </span>
                            </div>

                            <div
                                style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: "10px",
                                    flexWrap: "wrap",
                                }}
                            >
                                <button
                                    type="button"
                                    className="secondary-button"
                                    onClick={() =>
                                        void copyPreviewData()
                                    }
                                    disabled={copied}
                                    aria-live="polite"
                                >
                                    {copied ? (
                                        <>
                                            <Check size={18} />
                                            Copied!
                                        </>
                                    ) : (
                                        <Copy size={25} />
                                    )}
                                </button>

                                <button
                                    type="button"
                                    className="download-button"
                                    onClick={() =>
                                        void downloadExcel()
                                    }
                                >
                                    <ArrowDownToLine size={18} />
                                    Download
                                </button>
                            </div>
                        </div>
                    </section>
                )}

                <footer>
                    Excel Converter by Roby S
                </footer>
            </main>
        </>
    );
}
