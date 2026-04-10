#!/usr/bin/env node
/**
 * Figma-to-Website Comparison PoC CLI
 *
 * Compares a Figma design (primary source of truth) against a live website.
 *
 * Usage:
 *   npx ts-node src/figma-comparison-poc.ts \
 *     --figma "https://www.figma.com/design/FILE_KEY/NAME?node-id=XX-YY" \
 *     --website "https://example.com/page" \
 *     --token "YOUR_FIGMA_TOKEN"
 *
 * Environment Variables:
 *   FIGMA_TOKEN    - Figma personal access token (required)
 */

import { FigmaComparator, FigmaComparisonConfig, FigmaComparisonReport, FigmaViewportConfig } from './components/figma-comparator'
import ExcelJS from 'exceljs'
import * as path from 'path'
import * as dotenv from 'dotenv'

dotenv.config()

// ============================================================================
// CLI
// ============================================================================

interface CLIArgs {
  figmaUrl: string
  websiteUrl: string
  figmaToken: string
  viewports: string[]
  outputDir: string
  scale: number
  verbose: boolean
  autoViewport: boolean
}

function parseArgs(): CLIArgs {
  const args = process.argv.slice(2)
  const parsed: CLIArgs = {
    figmaUrl: '',
    websiteUrl: '',
    figmaToken: '',
    viewports: ['auto'],       // 'auto' = detect from Figma frame dimensions
    outputDir: '',             // empty = auto-generate timestamped directory
    scale: 1,                  // scale 1 avoids API timeouts on large frames
    verbose: false,
    autoViewport: true
  }

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--figma':
      case '-f':
        parsed.figmaUrl = args[++i]
        break
      case '--website':
      case '-w':
        parsed.websiteUrl = args[++i]
        break
      case '--token':
      case '-t':
        parsed.figmaToken = args[++i]
        break
      case '--viewports':
      case '-v':
        parsed.viewports = args[++i].split(',').map(v => v.trim())
        parsed.autoViewport = !parsed.viewports.some(v => v !== 'auto')
        break
      case '--output':
      case '-o':
        parsed.outputDir = args[++i]
        break
      case '--scale':
        parsed.scale = parseFloat(args[++i])
        break
      case '--verbose':
        parsed.verbose = true
        break
      case '--help':
      case '-h':
        printHelp()
        process.exit(0)
    }
  }

  // Fallback to env vars
  if (!parsed.figmaToken) parsed.figmaToken = process.env.FIGMA_TOKEN || ''
  if (!parsed.figmaUrl) parsed.figmaUrl = process.env.FIGMA_URL || ''
  if (!parsed.websiteUrl) parsed.websiteUrl = process.env.FIGMA_WEBSITE_URL || ''

  // Auto-generate output directory: parity-reports/<date>_<website-domain>/
  if (!parsed.outputDir) {
    const now = new Date()
    const dateStr = now.toISOString().slice(0, 16).replace('T', '_').replace(/:/g, '-')
    let domain = 'report'
    try {
      domain = new URL(parsed.websiteUrl).hostname.replace(/\./g, '-')
    } catch { /* ignore */ }
    parsed.outputDir = `./parity-reports/${dateStr}_${domain}`
  }

  return parsed
}

function printHelp(): void {
  console.log(`
╔══════════════════════════════════════════════════════════════╗
║        Figma-to-Website Parity Checker                       ║
╚══════════════════════════════════════════════════════════════╝

Compares a Figma design (source of truth) against a live website.
Generates a color-coded Excel report with CSS, color, font & visual diffs.

MINIMAL USAGE (just 3 args):
  npx ts-node src/figma-comparison-poc.ts \\
    -f "https://www.figma.com/design/FILE?node-id=XX-YY" \\
    -w "https://yoursite.com/page" \\
    -t "figd_your_token"

  → Viewport auto-detected from Figma frame size
  → Output saved to ./parity-reports/<timestamp>_<domain>/

STORE TOKEN IN .env (then -t flag not needed):
  echo 'FIGMA_TOKEN=figd_your_token' >> .env

Options:
  --figma,    -f <url>      Figma design URL with node-id  (required)
  --website,  -w <url>      Website URL to compare against (required)
  --token,    -t <token>    Figma token (or set FIGMA_TOKEN in .env)
  --viewports,-v <WxH>      Override viewport e.g. 1440x900 (default: auto from Figma)
  --output,   -o <dir>      Override output directory
  --scale        <1-4>      Figma export scale (default: 1)
  --verbose                 Verbose logging
  --help,     -h            Show this help

Environment Variables (.env file):
  FIGMA_TOKEN               Figma personal access token
  FIGMA_URL                 Default Figma URL
  FIGMA_WEBSITE_URL         Default website URL

How to get a Figma token:
  1. figma.com → Settings → Account → Personal Access Tokens
  2. Generate new token → copy it
  3. Add to .env: FIGMA_TOKEN=figd_xxxxx
`)
}

