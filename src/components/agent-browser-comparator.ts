/**
 * Agent-Browser Comparator (PoC)
 *
 * Uses agent-browser CLI (Vercel Labs) + Playwright for more accurate website comparison.
 *
 * Key improvements over the current cheerio-based approach:
 * 1. Accessibility tree snapshots — semantic page representation, not raw HTML parsing
 * 2. Built-in `diff url` — native cross-URL snapshot & screenshot diff
 * 3. `get styles @ref` — per-element computed CSS comparison
 * 4. Semantic locators — `find role/text/label` for reliable element matching
 * 5. Network interception — built-in API call tracking
 * 6. Component-level diffing — maps diffs to accessibility tree nodes
 */

import { execSync } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'

// ============================================================================
// Types
// ============================================================================

export interface AgentBrowserConfig {
  /** Primary URL to compare */
  primaryUrl: string
  /** Secondary URL to compare */
  secondaryUrl: string
  /** Viewports to test */
  viewports?: ViewportConfig[]
  /** Whether to capture network requests */
  captureNetwork?: boolean
  /** Whether to compare computed styles */
  compareStyles?: boolean
  /** Timeout per page in ms */
  timeout?: number
  /** Output directory for screenshots/diffs */
  outputDir?: string
  /** Claude API key for AI analysis */
  claudeApiKey?: string
  /** Whether to run headless */
  headless?: boolean
}

export interface ViewportConfig {
  name: string
  width: number
  height: number
}

export interface SnapshotNode {
  ref: string
  role: string
  name: string
  level?: number
  children?: SnapshotNode[]
  raw: string
}

export interface ElementStyleComparison {
  ref: string
  role: string
  name: string
  primaryStyles: Record<string, string>
  secondaryStyles: Record<string, string>
  diffs: StyleDiff[]
}

export interface StyleDiff {
  property: string
  primaryValue: string
  secondaryValue: string
}

export interface NetworkCall {
  method: string
  url: string
  status?: number
  type?: string
}

export interface SnapshotDiffResult {
  added: string[]
  removed: string[]
  changed: string[]
  unchanged: number
  raw: string
}

export interface ScreenshotDiffResult {
  diffPixels: number
  totalPixels: number
  diffPercentage: number
  diffImagePath: string
}

export interface PageSnapshot {
  url: string
  tree: SnapshotNode[]
  raw: string
  screenshotPath: string
  networkCalls: NetworkCall[]
  title: string
  currentUrl: string
}

export interface ComparisonReport {
  primaryUrl: string
  secondaryUrl: string
  timestamp: string
  viewport: string
  snapshotDiff: SnapshotDiffResult
  screenshotDiff: ScreenshotDiffResult | null
  styleDiffs: ElementStyleComparison[]
  networkComparison: NetworkComparisonResult
  semanticScore: number
  visualScore: number
  overallScore: number
  summary: string[]
}

export interface NetworkComparisonResult {
  primaryOnly: NetworkCall[]
  secondaryOnly: NetworkCall[]
  shared: NetworkCall[]
  totalPrimary: number
  totalSecondary: number
}

// ============================================================================
// Default Configuration
// ============================================================================

const DEFAULT_VIEWPORTS: ViewportConfig[] = [
  { name: 'desktop', width: 1920, height: 1080 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 375, height: 812 }
]

// ============================================================================
// Agent Browser Comparator
// ============================================================================

export class AgentBrowserComparator {
  private config: AgentBrowserConfig
  private outputDir: string
  private sessionActive = false

  constructor(config: AgentBrowserConfig) {
    this.config = {
      viewports: DEFAULT_VIEWPORTS,
      captureNetwork: true,
      compareStyles: true,
      timeout: 30000,
      outputDir: './ab-comparison-output',
      headless: true,
      ...config
    }
    this.outputDir = path.resolve(this.config.outputDir!)
    fs.mkdirSync(this.outputDir, { recursive: true })
  }

  // --------------------------------------------------------------------------
  // Public API
  // --------------------------------------------------------------------------

