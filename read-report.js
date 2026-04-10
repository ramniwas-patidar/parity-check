const ExcelJS = require("exceljs");

async function main() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile("./reports/parity-report-1773135803068.xlsx");

  console.log("=== SUMMARY ===");
  const summary = wb.getWorksheet("Summary");
  const sumHeaders = [];
  summary.getRow(1).eachCell((cell, col) => { sumHeaders[col] = String(cell.value); });
  summary.eachRow((row, num) => {
    if (num === 1) return;
    const vals = [];
    row.eachCell((cell) => vals.push(String(cell.value || "").substring(0, 60)));
    if (vals.some(v => v)) console.log(vals.join(" | "));
  });

  console.log("\n=== MISMATCHED/MISSING ELEMENTS ===");
  const detailed = wb.getWorksheet("Detailed Parity");
  // Columns: 1=Page URL, 2=Primary, 3=Secondary, 4=Section, 5=Element Type, 6=Element Label, 7=Primary Value, 8=Secondary Value, 9=Match Status, 10=Technical Status, 11=Notes
  let matchCount = 0;
  let mismatchCount = 0;
  detailed.eachRow((row, num) => {
    if (num === 1) return;
    const status = String(row.getCell(9).value || "");
    if (status === "Matched") { matchCount++; return; }
    if (!status) return;
    mismatchCount++;
    const section = String(row.getCell(4).value || "");
    const type = String(row.getCell(5).value || "");
    const label = String(row.getCell(6).value || "");
    const src = String(row.getCell(7).value || "").substring(0, 80);
    const tgt = String(row.getCell(8).value || "").substring(0, 80);
    console.log(`[${status}] ${section} > ${type} (${label})`);
    console.log(`  Primary:   ${src || "(empty)"}`);
    console.log(`  Secondary: ${tgt || "(MISSING)"}`);
    console.log("");
  });
  console.log(`Total: ${matchCount} matched, ${mismatchCount} mismatched/missing`);

  console.log("\n=== VISUAL REGRESSION ===");
  const vr = wb.getWorksheet("Visual Regression");
  if (vr) {
    vr.eachRow((row, num) => {
      if (num === 1) return;
      const vals = [];
      row.eachCell((cell) => vals.push(String(cell.value || "").substring(0, 80)));
      if (vals.some(v => v)) console.log(vals.join(" | "));
    });
  }
}

main().catch(console.error);
