#!/usr/bin/env node
/**
 * Agent-Browser PoC CLI
 *
 * Proof-of-concept comparison tool that uses agent-browser + Playwright
 * for more accurate website parity checking than the current cheerio-based approach.
 *
 * Usage:
 *   npx ts-node src/agent-browser-poc.ts --primary https://site-a.com --secondary https://site-b.com
 *   npx ts-node src/agent-browser-poc.ts --primary https://site-a.com --secondary https://site-b.com --quick
 *   npx ts-node src/agent-browser-poc.ts --primary https://site-a.com --secondary https://site-b.com --viewports desktop,mobile
 *   npx ts-node src/agent-browser-poc.ts --primary https://site-a.com --secondary https://site-b.com --ai
 *
 * Improvements over current approach:
 *   1. Accessibility tree snapshots (semantic) instead of raw HTML parsing
 *   2. Built-in `diff url` for native cross-URL comparison
 *   3. Per-element computed CSS comparison via `get styles @ref`
 *   4. Network request tracking and comparison
 *   5. Multi-viewport testing (desktop, tablet, mobile)
 *   6. Optional Claude AI analysis of diffs
 */

import { AgentBrowserComparator, AgentBrowserConfig, ViewportConfig, ComparisonReport } from './components/agent-browser-comparator'
import Anthropic from '@anthropic-ai/sdk'
import ExcelJS from 'exceljs'
import * as fs from 'fs'
import * as path from 'path'
import * as dotenv from 'dotenv'

dotenv.config()

// ============================================================================
// CLI Argument Parsing
// ============================================================================

interface CLIArgs {
  primary: string
  secondary: string
  viewports: string[]
  quick: boolean
  ai: boolean
  outputDir: string
  noStyles: boolean
  noNetwork: boolean
  verbose: boolean
  paths: string[]
}

function parseArgs(): CLIArgs {
  const args = process.argv.slice(2)
  const parsed: CLIArgs = {
    primary: '',
    secondary: '',
    viewports: ['desktop'],
    quick: false,
    ai: false,
    outputDir: './ab-comparison-output',
    noStyles: false,
    noNetwork: false,
    verbose: false,
    paths: ['/']
  }

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--primary':
      case '-p':
        parsed.primary = args[++i]
        break
      case '--secondary':
      case '-s':
        parsed.secondary = args[++i]
        break
      case '--viewports':
      case '-v':
        parsed.viewports = args[++i].split(',').map(v => v.trim())
        break
      case '--quick':
      case '-q':
        parsed.quick = true
        break
      case '--ai':
        parsed.ai = true
        break
      case '--output':
      case '-o':
        parsed.outputDir = args[++i]
        break
      case '--no-styles':
        parsed.noStyles = true
        break
      case '--no-network':
        parsed.noNetwork = true
        break
      case '--verbose':
        parsed.verbose = true
        break
      case '--paths':
        parsed.paths = args[++i].split(',').map(p => p.trim())
        break
      case '--help':
      case '-h':
        printHelp()
        process.exit(0)
    }
  }

  // Fallback to env vars
  if (!parsed.primary) parsed.primary = process.env.PRIMARY_URL || process.env.PRIMARY_DOMAIN || ''
  if (!parsed.secondary) parsed.secondary = process.env.SECONDARY_URL || process.env.SECONDARY_DOMAIN || ''

  return parsed
}