  /**
   * Run the full comparison pipeline.
   * Returns a report for each configured viewport.
   */
  async compare(): Promise<ComparisonReport[]> {
    const reports: ComparisonReport[] = []

    console.log('[AgentBrowser] Starting comparison...')
    console.log(`  Primary:   ${this.config.primaryUrl}`)
    console.log(`  Secondary: ${this.config.secondaryUrl}`)

    for (const viewport of this.config.viewports!) {
      console.log(`\n[AgentBrowser] Viewport: ${viewport.name} (${viewport.width}x${viewport.height})`)

      try {
        const report = await this.compareAtViewport(viewport)
        reports.push(report)
      } catch (err) {
        console.error(`[AgentBrowser] Error at viewport ${viewport.name}:`, (err as Error).message)
      }
    }

    // Write combined report
    const reportPath = path.join(this.outputDir, 'comparison-report.json')
    fs.writeFileSync(reportPath, JSON.stringify(reports, null, 2))
    console.log(`\n[AgentBrowser] Report saved to ${reportPath}`)

    // Write human-readable summary
    this.writeSummaryReport(reports)

    return reports
  }

  /**
   * Quick comparison using agent-browser's built-in `diff url` command.
   * This is the fastest path — single command, no session management.
   */
  async quickDiff(): Promise<{ snapshotDiff: string; screenshotDiffPath: string | null }> {
    console.log('[AgentBrowser] Running quick diff...')

    // Snapshot diff
    const snapshotDiff = this.exec(
      `diff url "${this.config.primaryUrl}" "${this.config.secondaryUrl}" --compact`
    )

    // Screenshot diff
    let screenshotDiffPath: string | null = null
    try {
      const diffPath = path.join(this.outputDir, 'quick-diff.png')
      this.exec(
        `diff url "${this.config.primaryUrl}" "${this.config.secondaryUrl}" --screenshot -o "${diffPath}"`
      )
      if (fs.existsSync(diffPath)) {
        screenshotDiffPath = diffPath
      }
    } catch {
      console.warn('[AgentBrowser] Screenshot diff not available')
    }

    return { snapshotDiff, screenshotDiffPath }
  }

  // --------------------------------------------------------------------------
  // Core Pipeline
  // --------------------------------------------------------------------------

  private async compareAtViewport(viewport: ViewportConfig): Promise<ComparisonReport> {
    // Step 1: Capture snapshots for both pages
    console.log('  Step 1/5: Capturing accessibility tree snapshots...')
    const primarySnapshot = await this.capturePageSnapshot(
      this.config.primaryUrl, 'primary', viewport
    )
    const secondarySnapshot = await this.capturePageSnapshot(
      this.config.secondaryUrl, 'secondary', viewport
    )

    // Step 2: Diff the snapshots
    console.log('  Step 2/5: Diffing accessibility trees...')
    const snapshotDiff = this.diffSnapshots(primarySnapshot, secondarySnapshot, viewport)

    // Step 3: Screenshot diff
    console.log('  Step 3/5: Visual pixel diff...')
    const screenshotDiff = this.diffScreenshots(
      primarySnapshot.screenshotPath,
      secondarySnapshot.screenshotPath,
      viewport
    )

    // Step 4: Style comparison
    let styleDiffs: ElementStyleComparison[] = []
    if (this.config.compareStyles) {
      console.log('  Step 4/5: Comparing computed styles...')
      styleDiffs = this.compareElementStyles(primarySnapshot, secondarySnapshot, viewport)
    }

    // Step 5: Network comparison
    console.log('  Step 5/5: Comparing network requests...')
    const networkComparison = this.compareNetworkCalls(
      primarySnapshot.networkCalls,
      secondarySnapshot.networkCalls
    )

    // Score calculation
    const semanticScore = this.calculateSemanticScore(snapshotDiff)
    const visualScore = screenshotDiff
      ? Math.max(0, 100 - screenshotDiff.diffPercentage)
      : 100
    const styleScore = this.calculateStyleScore(styleDiffs)
    const networkScore = this.calculateNetworkScore(networkComparison)

    // Weighted overall score
    const overallScore = Math.round(
      semanticScore * 0.35 +
      visualScore * 0.30 +
      styleScore * 0.20 +
      networkScore * 0.15
    )

    // Summary
    const summary = this.generateSummary(
      snapshotDiff, screenshotDiff, styleDiffs, networkComparison, overallScore
    )

    return {
      primaryUrl: this.config.primaryUrl,
      secondaryUrl: this.config.secondaryUrl,
      timestamp: new Date().toISOString(),
      viewport: viewport.name,
      snapshotDiff,
      screenshotDiff,
      styleDiffs,
      networkComparison,
      semanticScore,
      visualScore,
      overallScore,
      summary
    }
  }