// ============================================================================
// Viewport Resolution
// ============================================================================

const VIEWPORT_PRESETS: Record<string, FigmaViewportConfig> = {
  desktop: { name: 'desktop', width: 1920, height: 1080 },
  tablet:  { name: 'tablet',  width: 768,  height: 1024 },
  mobile:  { name: 'mobile',  width: 375,  height: 812  }
}

function resolveViewports(names: string[], autoViewport: boolean): FigmaViewportConfig[] {
  // 'auto' means: use Figma frame dimensions (handled in FigmaComparator.compare())
  // Pass a placeholder that will be replaced after Figma data is fetched
  if (autoViewport || names.every(n => n === 'auto')) {
    return [{ name: 'auto', width: 1440, height: 900 }] // placeholder; overridden by Figma frame size
  }
  return names.map(name => {
    if (VIEWPORT_PRESETS[name]) return VIEWPORT_PRESETS[name]
    const match = name.match(/^(\d+)x(\d+)$/)
    if (match) return { name, width: parseInt(match[1], 10), height: parseInt(match[2], 10) }
    return VIEWPORT_PRESETS.desktop
  })
}

// ============================================================================
// Excel Report Generator
// ============================================================================

async function generateExcelReport(
  reports: FigmaComparisonReport[],
  outputPath: string
): Promise<void> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Figma-to-Website Comparator PoC'
  workbook.created = new Date()

  const headerFill = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF7B1FA2' } }
  const headerFont = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 }
  const green = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF4CAF50' } }
  const yellow = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFFFC107' } }
  const red = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFF44336' } }
  const scoreColor = (score: number) => score >= 80 ? green : score >= 50 ? yellow : red

  // --- Sheet 1: Summary ---
  const summary = workbook.addWorksheet('Summary')
  summary.columns = [
    { header: 'Viewport', key: 'viewport', width: 12 },
    { header: 'Figma URL', key: 'figmaUrl', width: 50 },
    { header: 'Website URL', key: 'websiteUrl', width: 50 },
    { header: 'Overall Score', key: 'overallScore', width: 15 },
    { header: 'Visual Diff %', key: 'visualDiff', width: 15 },
    { header: 'Text Match %', key: 'textMatch', width: 15 },
    { header: 'Figma Texts', key: 'figmaTexts', width: 12 },
    { header: 'Matched', key: 'matched', width: 10 },
    { header: 'Missing', key: 'missing', width: 10 },
    { header: 'Timestamp', key: 'timestamp', width: 22 }
  ]
  summary.getRow(1).eachCell(cell => {
    cell.fill = headerFill
    cell.font = headerFont
    cell.alignment = { horizontal: 'center' }
  })

  for (const r of reports) {
    const row = summary.addRow({
      viewport: r.viewport,
      figmaUrl: r.figmaUrl,
      websiteUrl: r.websiteUrl,
      overallScore: r.overallScore,
      visualDiff: r.visualDiff?.diffPercentage ?? 'N/A',
      textMatch: r.textComparison.matchPercentage,
      figmaTexts: r.textComparison.figmaTexts.length,
      matched: r.textComparison.matched.length,
      missing: r.textComparison.missingOnWebsite.length,
      timestamp: r.timestamp
    })
    row.getCell('overallScore').fill = scoreColor(r.overallScore)
    row.getCell('overallScore').font = { bold: true, color: { argb: 'FFFFFFFF' } }
  }

  // --- Sheet 2: Text Comparison ---
  const textSheet = workbook.addWorksheet('Text Comparison')
  textSheet.columns = [
    { header: 'Viewport', key: 'viewport', width: 12 },
    { header: 'Status', key: 'status', width: 15 },
    { header: 'Figma Text', key: 'figmaText', width: 60 },
    { header: 'Notes', key: 'notes', width: 40 }
  ]
  textSheet.getRow(1).eachCell(cell => {
    cell.fill = headerFill
    cell.font = headerFont
  })

  for (const r of reports) {
    for (const text of r.textComparison.matched) {
      const row = textSheet.addRow({
        viewport: r.viewport,
        status: 'MATCHED',
        figmaText: text,
        notes: ''
      })
      row.getCell('status').fill = green
      row.getCell('status').font = { bold: true, color: { argb: 'FFFFFFFF' } }
    }
    for (const text of r.textComparison.missingOnWebsite) {
      const row = textSheet.addRow({
        viewport: r.viewport,
        status: 'MISSING',
        figmaText: text,
        notes: 'Present in Figma but not found on website'
      })
      row.getCell('status').fill = red
      row.getCell('status').font = { bold: true, color: { argb: 'FFFFFFFF' } }
    }
    for (const text of r.textComparison.extraOnWebsite.slice(0, 50)) {
      const row = textSheet.addRow({
        viewport: r.viewport,
        status: 'EXTRA',
        figmaText: text,
        notes: 'On website but not in Figma design'
      })
      row.getCell('status').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2196F3' } }
      row.getCell('status').font = { bold: true, color: { argb: 'FFFFFFFF' } }
    }
  }

  // --- Sheet 3: Visual Comparison ---
  const visualSheet = workbook.addWorksheet('Visual Comparison')
  visualSheet.columns = [
    { header: 'Viewport', key: 'viewport', width: 12 },
    { header: 'Diff Pixels', key: 'diffPixels', width: 15 },
    { header: 'Total Pixels', key: 'totalPixels', width: 15 },
    { header: 'Diff %', key: 'diffPct', width: 10 },
    { header: 'Diff Image', key: 'diffImage', width: 60 }
  ]
  visualSheet.getRow(1).eachCell(cell => {
    cell.fill = headerFill
    cell.font = headerFont
  })

  for (const r of reports) {
    if (r.visualDiff) {
      visualSheet.addRow({
        viewport: r.viewport,
        diffPixels: r.visualDiff.diffPixels,
        totalPixels: r.visualDiff.totalPixels,
        diffPct: r.visualDiff.diffPercentage,
        diffImage: r.visualDiff.diffImagePath
      })
    }
  }

  // --- Sheet 4: CSS / Style Comparison ---
  const cssSheet = workbook.addWorksheet('CSS & Style Comparison')
  cssSheet.columns = [
    { header: 'Viewport', key: 'viewport', width: 12 },
    { header: 'Figma Text', key: 'figmaText', width: 40 },
    { header: 'CSS Property', key: 'property', width: 18 },
    { header: 'Figma Value', key: 'figmaValue', width: 30 },
    { header: 'Website Value', key: 'websiteValue', width: 30 },
    { header: 'Match', key: 'match', width: 10 }
  ]
  cssSheet.getRow(1).eachCell(cell => {
    cell.fill = headerFill
    cell.font = headerFont
    cell.alignment = { horizontal: 'center' }
  })

  for (const r of reports) {
    for (const s of r.styleComparison) {
      const row = cssSheet.addRow({
        viewport: r.viewport,
        figmaText: s.figmaText,
        property: s.property,
        figmaValue: s.figmaValue,
        websiteValue: s.websiteValue,
        match: s.match ? 'YES' : 'NO'
      })
      row.getCell('match').fill = s.match ? green : red
      row.getCell('match').font = { bold: true, color: { argb: 'FFFFFFFF' } }
      row.getCell('property').font = { bold: true }
    }
  }

  // --- Sheet 5: Color Comparison ---
  const colorSheet = workbook.addWorksheet('Color Comparison')
  colorSheet.columns = [
    { header: 'Viewport', key: 'viewport', width: 12 },
    { header: 'Element Text', key: 'text', width: 40 },
    { header: 'Property', key: 'property', width: 18 },
    { header: 'Figma Color', key: 'figmaColor', width: 30 },
    { header: 'Website Color', key: 'websiteColor', width: 30 },
    { header: 'Match', key: 'match', width: 10 }
  ]
  colorSheet.getRow(1).eachCell(cell => {
    cell.fill = headerFill
    cell.font = headerFont
    cell.alignment = { horizontal: 'center' }
  })

  for (const r of reports) {
    const colorItems = r.styleComparison.filter(
      s => s.property === 'color' || s.property === 'background-color'
    )
    for (const c of colorItems) {
      const row = colorSheet.addRow({
        viewport: r.viewport,
        text: c.figmaText,
        property: c.property,
        figmaColor: c.figmaValue,
        websiteColor: c.websiteValue,
        match: c.match ? 'YES' : 'NO'
      })
      row.getCell('match').fill = c.match ? green : red
      row.getCell('match').font = { bold: true, color: { argb: 'FFFFFFFF' } }
    }
  }

  // --- Sheet 6: Font Comparison ---
  const fontSheet = workbook.addWorksheet('Font Comparison')
  fontSheet.columns = [
    { header: 'Viewport', key: 'viewport', width: 12 },
    { header: 'Element Text', key: 'text', width: 40 },
    { header: 'Property', key: 'property', width: 15 },
    { header: 'Figma', key: 'figma', width: 35 },
    { header: 'Website', key: 'website', width: 35 },
    { header: 'Match', key: 'match', width: 10 }
  ]
  fontSheet.getRow(1).eachCell(cell => {
    cell.fill = headerFill
    cell.font = headerFont
    cell.alignment = { horizontal: 'center' }
  })

  for (const r of reports) {
    const fontItems = r.styleComparison.filter(
      s => ['font-size', 'font-weight', 'font-family', 'line-height', 'letter-spacing', 'text-align'].includes(s.property)
    )
    for (const f of fontItems) {
      const row = fontSheet.addRow({
        viewport: r.viewport,
        text: f.figmaText,
        property: f.property,
        figma: f.figmaValue,
        website: f.websiteValue,
        match: f.match ? 'YES' : 'NO'
      })
      row.getCell('match').fill = f.match ? green : red
      row.getCell('match').font = { bold: true, color: { argb: 'FFFFFFFF' } }
    }
  }

  // --- Sheet 7: Summary Text ---
  const summaryTextSheet = workbook.addWorksheet('Detailed Summary')
  summaryTextSheet.columns = [{ header: 'Summary', key: 'summary', width: 100 }]
  summaryTextSheet.getRow(1).eachCell(cell => {
    cell.fill = headerFill
    cell.font = headerFont
  })

  for (const r of reports) {
    summaryTextSheet.addRow({ summary: `── Viewport: ${r.viewport} ──` })
    for (const s of r.summary) {
      summaryTextSheet.addRow({ summary: s })
    }
    summaryTextSheet.addRow({ summary: '' })
  }

  await workbook.xlsx.writeFile(outputPath)
}