function printHelp(): void {
  console.log(`
╔══════════════════════════════════════════════════════════════╗
║  agent-browser Parity Comparison PoC                        ║
╚══════════════════════════════════════════════════════════════╝

Usage:
  npx ts-node src/agent-browser-poc.ts [options]

Options:
  --primary, -p <url>     Primary URL to compare (required)
  --secondary, -s <url>   Secondary URL to compare (required)
  --viewports, -v <list>  Viewports: desktop,tablet,mobile (default: desktop)
  --paths <list>          Comma-separated paths to compare (default: /)
  --quick, -q             Quick diff mode (single command, no deep analysis)
  --ai                    Enable Claude AI analysis of diffs
  --output, -o <dir>      Output directory (default: ./ab-comparison-output)
  --no-styles             Skip CSS style comparison
  --no-network            Skip network request comparison
  --verbose               Verbose logging
  --help, -h              Show this help message

Environment Variables:
  PRIMARY_URL             Fallback primary URL
  SECONDARY_URL           Fallback secondary URL
  CLAUDE_API_KEY          Claude API key (required for --ai)

Examples:
  # Basic comparison
  npx ts-node src/agent-browser-poc.ts -p https://site-a.com -s https://site-b.com

  # Multi-viewport with AI analysis
  npx ts-node src/agent-browser-poc.ts -p https://site-a.com -s https://site-b.com -v desktop,mobile --ai

  # Quick diff (fastest)
  npx ts-node src/agent-browser-poc.ts -p https://site-a.com -s https://site-b.com --quick

  # Compare specific paths
  npx ts-node src/agent-browser-poc.ts -p https://site-a.com -s https://site-b.com --paths /,/products,/about

Why this is more accurate than the current approach:
  ┌──────────────────────┬──────────────────────────┬──────────────────────────────┐
  │ Dimension            │ Current (cheerio)        │ PoC (agent-browser)          │
  ├──────────────────────┼──────────────────────────┼──────────────────────────────┤
  │ Content extraction   │ Raw HTML parsing         │ Accessibility tree snapshot   │
  │ Element matching     │ CSS selector guessing    │ Semantic role + ref matching  │
  │ Visual comparison    │ pixelmatch only          │ Built-in diff + pixelmatch   │
  │ CSS comparison       │ Manual style extraction  │ get styles @ref per element  │
  │ Network comparison   │ Custom interceptor       │ Built-in request tracking    │
  │ Lazy-loaded content  │ Scroll + wait            │ Scroll + networkidle + wait  │
  │ Cross-URL diff       │ Manual field comparison  │ Native diff url command      │
  └──────────────────────┴──────────────────────────┴──────────────────────────────┘
`)
}

// ============================================================================
// Viewport Resolution
// ============================================================================

const VIEWPORT_PRESETS: Record<string, ViewportConfig> = {
  desktop: { name: 'desktop', width: 1920, height: 1080 },
  tablet: { name: 'tablet', width: 768, height: 1024 },
  mobile: { name: 'mobile', width: 375, height: 812 }
}

function resolveViewports(names: string[]): ViewportConfig[] {
  return names.map(name => {
    if (VIEWPORT_PRESETS[name]) return VIEWPORT_PRESETS[name]
    // Try to parse WxH format
    const match = name.match(/^(\d+)x(\d+)$/)
    if (match) {
      return { name, width: parseInt(match[1], 10), height: parseInt(match[2], 10) }
    }
    console.warn(`Unknown viewport "${name}", using desktop`)
    return VIEWPORT_PRESETS.desktop
  })
}

// ============================================================================
// AI Analysis (Optional)
// ============================================================================

async function analyzeWithClaude(reports: ComparisonReport[]): Promise<string> {
  const apiKey = process.env.CLAUDE_API_KEY
  if (!apiKey) {
    console.warn('[AI] CLAUDE_API_KEY not set, skipping AI analysis')
    return ''
  }

  console.log('\n[AI] Analyzing diffs with Claude...')

  const client = new Anthropic({ apiKey })

  // Build a concise prompt from the reports
  const reportSummary = reports.map(r => ({
    viewport: r.viewport,
    overallScore: r.overallScore,
    semanticScore: r.semanticScore,
    visualScore: r.visualScore,
    summary: r.summary,
    snapshotAdded: r.snapshotDiff.added.slice(0, 15),
    snapshotRemoved: r.snapshotDiff.removed.slice(0, 15),
    styleDiffs: r.styleDiffs.slice(0, 10).map(sd => ({
      element: `${sd.role} "${sd.name}"`,
      diffs: sd.diffs
    })),
    networkPrimaryOnly: r.networkComparison.primaryOnly.slice(0, 5),
    networkSecondaryOnly: r.networkComparison.secondaryOnly.slice(0, 5)
  }))

  const message = await client.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 2048,
    messages: [{
      role: 'user',
      content: `You are a website QA engineer analyzing parity between two websites.

Primary: ${reports[0]?.primaryUrl}
Secondary: ${reports[0]?.secondaryUrl}

Here are the comparison results from accessibility tree snapshots, visual diffs, CSS comparisons, and network analysis:

${JSON.stringify(reportSummary, null, 2)}

Provide a concise analysis:
1. **Critical Issues** — Things that break user experience or functionality
2. **Visual Differences** — Layout shifts, color/font changes, missing elements
3. **Content Gaps** — Missing or changed text, links, headings
4. **API/Network Differences** — Missing or extra API calls
5. **Recommendations** — Prioritized list of fixes

Keep it actionable and specific. Reference the actual elements and properties that differ.`
    }]
  })

  const analysis = message.content
    .filter(block => block.type === 'text')
    .map(block => (block as any).text)
    .join('\n')

  console.log('\n[AI] Analysis complete.\n')
  return analysis
}