  // --------------------------------------------------------------------------
  // Snapshot Capture
  // --------------------------------------------------------------------------

  private async capturePageSnapshot(
    url: string,
    label: string,
    viewport: ViewportConfig
  ): Promise<PageSnapshot> {
    const prefix = `${label}-${viewport.name}`

    // Open page with viewport
    this.exec(`open "${url}"`)
    this.sessionActive = true
    this.exec(`set viewport ${viewport.width} ${viewport.height}`)

    // Wait for page load
    try { this.exec(`wait --load networkidle`) } catch { this.exec('wait 4000') }

    // Scroll full page to trigger lazy loading
    this.scrollFullPage()

    // Capture title and current URL
    const title = this.exec('get title').trim()
    const currentUrl = this.exec('get url').trim()

    // Start network tracking if enabled
    let networkCalls: NetworkCall[] = []
    if (this.config.captureNetwork) {
      try {
        const rawRequests = this.exec('network requests --filter ""')
        networkCalls = this.parseNetworkCalls(rawRequests)
      } catch {
        // Network tracking may not be available
      }
    }

    // Capture accessibility tree snapshot
    const snapshotRaw = this.exec('snapshot -i --json')

    // Extract the actual snapshot text from JSON wrapper
    const snapshotText = this.extractSnapshotText(snapshotRaw)
    const snapshotPath = path.join(this.outputDir, `${prefix}-snapshot.txt`)
    fs.writeFileSync(snapshotPath, snapshotText)

    // Capture screenshot
    const screenshotPath = path.join(this.outputDir, `${prefix}-screenshot.png`)
    this.exec(`screenshot "${screenshotPath}" --full`)

    // Parse snapshot into tree
    const tree = this.parseSnapshot(snapshotText)

    // Close session for this page
    this.exec('close')
    this.sessionActive = false

    return {
      url,
      tree,
      raw: snapshotText,
      screenshotPath,
      networkCalls,
      title,
      currentUrl
    }
  }

  private scrollFullPage(): void {
    try {
      // Scroll down in increments to trigger lazy loading
      for (let i = 0; i < 10; i++) {
        this.exec('scroll down 500')
      }
      // Scroll back to top
      this.exec('scroll up 50000')
      // Wait for any lazy-loaded content
      this.exec('wait 1000')
    } catch {
      // Scroll failures are non-fatal
    }
  }

  // --------------------------------------------------------------------------
  // Snapshot Diffing
  // --------------------------------------------------------------------------

  private diffSnapshots(
    primary: PageSnapshot,
    secondary: PageSnapshot,
    viewport: ViewportConfig
  ): SnapshotDiffResult {
    const prefix = viewport.name

    // Save snapshots for baseline comparison
    const primaryPath = path.join(this.outputDir, `${prefix}-primary-snapshot.txt`)
    const secondaryPath = path.join(this.outputDir, `${prefix}-secondary-snapshot.txt`)
    fs.writeFileSync(primaryPath, primary.raw)
    fs.writeFileSync(secondaryPath, secondary.raw)

    // Semantic line-by-line diff of accessibility trees
    const rawDiff = this.manualSnapshotDiff(primary.raw, secondary.raw)

    // Parse diff results
    return this.parseDiffResult(rawDiff, primary, secondary)
  }

  private manualSnapshotDiff(primaryRaw: string, secondaryRaw: string): string {
    const primaryLines = new Set(primaryRaw.split('\n').map(l => l.trim()).filter(Boolean))
    const secondaryLines = new Set(secondaryRaw.split('\n').map(l => l.trim()).filter(Boolean))

    const added: string[] = []
    const removed: string[] = []

    Array.from(secondaryLines).forEach(line => {
      if (!primaryLines.has(line)) {
        added.push(`+ ${line}`)
      }
    })
    Array.from(primaryLines).forEach(line => {
      if (!secondaryLines.has(line)) {
        removed.push(`- ${line}`)
      }
    })

    return [...removed, ...added].join('\n')
  }