// ============================================================================
// Main
// ============================================================================

async function main(): Promise<void> {
  const args = parseArgs()

  if (!args.figmaUrl || !args.websiteUrl) {
    console.error('Error: --figma and --website URLs are required')
    console.error('Run with --help for usage information')
    process.exit(1)
  }

  if (!args.figmaToken) {
    console.error('Error: Figma token is required. Set FIGMA_TOKEN in .env or use --token')
    console.error('Get a token at: figma.com → Settings → Personal Access Tokens')
    process.exit(1)
  }

  const startTime = Date.now()

  const config: FigmaComparisonConfig = {
    figmaUrl: args.figmaUrl,
    websiteUrl: args.websiteUrl,
    figmaToken: args.figmaToken,
    viewports: resolveViewports(args.viewports, args.autoViewport),
    outputDir: args.outputDir,
    figmaScale: args.scale,
    autoViewport: args.autoViewport,
    timeout: 30000
  }

  const comparator = new FigmaComparator(config)

  try {
    const reports = await comparator.compare()

    // Generate Excel
    if (reports.length > 0) {
      const excelPath = path.join(args.outputDir, 'figma-comparison-report.xlsx')
      await generateExcelReport(reports, excelPath)
      console.log(`\nExcel report: ${path.resolve(excelPath)}`)
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1)
    const avgScore = reports.length > 0
      ? Math.round(reports.reduce((sum, r) => sum + r.overallScore, 0) / reports.length)
      : 0

    console.log(`\n${'═'.repeat(60)}`)
    console.log(`  FIGMA vs WEBSITE PARITY: ${avgScore}%`)
    console.log(`  Time elapsed: ${elapsed}s`)
    console.log(`  Output: ${path.resolve(args.outputDir)}`)
    console.log(`${'═'.repeat(60)}`)
  } catch (err) {
    console.error('Error:', (err as Error).message)
    if (args.verbose) console.error((err as Error).stack)
    process.exit(1)
  } finally {
    await comparator.cleanup()
  }
}

main().catch(err => {
  console.error('Fatal error:', err)
  process.exit(1)
})