// ============================================================================
// Excel Report Generator
// ============================================================================

async function generateExcelReport(
  reports: ComparisonReport[],
  outputPath: string,
  aiAnalysis: string
): Promise<void> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Parity Checker PoC (agent-browser)'
  workbook.created = new Date()

  // Color helpers
  const green = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF4CAF50' } }
  const yellow = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFFFC107' } }
  const red = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFF44336' } }
  const headerFill = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF1565C0' } }
  const headerFont = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 }
  const scoreColor = (score: number) => score >= 90 ? green : score >= 70 ? yellow : red

  // --- Sheet 1: Summary ---
  const summary = workbook.addWorksheet('Summary')
  summary.columns = [
    { header: 'Viewport', key: 'viewport', width: 15 },
    { header: 'Primary URL', key: 'primaryUrl', width: 40 },
    { header: 'Secondary URL', key: 'secondaryUrl', width: 40 },
    { header: 'Overall Score', key: 'overallScore', width: 15 },
    { header: 'Semantic Score', key: 'semanticScore', width: 15 },
    { header: 'Visual Score', key: 'visualScore', width: 15 },
    { header: 'Elements Added', key: 'added', width: 15 },
    { header: 'Elements Removed', key: 'removed', width: 18 },
    { header: 'Elements Unchanged', key: 'unchanged', width: 18 },
    { header: 'Style Diffs', key: 'styleDiffs', width: 12 },
    { header: 'Timestamp', key: 'timestamp', width: 22 }
  ]

  // Style header row
  summary.getRow(1).eachCell(cell => {
    cell.fill = headerFill
    cell.font = headerFont
    cell.alignment = { horizontal: 'center' }
  })

  for (const r of reports) {
    const row = summary.addRow({
      viewport: r.viewport,
      primaryUrl: r.primaryUrl,
      secondaryUrl: r.secondaryUrl,
      overallScore: r.overallScore,
      semanticScore: r.semanticScore,
      visualScore: r.visualScore,
      added: r.snapshotDiff.added.length,
      removed: r.snapshotDiff.removed.length,
      unchanged: r.snapshotDiff.unchanged,
      styleDiffs: r.styleDiffs.length,
      timestamp: r.timestamp
    })

    // Color-code score cells
    const overallCell = row.getCell('overallScore')
    overallCell.fill = scoreColor(r.overallScore)
    overallCell.font = { bold: true, color: { argb: 'FFFFFFFF' } }

    const semanticCell = row.getCell('semanticScore')
    semanticCell.fill = scoreColor(r.semanticScore)
    semanticCell.font = { bold: true, color: { argb: 'FFFFFFFF' } }

    const visualCell = row.getCell('visualScore')
    visualCell.fill = scoreColor(r.visualScore)
    visualCell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  }

  // --- Sheet 2: Snapshot Diff (Content Parity) ---
  const contentSheet = workbook.addWorksheet('Content Parity')
  contentSheet.columns = [
    { header: 'Viewport', key: 'viewport', width: 12 },
    { header: 'Change Type', key: 'changeType', width: 12 },
    { header: 'Element', key: 'element', width: 80 }
  ]
  contentSheet.getRow(1).eachCell(cell => {
    cell.fill = headerFill
    cell.font = headerFont
  })

  for (const r of reports) {
    for (const line of r.snapshotDiff.removed) {
      const row = contentSheet.addRow({
        viewport: r.viewport,
        changeType: 'REMOVED',
        element: line.replace(/^-\s*/, '')
      })
      row.getCell('changeType').fill = red
      row.getCell('changeType').font = { bold: true, color: { argb: 'FFFFFFFF' } }
    }
    for (const line of r.snapshotDiff.added) {
      const row = contentSheet.addRow({
        viewport: r.viewport,
        changeType: 'ADDED',
        element: line.replace(/^\+\s*/, '')
      })
      row.getCell('changeType').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2196F3' } }
      row.getCell('changeType').font = { bold: true, color: { argb: 'FFFFFFFF' } }
    }
  }

  // --- Sheet 3: CSS Differences ---
  const cssSheet = workbook.addWorksheet('CSS Differences')
  cssSheet.columns = [
    { header: 'Viewport', key: 'viewport', width: 12 },
    { header: 'Element Role', key: 'role', width: 12 },
    { header: 'Element Name', key: 'name', width: 35 },
    { header: 'CSS Property', key: 'property', width: 20 },
    { header: 'Primary Value', key: 'primaryValue', width: 30 },
    { header: 'Secondary Value', key: 'secondaryValue', width: 30 }
  ]
  cssSheet.getRow(1).eachCell(cell => {
    cell.fill = headerFill
    cell.font = headerFont
  })

  for (const r of reports) {
    for (const sd of r.styleDiffs) {
      for (const d of sd.diffs) {
        const row = cssSheet.addRow({
          viewport: r.viewport,
          role: sd.role,
          name: sd.name,
          property: d.property,
          primaryValue: d.primaryValue,
          secondaryValue: d.secondaryValue
        })
        row.getCell('property').font = { bold: true }
      }
    }
  }

  // --- Sheet 4: Network Comparison ---
  const networkSheet = workbook.addWorksheet('Network Comparison')
  networkSheet.columns = [
    { header: 'Viewport', key: 'viewport', width: 12 },
    { header: 'Found On', key: 'foundOn', width: 15 },
    { header: 'Method', key: 'method', width: 8 },
    { header: 'URL', key: 'url', width: 80 },
    { header: 'Status', key: 'status', width: 8 }
  ]
  networkSheet.getRow(1).eachCell(cell => {
    cell.fill = headerFill
    cell.font = headerFont
  })

  for (const r of reports) {
    for (const n of r.networkComparison.primaryOnly) {
      networkSheet.addRow({
        viewport: r.viewport,
        foundOn: 'Primary Only',
        method: n.method,
        url: n.url,
        status: n.status || ''
      })
    }
    for (const n of r.networkComparison.secondaryOnly) {
      networkSheet.addRow({
        viewport: r.viewport,
        foundOn: 'Secondary Only',
        method: n.method,
        url: n.url,
        status: n.status || ''
      })
    }
  }

  // --- Sheet 5: Visual Comparison ---
  const visualSheet = workbook.addWorksheet('Visual Comparison')
  visualSheet.columns = [
    { header: 'Viewport', key: 'viewport', width: 12 },
    { header: 'Diff Pixels', key: 'diffPixels', width: 15 },
    { header: 'Total Pixels', key: 'totalPixels', width: 15 },
    { header: 'Diff %', key: 'diffPct', width: 10 },
    { header: 'Visual Score', key: 'visualScore', width: 12 },
    { header: 'Diff Image', key: 'diffImage', width: 50 }
  ]
  visualSheet.getRow(1).eachCell(cell => {
    cell.fill = headerFill
    cell.font = headerFont
  })

  for (const r of reports) {
    if (r.screenshotDiff) {
      const row = visualSheet.addRow({
        viewport: r.viewport,
        diffPixels: r.screenshotDiff.diffPixels,
        totalPixels: r.screenshotDiff.totalPixels,
        diffPct: r.screenshotDiff.diffPercentage,
        visualScore: r.visualScore,
        diffImage: r.screenshotDiff.diffImagePath
      })
      row.getCell('visualScore').fill = scoreColor(r.visualScore)
      row.getCell('visualScore').font = { bold: true, color: { argb: 'FFFFFFFF' } }
    }
  }

  // --- Sheet 6: AI Analysis (if available) ---
  if (aiAnalysis) {
    const aiSheet = workbook.addWorksheet('AI Analysis')
    aiSheet.columns = [
      { header: 'Analysis', key: 'analysis', width: 120 }
    ]
    aiSheet.getRow(1).eachCell(cell => {
      cell.fill = headerFill
      cell.font = headerFont
    })

    const lines = aiAnalysis.split('\n')
    for (const line of lines) {
      const row = aiSheet.addRow({ analysis: line })
      if (line.startsWith('#') || line.startsWith('**')) {
        row.font = { bold: true }
      }
    }
  }

  // --- Sheet 7: Full Summary Text ---
  const summaryTextSheet = workbook.addWorksheet('Summary Text')
  summaryTextSheet.columns = [
    { header: 'Summary', key: 'summary', width: 100 }
  ]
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

  if (!args.primary || !args.secondary) {
    console.error('Error: --primary and --secondary URLs are required')
    console.error('Run with --help for usage information')
    process.exit(1)
  }

  // Ensure URLs have protocol
  const ensureProtocol = (url: string) =>
    url.startsWith('http') ? url : `https://${url}`

  const startTime = Date.now()

  // Process each path
  const allReports: ComparisonReport[] = []

  for (const pagePath of args.paths) {
    const primaryUrl = ensureProtocol(args.primary) + (pagePath === '/' ? '' : pagePath)
    const secondaryUrl = ensureProtocol(args.secondary) + (pagePath === '/' ? '' : pagePath)

    console.log(`\n${'═'.repeat(60)}`)
    console.log(`Comparing: ${pagePath}`)
    console.log(`${'═'.repeat(60)}`)

    const config: AgentBrowserConfig = {
      primaryUrl,
      secondaryUrl,
      viewports: resolveViewports(args.viewports),
      captureNetwork: !args.noNetwork,
      compareStyles: !args.noStyles,
      outputDir: path.join(args.outputDir, pagePath.replace(/\//g, '_') || 'root'),
      timeout: 30000
    }

    const comparator = new AgentBrowserComparator(config)

    try {
      if (args.quick) {
        const result = await comparator.quickDiff()
        console.log('\n--- Snapshot Diff ---')
        console.log(result.snapshotDiff)
        if (result.screenshotDiffPath) {
          console.log(`\nScreenshot diff saved to: ${result.screenshotDiffPath}`)
        }
      } else {
        const reports = await comparator.compare()
        allReports.push(...reports)
      }
    } catch (err) {
      console.error(`Error comparing ${pagePath}:`, (err as Error).message)
      if (args.verbose) {
        console.error((err as Error).stack)
      }
    } finally {
      await comparator.cleanup()
    }
  }

  // AI Analysis
  let aiAnalysis = ''
  if (args.ai && allReports.length > 0) {
    aiAnalysis = await analyzeWithClaude(allReports)
    if (aiAnalysis) {
      const analysis = aiAnalysis
      console.log('\n╔══════════════════════════════════════════════════════════════╗')
      console.log('║  Claude AI Analysis                                          ║')
      console.log('╚══════════════════════════════════════════════════════════════╝\n')
      console.log(analysis)

      // Save analysis
      const analysisPath = path.join(args.outputDir, 'ai-analysis.md')
      fs.writeFileSync(analysisPath, analysis)
      console.log(`\nAI analysis saved to: ${analysisPath}`)
    } // end if analysis
  }

  // Generate Excel report
  if (allReports.length > 0) {
    const excelPath = path.join(args.outputDir, 'parity-comparison-report.xlsx')
    await generateExcelReport(allReports, excelPath, aiAnalysis)
    console.log(`\nExcel report saved to: ${path.resolve(excelPath)}`)
  }

  // Final summary
  if (allReports.length > 0) {
    const avgScore = Math.round(
      allReports.reduce((sum, r) => sum + r.overallScore, 0) / allReports.length
    )
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1)

    console.log(`\n${'═'.repeat(60)}`)
    console.log(`  OVERALL PARITY SCORE: ${avgScore}%`)
    console.log(`  Pages compared: ${args.paths.length}`)
    console.log(`  Viewports tested: ${args.viewports.join(', ')}`)
    console.log(`  Time elapsed: ${elapsed}s`)
    console.log(`  Output: ${path.resolve(args.outputDir)}`)
    console.log(`${'═'.repeat(60)}`)
  }
}

main().catch(err => {
  console.error('Fatal error:', err)
  process.exit(1)
})