  private parseDiffResult(
    rawDiff: string,
    primary: PageSnapshot,
    secondary: PageSnapshot
  ): SnapshotDiffResult {
    const lines = rawDiff.split('\n').filter(l => l.trim())
    const added = lines.filter(l => l.startsWith('+'))
    const removed = lines.filter(l => l.startsWith('-'))
    const changed = lines.filter(l => l.startsWith('~') || l.startsWith('*'))

    // Calculate unchanged by comparing tree node counts
    const primaryNodeCount = this.countNodes(primary.raw)
    const secondaryNodeCount = this.countNodes(secondary.raw)
    const changedCount = added.length + removed.length + changed.length
    const unchanged = Math.max(0, Math.min(primaryNodeCount, secondaryNodeCount) - changedCount)

    return {
      added,
      removed,
      changed,
      unchanged,
      raw: rawDiff
    }
  }

  private countNodes(snapshotRaw: string): number {
    return snapshotRaw.split('\n').filter(l => l.trim() && !l.startsWith('#')).length
  }

  // --------------------------------------------------------------------------
  // Screenshot Diffing
  // --------------------------------------------------------------------------

  private diffScreenshots(
    primaryPath: string,
    secondaryPath: string,
    viewport: ViewportConfig
  ): ScreenshotDiffResult | null {
    if (!fs.existsSync(primaryPath) || !fs.existsSync(secondaryPath)) {
      return null
    }

    const diffPath = path.join(this.outputDir, `${viewport.name}-diff.png`)
    return this.pixelDiff(primaryPath, secondaryPath, diffPath)
  }

  private pixelDiff(
    primaryPath: string,
    secondaryPath: string,
    diffPath: string
  ): ScreenshotDiffResult | null {
    try {
      const { PNG } = require('pngjs')
      const pixelmatchModule = require('pixelmatch')
      const pixelmatch = pixelmatchModule.default || pixelmatchModule

      const img1 = PNG.sync.read(fs.readFileSync(primaryPath))
      const img2 = PNG.sync.read(fs.readFileSync(secondaryPath))

      // Normalize to same dimensions
      const width = Math.max(img1.width, img2.width)
      const height = Math.max(img1.height, img2.height)

      const normalize = (img: any, w: number, h: number) => {
        if (img.width === w && img.height === h) return img.data
        const buf = Buffer.alloc(w * h * 4, 0)
        for (let y = 0; y < Math.min(img.height, h); y++) {
          for (let x = 0; x < Math.min(img.width, w); x++) {
            const srcIdx = (y * img.width + x) * 4
            const dstIdx = (y * w + x) * 4
            buf[dstIdx] = img.data[srcIdx]
            buf[dstIdx + 1] = img.data[srcIdx + 1]
            buf[dstIdx + 2] = img.data[srcIdx + 2]
            buf[dstIdx + 3] = img.data[srcIdx + 3]
          }
        }
        return buf
      }

      const data1 = normalize(img1, width, height)
      const data2 = normalize(img2, width, height)
      const diff = new PNG({ width, height })

      const diffPixels = pixelmatch(data1, data2, diff.data, width, height, {
        threshold: 0.1
      })

      fs.writeFileSync(diffPath, PNG.sync.write(diff))

      const totalPixels = width * height
      return {
        diffPixels,
        totalPixels,
        diffPercentage: Math.round((diffPixels / totalPixels) * 10000) / 100,
        diffImagePath: diffPath
      }
    } catch {
      return null
    }
  }

  // --------------------------------------------------------------------------
  // Style Comparison
  // --------------------------------------------------------------------------

  private compareElementStyles(
    primary: PageSnapshot,
    secondary: PageSnapshot,
    viewport: ViewportConfig
  ): ElementStyleComparison[] {
    const results: ElementStyleComparison[] = []

    // Match elements present in both snapshots by role + name
    const primaryElements = this.extractKeyElements(primary.tree)
    const secondaryElements = this.extractKeyElements(secondary.tree)

    const secondaryNames = new Set(secondaryElements.map(el => `${el.role}:${el.name}`))

    // Find elements that exist on BOTH sites (matched by role + name)
    const seen = new Set<string>()
    const uniqueMatched: SnapshotNode[] = []
    for (const el of primaryElements) {
      const key = `${el.role}:${el.name}`
      if (el.name && el.name.length > 2 && secondaryNames.has(key) && !seen.has(key)) {
        seen.add(key)
        uniqueMatched.push(el)
      }
      if (uniqueMatched.length >= 20) break
    }

    if (uniqueMatched.length === 0) {
      console.log('    No matched elements found for style comparison')
      return results
    }

    console.log(`    Found ${uniqueMatched.length} matched elements for style comparison`)

    const importantProperties = [
      'font-size', 'font-weight', 'font-family', 'color', 'background-color',
      'margin', 'padding', 'display', 'position', 'width', 'height',
      'border', 'text-align', 'line-height', 'opacity', 'visibility'
    ]

    // Map ARIA roles to CSS selectors
    const roleToSelector: Record<string, string> = {
      heading: 'h1,h2,h3,h4,h5,h6',
      link: 'a',
      button: 'button',
      img: 'img',
      navigation: 'nav',
      banner: 'header',
      main: 'main',
      contentinfo: 'footer',
      textbox: 'input,textarea',
      listitem: 'li'
    }

    // Build a single JS script that extracts styles for ALL elements in one eval call.
    // Uses simple var-style JS (no arrow functions) to avoid shell escaping issues.
    const buildBulkScript = (elements: SnapshotNode[]): string => {
      const queries = elements.map((el, i) => {
        const selector = roleToSelector[el.role] || '*'
        const safeName = el.name
          .replace(/\\/g, '\\\\')
          .replace(/'/g, "\\'")
          .replace(/\n/g, ' ')
          .substring(0, 50)
        return `(function(){var els=document.querySelectorAll('${selector}');for(var j=0;j<els.length;j++){var txt=(els[j].textContent||'').trim();if(txt.indexOf('${safeName}')===0){var s=window.getComputedStyle(els[j]);r['${i}']=s.fontSize+'|'+s.fontWeight+'|'+s.fontFamily+'|'+s.color+'|'+s.backgroundColor+'|'+s.margin+'|'+s.padding+'|'+s.display+'|'+s.position+'|'+s.width+'|'+s.height+'|'+s.border+'|'+s.textAlign+'|'+s.lineHeight+'|'+s.opacity+'|'+s.visibility;break;}}})();`
      })
      return `var r={};${queries.join('')}JSON.stringify(r)`
    }

    const parseStyleString = (str: string): Record<string, string> => {
      const parts = str.split('|')
      if (parts.length < 16) return {}
      const props: Record<string, string> = {}
      parts.forEach((val, i) => {
        if (i < importantProperties.length && val) {
          props[importantProperties[i]] = val
        }
      })
      return props
    }

    const extractBulkStyles = (url: string): Map<string, Record<string, string>> => {
      const stylesMap = new Map<string, Record<string, string>>()
      try {
        this.exec(`open "${url}"`)
        this.sessionActive = true
        this.exec(`set viewport ${viewport.width} ${viewport.height}`)
        try { this.exec('wait --load networkidle') } catch { this.exec('wait 3000') }

        // Write bulk extraction script to temp file, pipe via stdin
        const script = buildBulkScript(uniqueMatched)
        const scriptPath = path.join(this.outputDir, `_styles_${Date.now()}.js`)
        fs.writeFileSync(scriptPath, script)

        const evalResult = this.execRaw(`npx agent-browser eval "$(cat '${scriptPath}')"`)

        try { fs.unlinkSync(scriptPath) } catch { /* ignore */ }

        // Parse JSON result
        let resultObj: Record<string, string> = {}
        const trimmed = evalResult.trim()
        try {
          resultObj = JSON.parse(trimmed)
        } catch {
          try {
            const wrapper = JSON.parse(trimmed)
            if (wrapper?.data?.result) resultObj = JSON.parse(wrapper.data.result)
          } catch { /* not parseable */ }
        }

        for (const [idx, styleStr] of Object.entries(resultObj)) {
          const i = parseInt(idx, 10)
          if (i >= 0 && i < uniqueMatched.length && typeof styleStr === 'string') {
            const parsed = parseStyleString(styleStr)
            if (Object.keys(parsed).length > 0) {
              stylesMap.set(`${uniqueMatched[i].role}:${uniqueMatched[i].name}`, parsed)
            }
          }
        }

        this.exec('close')
        this.sessionActive = false
      } catch (err) {
        console.warn(`    Style extraction error for ${url}: ${(err as Error).message}`)
        if (this.sessionActive) { try { this.exec('close') } catch {} }
        this.sessionActive = false
      }
      return stylesMap
    }

    // Extract from both sites
    const primaryStylesMap = extractBulkStyles(this.config.primaryUrl)
    console.log(`    Extracted ${primaryStylesMap.size} primary element styles`)

    const secondaryStylesMap = extractBulkStyles(this.config.secondaryUrl)
    console.log(`    Extracted ${secondaryStylesMap.size} secondary element styles`)

    // Compare
    for (const el of uniqueMatched) {
      const key = `${el.role}:${el.name}`
      const pStyles = primaryStylesMap.get(key)
      const sStyles = secondaryStylesMap.get(key)
      if (!pStyles || !sStyles) continue

      const diffs: StyleDiff[] = []
      for (const prop of importantProperties) {
        const pVal = pStyles[prop] || ''
        const sVal = sStyles[prop] || ''
        if (pVal && sVal && pVal !== sVal) {
          diffs.push({ property: prop, primaryValue: pVal, secondaryValue: sVal })
        }
      }

      if (diffs.length > 0) {
        results.push({
          ref: key,
          role: el.role,
          name: el.name,
          primaryStyles: pStyles,
          secondaryStyles: sStyles,
          diffs
        })
      }
    }

    console.log(`    Found ${results.length} elements with CSS differences`)
    return results
  }

  // --------------------------------------------------------------------------
  // Network Comparison
  // --------------------------------------------------------------------------

  private compareNetworkCalls(
    primaryCalls: NetworkCall[],
    secondaryCalls: NetworkCall[]
  ): NetworkComparisonResult {
    const primaryUrls = new Set(primaryCalls.map(c => this.normalizeNetworkUrl(c.url)))
    const secondaryUrls = new Set(secondaryCalls.map(c => this.normalizeNetworkUrl(c.url)))

    const primaryOnly = primaryCalls.filter(
      c => !secondaryUrls.has(this.normalizeNetworkUrl(c.url))
    )
    const secondaryOnly = secondaryCalls.filter(
      c => !primaryUrls.has(this.normalizeNetworkUrl(c.url))
    )
    const shared = primaryCalls.filter(
      c => secondaryUrls.has(this.normalizeNetworkUrl(c.url))
    )

    return {
      primaryOnly,
      secondaryOnly,
      shared,
      totalPrimary: primaryCalls.length,
      totalSecondary: secondaryCalls.length
    }
  }

  private normalizeNetworkUrl(url: string): string {
    try {
      const u = new URL(url)
      return u.pathname + u.search
    } catch {
      return url
    }
  }

  // --------------------------------------------------------------------------
  // Scoring
  // --------------------------------------------------------------------------

  private calculateSemanticScore(diff: SnapshotDiffResult): number {
    const totalChanges = diff.added.length + diff.removed.length + diff.changed.length
    const totalElements = totalChanges + diff.unchanged
    if (totalElements === 0) return 100
    return Math.round((diff.unchanged / totalElements) * 10000) / 100
  }

  private calculateStyleScore(diffs: ElementStyleComparison[]): number {
    if (diffs.length === 0) return 100
    // Each style diff element reduces score
    const totalDiffProperties = diffs.reduce((sum, d) => sum + d.diffs.length, 0)
    // Assume ~50 important properties across checked elements
    const maxDiffs = diffs.length * 15
    return Math.max(0, Math.round((1 - totalDiffProperties / maxDiffs) * 10000) / 100)
  }

  private calculateNetworkScore(comparison: NetworkComparisonResult): number {
    const total = comparison.totalPrimary + comparison.totalSecondary
    if (total === 0) return 100
    const mismatched = comparison.primaryOnly.length + comparison.secondaryOnly.length
    return Math.max(0, Math.round((1 - mismatched / total) * 10000) / 100)
  }

  // --------------------------------------------------------------------------
  // Parsing Helpers
  // --------------------------------------------------------------------------

  /**
   * Extract the snapshot text from agent-browser's JSON wrapper.
   * agent-browser returns: {"id":"...","success":true,"data":{"snapshot":"- document:\n  - ..."}}
   */
  private extractSnapshotText(raw: string): string {
    try {
      const parsed = JSON.parse(raw)
      if (parsed?.data?.snapshot) {
        return parsed.data.snapshot
      }
    } catch {
      // Not JSON, might already be plain text
    }
    return raw
  }

  private parseSnapshot(raw: string): SnapshotNode[] {
    const nodes: SnapshotNode[] = []
    const lines = raw.split('\n').filter(l => l.trim())

    for (const line of lines) {
      // Parse lines like: - heading "Example Domain" [ref=e1]
      const match = line.match(/^[\s-]*(\w+)\s+"([^"]*)"(?:\s+\[ref=(\w+)\])?/)
      if (match) {
        nodes.push({
          ref: match[3] || '',
          role: match[1],
          name: match[2],
          raw: line.trim()
        })
        continue
      }

      // Parse lines like: - link "More info" [ref=e2]
      const simpleMatch = line.match(/^[\s-]*(\w+)\s+(?:"([^"]*)")?(?:\s*\[ref=(\w+)\])?/)
      if (simpleMatch && simpleMatch[1]) {
        nodes.push({
          ref: simpleMatch[3] || '',
          role: simpleMatch[1],
          name: simpleMatch[2] || '',
          raw: line.trim()
        })
      }
    }

    return nodes
  }

  private extractKeyElements(nodes: SnapshotNode[]): SnapshotNode[] {
    // Extract semantically important elements for comparison
    const importantRoles = new Set([
      'heading', 'link', 'button', 'img', 'navigation', 'banner',
      'main', 'contentinfo', 'form', 'textbox', 'listitem',
      'tab', 'menuitem', 'checkbox', 'radio'
    ])
    return nodes.filter(n => importantRoles.has(n.role) && n.name)
  }

  private parseNetworkCalls(raw: string): NetworkCall[] {
    const calls: NetworkCall[] = []
    const lines = raw.split('\n').filter(l => l.trim())
    for (const line of lines) {
      const match = line.match(/(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+(\S+)(?:\s+(\d+))?/i)
      if (match) {
        calls.push({
          method: match[1].toUpperCase(),
          url: match[2],
          status: match[3] ? parseInt(match[3], 10) : undefined
        })
      }
    }
    return calls
  }

  // --------------------------------------------------------------------------
  // Summary & Reporting
  // --------------------------------------------------------------------------

  private generateSummary(
    snapshotDiff: SnapshotDiffResult,
    screenshotDiff: ScreenshotDiffResult | null,
    styleDiffs: ElementStyleComparison[],
    networkComparison: NetworkComparisonResult,
    overallScore: number
  ): string[] {
    const summary: string[] = []

    // Overall
    summary.push(`Overall parity score: ${overallScore}%`)

    // Semantic diff
    const totalChanges = snapshotDiff.added.length + snapshotDiff.removed.length + snapshotDiff.changed.length
    if (totalChanges === 0) {
      summary.push('Accessibility trees are identical — content parity is perfect')
    } else {
      summary.push(
        `Accessibility tree diff: ${snapshotDiff.added.length} added, ` +
        `${snapshotDiff.removed.length} removed, ${snapshotDiff.changed.length} changed elements`
      )
    }

    // Visual diff
    if (screenshotDiff) {
      if (screenshotDiff.diffPercentage < 1) {
        summary.push('Visual diff: < 1% pixel difference (near-identical)')
      } else if (screenshotDiff.diffPercentage < 5) {
        summary.push(`Visual diff: ${screenshotDiff.diffPercentage}% pixel difference (minor)`)
      } else {
        summary.push(`Visual diff: ${screenshotDiff.diffPercentage}% pixel difference (significant)`)
      }
    }

    // Style diffs
    if (styleDiffs.length > 0) {
      const totalDiffProps = styleDiffs.reduce((sum, d) => sum + d.diffs.length, 0)
      summary.push(
        `CSS differences: ${totalDiffProps} property differences across ${styleDiffs.length} elements`
      )
      // Top 3 most impactful
      const topDiffs = styleDiffs
        .sort((a, b) => b.diffs.length - a.diffs.length)
        .slice(0, 3)
      for (const d of topDiffs) {
        summary.push(
          `  - ${d.role} "${d.name}": ${d.diffs.map(dd => dd.property).join(', ')}`
        )
      }
    }

    // Network diff
    if (networkComparison.primaryOnly.length > 0 || networkComparison.secondaryOnly.length > 0) {
      summary.push(
        `Network: ${networkComparison.primaryOnly.length} requests only on primary, ` +
        `${networkComparison.secondaryOnly.length} only on secondary`
      )
    }

    return summary
  }

  private writeSummaryReport(reports: ComparisonReport[]): void {
    const lines: string[] = [
      '═══════════════════════════════════════════════════════════════',
      '  PARITY COMPARISON REPORT (agent-browser PoC)',
      '═══════════════════════════════════════════════════════════════',
      '',
      `Primary:   ${this.config.primaryUrl}`,
      `Secondary: ${this.config.secondaryUrl}`,
      `Timestamp: ${new Date().toISOString()}`,
      ''
    ]

    for (const report of reports) {
      lines.push(`── Viewport: ${report.viewport} ──────────────────────────────`)
      lines.push('')
      lines.push(`  Semantic Score:  ${report.semanticScore}%`)
      lines.push(`  Visual Score:    ${report.visualScore}%`)
      lines.push(`  Overall Score:   ${report.overallScore}%`)
      lines.push('')
      for (const s of report.summary) {
        lines.push(`  ${s}`)
      }
      lines.push('')

      // Snapshot diff details
      if (report.snapshotDiff.added.length > 0) {
        lines.push('  Added elements (on secondary only):')
        for (const a of report.snapshotDiff.added.slice(0, 10)) {
          lines.push(`    ${a}`)
        }
        if (report.snapshotDiff.added.length > 10) {
          lines.push(`    ... and ${report.snapshotDiff.added.length - 10} more`)
        }
        lines.push('')
      }

      if (report.snapshotDiff.removed.length > 0) {
        lines.push('  Removed elements (on primary only):')
        for (const r of report.snapshotDiff.removed.slice(0, 10)) {
          lines.push(`    ${r}`)
        }
        if (report.snapshotDiff.removed.length > 10) {
          lines.push(`    ... and ${report.snapshotDiff.removed.length - 10} more`)
        }
        lines.push('')
      }

      // Style diffs
      if (report.styleDiffs.length > 0) {
        lines.push('  CSS Differences:')
        for (const sd of report.styleDiffs.slice(0, 5)) {
          lines.push(`    ${sd.role} "${sd.name}":`)
          for (const d of sd.diffs) {
            lines.push(`      ${d.property}: "${d.primaryValue}" → "${d.secondaryValue}"`)
          }
        }
        lines.push('')
      }

      // Network diff
      if (report.networkComparison.primaryOnly.length > 0) {
        lines.push('  Requests only on primary:')
        for (const n of report.networkComparison.primaryOnly.slice(0, 5)) {
          lines.push(`    ${n.method} ${n.url}`)
        }
        lines.push('')
      }

      if (report.networkComparison.secondaryOnly.length > 0) {
        lines.push('  Requests only on secondary:')
        for (const n of report.networkComparison.secondaryOnly.slice(0, 5)) {
          lines.push(`    ${n.method} ${n.url}`)
        }
        lines.push('')
      }
    }

    lines.push('═══════════════════════════════════════════════════════════════')

    const summaryPath = path.join(this.outputDir, 'comparison-summary.txt')
    fs.writeFileSync(summaryPath, lines.join('\n'))
    console.log(`[AgentBrowser] Summary saved to ${summaryPath}`)

    // Also print to console
    console.log('\n' + lines.join('\n'))
  }

  // --------------------------------------------------------------------------
  // Agent-Browser CLI Wrapper
  // --------------------------------------------------------------------------

  private exec(command: string): string {
    const fullCmd = `npx agent-browser ${command}`
    try {
      const result = execSync(fullCmd, {
        encoding: 'utf-8',
        timeout: this.config.timeout! + 10000,
        cwd: process.cwd(),
        stdio: ['pipe', 'pipe', 'pipe']
      })
      return result
    } catch (err: any) {
      if (err.stdout) return err.stdout
      throw err
    }
  }

  /**
   * Execute a raw shell command (not prefixed with agent-browser).
   * Used for piping scripts via stdin.
   */
  private execRaw(command: string): string {
    try {
      const result = execSync(command, {
        encoding: 'utf-8',
        timeout: this.config.timeout! + 10000,
        cwd: process.cwd(),
        stdio: ['pipe', 'pipe', 'pipe']
      })
      return result
    } catch (err: any) {
      if (err.stdout) return err.stdout
      throw err
    }
  }

  /**
   * Cleanup: ensure browser sessions are closed
   */
  async cleanup(): Promise<void> {
    if (this.sessionActive) {
      try {
        this.exec('close')
      } catch {
        // Best effort
      }
      this.sessionActive = false
    }
  }
}
