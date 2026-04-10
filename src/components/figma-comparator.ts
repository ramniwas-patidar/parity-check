/**
 * Figma-to-Website Comparator
 *
 * Compares a Figma design (primary source of truth) against a live website.
 *
 * Flow:
 * 1. Parse Figma URL → extract file key + node ID
 * 2. Figma API → export node as image + extract text/layout data
 * 3. agent-browser → capture website screenshot + accessibility tree
 * 4. pixelmatch → visual diff between Figma export and website screenshot
 * 5. Text comparison → Figma text nodes vs website content
 * 6. Generate report
 */

import { execSync } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import * as https from 'https'
import * as http from 'http'

// ============================================================================
// Types
// ============================================================================

export interface FigmaComparisonConfig {
  /** Figma design URL (primary) */
  figmaUrl: string
  /** Website URL to compare against (secondary) */
  websiteUrl: string
  /** Figma personal access token */
  figmaToken: string
  /** Viewports to test */
  viewports?: FigmaViewportConfig[]
  /** Output directory */
  outputDir?: string
  /** Timeout for website crawling (ms) */
  timeout?: number
  /** Figma export scale (1-4) */
  figmaScale?: number
  /** Figma export format */
  figmaFormat?: 'png' | 'jpg' | 'svg'
  /** Auto-detect viewport from Figma frame dimensions (default: true) */
  autoViewport?: boolean
}

export interface FigmaViewportConfig {
  name: string
  width: number
  height: number
}

export interface FigmaNodeData {
  fileKey: string
  nodeId: string
  nodeName: string
  imageUrl: string
  imagePath: string
  textNodes: FigmaTextNode[]
  width: number
  height: number
  children: FigmaNodeInfo[]
}

export interface FigmaTextNode {
  id: string
  name: string
  text: string
  fontSize: number
  fontFamily: string
  fontWeight: number
  color: string
  textAlign: string
  lineHeight: number | string
  letterSpacing: number
}

export interface FigmaNodeInfo {
  id: string
  name: string
  type: string
  visible: boolean
  x: number
  y: number
  width: number
  height: number
}

export interface WebsiteData {
  screenshotPath: string
  snapshotRaw: string
  textContent: string[]
  title: string
  styles: Record<string, Record<string, string>>
}

export interface StyleComparisonItem {
  figmaText: string
  property: string
  figmaValue: string
  websiteValue: string
  match: boolean
}

export interface FigmaComparisonReport {
  figmaUrl: string
  websiteUrl: string
  timestamp: string
  viewport: string
  visualDiff: {
    diffPixels: number
    totalPixels: number
    diffPercentage: number
    diffImagePath: string
  } | null
  textComparison: {
    figmaTexts: string[]
    websiteTexts: string[]
    matched: string[]
    missingOnWebsite: string[]
    extraOnWebsite: string[]
    matchPercentage: number
  }
  styleComparison: StyleComparisonItem[]
  layoutComparison: {
    figmaComponents: number
    websiteElements: number
    figmaWidth: number
    figmaHeight: number
  }
  overallScore: number
  summary: string[]
}

// ============================================================================
// Figma URL Parser
// ============================================================================

export function parseFigmaUrl(url: string): { fileKey: string; nodeId: string } {
  // Format: https://www.figma.com/design/:file_key/:file_name?node-id=:id
  // or: https://www.figma.com/file/:file_key/:file_name?node-id=:id
  const urlObj = new URL(url)
  const pathParts = urlObj.pathname.split('/').filter(Boolean)

  // Find file key (after /design/ or /file/)
  let fileKey = ''
  for (let i = 0; i < pathParts.length; i++) {
    if (pathParts[i] === 'design' || pathParts[i] === 'file') {
      fileKey = pathParts[i + 1] || ''
      break
    }
  }

  if (!fileKey) {
    throw new Error(`Could not extract file key from Figma URL: ${url}`)
  }

  // Extract node-id from query params
  let nodeId = urlObj.searchParams.get('node-id') || ''

  // Figma URL uses hyphen format (64-278), API uses colon format (64:278)
  nodeId = nodeId.replace(/-/g, ':')

  return { fileKey, nodeId }
}

// ============================================================================
// Figma Comparator
// ============================================================================

export class FigmaComparator {
  private config: FigmaComparisonConfig
  private outputDir: string
  private sessionActive = false

  constructor(config: FigmaComparisonConfig) {
    this.config = {
      viewports: [{ name: 'auto', width: 1440, height: 900 }],
      outputDir: './parity-reports/latest',
      timeout: 30000,
      figmaScale: 1,
      figmaFormat: 'png',
      autoViewport: true,
      ...config
    }
    this.outputDir = path.resolve(this.config.outputDir!)
    fs.mkdirSync(this.outputDir, { recursive: true })
  }

  // --------------------------------------------------------------------------
  // Public API
  // --------------------------------------------------------------------------

  async compare(): Promise<FigmaComparisonReport[]> {
    const reports: FigmaComparisonReport[] = []

    console.log('[Figma Comparator] Starting comparison...')
    console.log(`  Figma:   ${this.config.figmaUrl}`)
    console.log(`  Website: ${this.config.websiteUrl}`)

    // Step 1: Extract Figma design data
    // Cache is stored in a shared .figma-cache/ directory (not per output run).
    // Key = nodeId so different Figma nodes never share a cache entry.
    // This avoids re-fetching unchanged Figma data on every run and prevents rate limits.
    console.log('\n  Step 1: Fetching Figma design data...')
    const { nodeId } = parseFigmaUrl(this.config.figmaUrl)
    const safeNodeId = nodeId.replace(/:/g, '-')
    const cacheDir = path.resolve('.figma-cache')
    fs.mkdirSync(cacheDir, { recursive: true })
    const cachePath = path.join(cacheDir, `${safeNodeId}.json`)
    const imageFile = path.join(cacheDir, `${safeNodeId}.png`)
    let figmaData: FigmaNodeData
    if (fs.existsSync(cachePath) && fs.existsSync(imageFile)) {
      console.log('  Using cached Figma data (from .figma-cache/)...')
      figmaData = JSON.parse(fs.readFileSync(cachePath, 'utf-8'))
      // Update imagePath to point to cache location
      figmaData.imagePath = imageFile
    } else {
      figmaData = await this.fetchFigmaData()
      // Store image in cache dir too
      if (fs.existsSync(figmaData.imagePath)) {
        fs.copyFileSync(figmaData.imagePath, imageFile)
        figmaData.imagePath = imageFile
      }
      fs.writeFileSync(cachePath, JSON.stringify(figmaData, null, 2))
    }
    console.log(`  Figma node: "${figmaData.nodeName}" (${figmaData.width}x${figmaData.height})`)
    console.log(`  Found ${figmaData.textNodes.length} text nodes, ${figmaData.children.length} components`)

    // Auto-detect viewport from Figma frame dimensions
    // This means users never need to specify --viewports manually
    if (this.config.autoViewport !== false) {
      const w = Math.round(figmaData.width)
      const h = Math.max(Math.round(figmaData.height), 768)
      this.config.viewports = [{ name: `${w}x${h}`, width: w, height: h }]
      console.log(`  Auto viewport: ${w}x${h} (matched to Figma frame)`)
    }

    // Step 2: Compare at each viewport
    for (const viewport of this.config.viewports!) {
      console.log(`\n  Viewport: ${viewport.name} (${viewport.width}x${viewport.height})`)

      try {
        const report = await this.compareAtViewport(figmaData, viewport)
        reports.push(report)
      } catch (err) {
        console.error(`  Error at viewport ${viewport.name}:`, (err as Error).message)
      }
    }

    // Write reports
    const reportPath = path.join(this.outputDir, 'figma-comparison-report.json')
    fs.writeFileSync(reportPath, JSON.stringify(reports, null, 2))
    console.log(`\n[Figma Comparator] Report saved to ${reportPath}`)

    this.writeSummaryReport(reports, figmaData)

    return reports
  }

  // --------------------------------------------------------------------------
  // Figma API
  // --------------------------------------------------------------------------

  private async fetchFigmaData(): Promise<FigmaNodeData> {
    const { fileKey, nodeId } = parseFigmaUrl(this.config.figmaUrl)
    console.log(`  File key: ${fileKey}, Node ID: ${nodeId}`)

    // Fetch node data from Figma API
    const nodeData = await this.figmaApiGet(
      `/v1/files/${fileKey}/nodes?ids=${encodeURIComponent(nodeId)}&geometry=paths`
    )

    const nodeDoc = nodeData.nodes?.[nodeId]?.document
    if (!nodeDoc) {
      throw new Error(`Node ${nodeId} not found in Figma file ${fileKey}`)
    }

    // Extract text nodes recursively
    const textNodes = this.extractTextNodes(nodeDoc)

    // Extract child components
    const children = this.extractChildInfo(nodeDoc)

    // Export node as image
    const imageData = await this.figmaApiGet(
      `/v1/images/${fileKey}?ids=${encodeURIComponent(nodeId)}&scale=${this.config.figmaScale}&format=${this.config.figmaFormat}`
    )

    const imageUrl = imageData.images?.[nodeId]
    if (!imageUrl) {
      throw new Error(`Failed to export image for node ${nodeId}`)
    }

    // Download image
    // Download directly into the shared cache dir
    const cacheDir = path.resolve('.figma-cache')
    fs.mkdirSync(cacheDir, { recursive: true })
    const safeId = nodeId.replace(/:/g, '-')
    const imagePath = path.join(cacheDir, `${safeId}.png`)
    await this.downloadFile(imageUrl, imagePath)
    console.log(`  Figma image cached to: ${imagePath}`)

    return {
      fileKey,
      nodeId,
      nodeName: nodeDoc.name || 'Unnamed',
      imageUrl,
      imagePath,
      textNodes,
      width: nodeDoc.absoluteBoundingBox?.width || nodeDoc.size?.x || 1440,
      height: nodeDoc.absoluteBoundingBox?.height || nodeDoc.size?.y || 900,
      children
    }
  }

  private extractTextNodes(node: any, result: FigmaTextNode[] = []): FigmaTextNode[] {
    if (node.type === 'TEXT' && node.characters) {
      const style = node.style || {}
      const fills = node.fills || []
      const solidFill = fills.find((f: any) => f.type === 'SOLID' && f.visible !== false)
      const color = solidFill?.color
        ? `rgb(${Math.round(solidFill.color.r * 255)}, ${Math.round(solidFill.color.g * 255)}, ${Math.round(solidFill.color.b * 255)})`
        : ''

      // Resolve actual font-weight: Figma's node.style gives the base style, but
      // character-level overrides in styleOverrideTable may apply a different weight.
      // Use the most commonly occurring override weight (or base if no overrides).
      let fontWeight = style.fontWeight || 400
      if (node.styleOverrideTable && typeof node.styleOverrideTable === 'object') {
        const overrides = Object.values(node.styleOverrideTable) as any[]
        const weightOverrides = overrides.filter((o: any) => o.fontWeight != null)
        if (weightOverrides.length > 0) {
          const weightCounts: Record<number, number> = {}
          weightOverrides.forEach((o: any) => {
            weightCounts[o.fontWeight] = (weightCounts[o.fontWeight] || 0) + 1
          })
          fontWeight = parseInt(
            Object.entries(weightCounts).sort((a, b) => b[1] - a[1])[0][0],
            10
          )
        }
      }

      // Similarly resolve font-size overrides
      let fontSize = style.fontSize || 0
      if (node.styleOverrideTable && typeof node.styleOverrideTable === 'object') {
        const overrides = Object.values(node.styleOverrideTable) as any[]
        const sizeOverrides = overrides.filter((o: any) => o.fontSize != null)
        if (sizeOverrides.length > 0) {
          const sizeCounts: Record<number, number> = {}
          sizeOverrides.forEach((o: any) => {
            sizeCounts[o.fontSize] = (sizeCounts[o.fontSize] || 0) + 1
          })
          fontSize = parseFloat(
            Object.entries(sizeCounts).sort((a, b) => b[1] - a[1])[0][0]
          )
        }
      }

      result.push({
        id: node.id,
        name: node.name,
        text: node.characters,
        fontSize,
        fontFamily: style.fontFamily || '',
        fontWeight,
        color,
        textAlign: style.textAlignHorizontal || 'LEFT',
        lineHeight: style.lineHeightPx || style.lineHeightPercent || 'auto',
        letterSpacing: style.letterSpacing || 0
      })
    }

    if (node.children) {
      for (const child of node.children) {
        this.extractTextNodes(child, result)
      }
    }

    return result
  }

  private extractChildInfo(node: any, result: FigmaNodeInfo[] = []): FigmaNodeInfo[] {
    if (node.children) {
      for (const child of node.children) {
        const bbox = child.absoluteBoundingBox || {}
        result.push({
          id: child.id,
          name: child.name,
          type: child.type,
          visible: child.visible !== false,
          x: bbox.x || 0,
          y: bbox.y || 0,
          width: bbox.width || 0,
          height: bbox.height || 0
        })
        // Only go 2 levels deep
        if (child.children && result.length < 200) {
          this.extractChildInfo(child, result)
        }
      }
    }
    return result
  }

  private figmaApiGet(endpoint: string): Promise<any> {
    return new Promise((resolve, reject) => {
      const url = `https://api.figma.com${endpoint}`
      const options = {
        headers: {
          'X-Figma-Token': this.config.figmaToken
        }
      }

      https.get(url, options, (res) => {
        let data = ''
        res.on('data', (chunk) => { data += chunk })
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data)
            if (parsed.err || parsed.status === 403) {
              reject(new Error(`Figma API error: ${parsed.err || parsed.status}`))
              return
            }
            resolve(parsed)
          } catch (e) {
            reject(new Error(`Failed to parse Figma API response: ${data.substring(0, 200)}`))
          }
        })
        res.on('error', reject)
      }).on('error', reject)
    })
  }

  private downloadFile(url: string, dest: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const protocol = url.startsWith('https') ? https : http
      const file = fs.createWriteStream(dest)
      protocol.get(url, (res) => {
        // Handle redirects
        if (res.statusCode === 301 || res.statusCode === 302) {
          const redirectUrl = res.headers.location
          if (redirectUrl) {
            this.downloadFile(redirectUrl, dest).then(resolve).catch(reject)
            return
          }
        }
        res.pipe(file)
        file.on('finish', () => { file.close(); resolve() })
      }).on('error', (err) => {
        fs.unlink(dest, () => {})
        reject(err)
      })
    })
  }

  // --------------------------------------------------------------------------
  // Website Capture
  // --------------------------------------------------------------------------

  private captureWebsite(viewport: FigmaViewportConfig): WebsiteData {
    console.log('  Step 2: Capturing website...')

    this.exec(`open "${this.config.websiteUrl}"`)
    this.sessionActive = true
    this.exec(`set viewport ${viewport.width} ${viewport.height}`)

    try { this.exec('wait --load networkidle') } catch { this.exec('wait 3000') }

    // Scroll to load lazy content
    try {
      for (let i = 0; i < 10; i++) this.exec('scroll down 500')
      this.exec('scroll up 50000')
      this.exec('wait 1000')
    } catch { /* non-fatal */ }

    const title = this.exec('get title').trim()

    // Screenshot
    const screenshotPath = path.join(this.outputDir, `website-${viewport.name}.png`)
    this.exec(`screenshot "${screenshotPath}" --full`)

    // Accessibility tree snapshot
    const snapshotRaw = this.exec('snapshot -i --json')
    const snapshotText = this.extractSnapshotText(snapshotRaw)
    fs.writeFileSync(
      path.join(this.outputDir, `website-${viewport.name}-snapshot.txt`),
      snapshotText
    )

    // Extract all visible text from the page
    const textContent = this.extractWebsiteTexts(snapshotText)

    // Extract computed styles for text elements via bulk JS eval
    const styles = this.extractWebsiteStyles(this.figmaTexts)

    this.exec('close')
    this.sessionActive = false

    return { screenshotPath, snapshotRaw: snapshotText, textContent, title, styles }
  }

  // figmaTexts stored during compare for style extraction
  private figmaTexts: FigmaTextNode[] = []

  private extractSnapshotText(raw: string): string {
    try {
      const parsed = JSON.parse(raw)
      if (parsed?.data?.snapshot) return parsed.data.snapshot
    } catch { /* not JSON */ }
    return raw
  }

  private extractWebsiteTexts(snapshot: string): string[] {
    const texts: string[] = []
    const lines = snapshot.split('\n')

    for (const line of lines) {
      // Extract text from: - heading "Some text" or - text: "some text"
      const headingMatch = line.match(/heading\s+"([^"]+)"/)
      if (headingMatch) { texts.push(headingMatch[1]); continue }

      const textMatch = line.match(/(?:text|paragraph):\s*(.+)$/)
      if (textMatch) { texts.push(textMatch[1].trim()); continue }

      const linkMatch = line.match(/link\s+"([^"]+)"/)
      if (linkMatch && linkMatch[1].length > 2) { texts.push(linkMatch[1]); continue }

      const buttonMatch = line.match(/button\s+"([^"]+)"/)
      if (buttonMatch) { texts.push(buttonMatch[1]); continue }
    }

    return texts
  }

  /**
   * Extract computed CSS styles from website for elements matching Figma text nodes.
   * Runs a single bulk JS eval to get styles for all matched elements at once.
   */
  private extractWebsiteStyles(figmaTextNodes: FigmaTextNode[]): Record<string, Record<string, string>> {
    const stylesMap: Record<string, Record<string, string>> = {}
    if (figmaTextNodes.length === 0) return stylesMap

    // Build bulk JS to find each Figma text on the page and extract its styles.
    //
    // Strategy for accurate element matching:
    // 1. Find ALL elements whose textContent matches the Figma text
    // 2. Among matches, prefer the INNERMOST element (shortest textContent)
    // 3. Among same-length matches, prefer LEAF nodes (children have different text)
    // 4. Track already-used elements globally so duplicate Figma texts (e.g., "Shop Now"
    //    appearing 3 times) each match a DIFFERENT DOM element in page order
    // 5. Prefer semantic elements (h1-h6, span, strong, a, button, p) over div
    const queries = figmaTextNodes.map((node, i) => {
      const safeText = node.text
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/\n/g, ' ')
        .substring(0, 50)
        .trim()

      // Style hints from Figma for smarter element selection
      const figmaFontSize = node.fontSize || 0
      const colorMatch = (node.color || '').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
      const figmaR = colorMatch ? parseInt(colorMatch[1]) : -1
      const figmaG = colorMatch ? parseInt(colorMatch[2]) : -1
      const figmaB = colorMatch ? parseInt(colorMatch[3]) : -1

      // Style-guided selection:
      // 1. Find all elements whose text matches the Figma text
      // 2. For each candidate, compute getComputedStyle immediately
      // 3. Score by: font-size proximity to Figma (primary) + color proximity (secondary)
      // 4. Also rank: innermost element (shortest text), semantic over div
      // 5. Pick the candidate with the best combined score
      // This ensures "Faster Muscle Growth" picks the white-text hero version (not dark card),
      // and "Maximum Muscle Growth" picks the 27px card title (not the 76.5px heading).
      return `(function(){var all=document.querySelectorAll('h1,h2,h3,h4,h5,h6,span,strong,em,b,a,button,p,li,label,div');var candidates=[];for(var j=0;j<all.length;j++){if(used.has(all[j]))continue;if(all[j].closest('header,footer,nav,[role=banner],[role=contentinfo],[role=navigation]'))continue;var txt=(all[j].textContent||'').replace(/\\s+/g,' ').trim();if(txt.indexOf('${safeText}')===0||txt==='${safeText}'){var tag=all[j].tagName.toLowerCase();var priority=tag==='div'?2:0;var isLeaf=true;var ch=all[j].children;for(var k=0;k<ch.length;k++){var ct=(ch[k].textContent||'').replace(/\\s+/g,' ').trim();if(ct===txt){isLeaf=false;break;}}if(!isLeaf)priority+=1;var cs=window.getComputedStyle(all[j]);var elFs=parseFloat(cs.fontSize)||0;var fsDiff=Math.abs(elFs-${figmaFontSize});var colorScore=0;${figmaR >= 0 ? `var cm=/rgba?\\(\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)/.exec(cs.color);if(cm){colorScore=Math.abs(parseInt(cm[1])-${figmaR})+Math.abs(parseInt(cm[2])-${figmaG})+Math.abs(parseInt(cm[3])-${figmaB});}` : ''}var styleScore=fsDiff*5+Math.min(colorScore,150);candidates.push({el:all[j],len:txt.length,pri:priority,ss:styleScore,cs:cs});}}candidates.sort(function(a,b){var aGood=a.ss<=75?0:1,bGood=b.ss<=75?0:1;if(aGood!==bGood)return aGood-bGood;if(Math.abs(a.ss-b.ss)>15)return a.ss-b.ss;return a.pri===b.pri?a.len-b.len:a.pri-b.pri;});if(candidates.length>0){var best=candidates[0];used.add(best.el);var s=best.cs;r['${i}']=s.fontSize+'|'+s.fontWeight+'|'+s.fontFamily+'|'+s.color+'|'+s.backgroundColor+'|'+s.textAlign+'|'+s.lineHeight+'|'+s.letterSpacing+'|'+s.padding+'|'+s.margin+'|'+s.borderRadius+'|'+s.display+'|'+s.width+'|'+s.height;}})();`
    })

    const script = `var r={};var used=new Set();${queries.join('')}JSON.stringify(r)`
    const scriptPath = path.join(this.outputDir, `_figma_styles_${Date.now()}.js`)
    fs.writeFileSync(scriptPath, script)

    try {
      const evalResult = this.execRaw(`npx agent-browser eval "$(cat '${scriptPath}')"`)
      try { fs.unlinkSync(scriptPath) } catch { /* ignore */ }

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

      const propNames = [
        'font-size', 'font-weight', 'font-family', 'color', 'background-color',
        'text-align', 'line-height', 'letter-spacing', 'padding', 'margin',
        'border-radius', 'display', 'width', 'height'
      ]

      for (const [idx, styleStr] of Object.entries(resultObj)) {
        const i = parseInt(idx, 10)
        if (i >= 0 && i < figmaTextNodes.length && typeof styleStr === 'string') {
          const parts = styleStr.split('|')
          const parsed: Record<string, string> = {}
          parts.forEach((val, pi) => {
            if (pi < propNames.length && val) {
              parsed[propNames[pi]] = val
            }
          })
          if (Object.keys(parsed).length > 0) {
            // Use index-prefixed key so duplicate texts (e.g. "Shop Now" × 3) each
            // store their own matched element styles without overwriting each other.
            stylesMap[`${i}__${figmaTextNodes[i].text.substring(0, 55)}`] = parsed
          }
        }
      }
    } catch (err) {
      console.warn(`    Style extraction error: ${(err as Error).message}`)
      try { fs.unlinkSync(scriptPath) } catch { /* ignore */ }
    }

    return stylesMap
  }

  private execRaw(command: string): string {
    try {
      return execSync(command, {
        encoding: 'utf-8',
        timeout: this.config.timeout! + 10000,
        cwd: process.cwd(),
        stdio: ['pipe', 'pipe', 'pipe']
      })
    } catch (err: any) {
      if (err.stdout) return err.stdout
      throw err
    }
  }

  // --------------------------------------------------------------------------
  // Comparison
  // --------------------------------------------------------------------------

  private async compareAtViewport(
    figmaData: FigmaNodeData,
    viewport: FigmaViewportConfig
  ): Promise<FigmaComparisonReport> {
    // Store figma texts for style extraction during website capture
    this.figmaTexts = figmaData.textNodes

    // Capture website (includes style extraction)
    const websiteData = this.captureWebsite(viewport)

    // Step 3: Visual diff
    console.log('  Step 3: Visual comparison...')
    const visualDiff = this.visualCompare(figmaData, websiteData, viewport)

    // Step 4: Text comparison
    console.log('  Step 4: Text content comparison...')
    const textComparison = this.compareTexts(figmaData, websiteData)

    // Step 5: Style/CSS comparison (Figma design tokens vs website computed styles)
    console.log('  Step 5: CSS & color comparison...')
    const styleComparison = this.compareStyles(figmaData, websiteData)
    console.log(`    Found ${styleComparison.length} style differences`)

    // Step 6: Layout comparison
    const layoutComparison = {
      figmaComponents: figmaData.children.filter(c => c.visible).length,
      websiteElements: websiteData.textContent.length,
      figmaWidth: figmaData.width,
      figmaHeight: figmaData.height
    }

    // Scoring
    const visualScore = visualDiff ? Math.max(0, 100 - visualDiff.diffPercentage) : 50
    const textScore = textComparison.matchPercentage
    const styleMatchCount = styleComparison.filter(s => s.match).length
    const styleTotalCount = styleComparison.length || 1
    const styleScore = Math.round((styleMatchCount / styleTotalCount) * 100)
    const overallScore = Math.round(visualScore * 0.35 + textScore * 0.35 + styleScore * 0.30)

    // Summary
    const summary = this.generateSummary(visualDiff, textComparison, styleComparison, layoutComparison, overallScore)

    return {
      figmaUrl: this.config.figmaUrl,
      websiteUrl: this.config.websiteUrl,
      timestamp: new Date().toISOString(),
      viewport: viewport.name,
      visualDiff,
      textComparison,
      styleComparison,
      layoutComparison,
      overallScore,
      summary
    }
  }

  private visualCompare(
    figmaData: FigmaNodeData,
    websiteData: WebsiteData,
    viewport: FigmaViewportConfig
  ): FigmaComparisonReport['visualDiff'] {
    if (!fs.existsSync(figmaData.imagePath) || !fs.existsSync(websiteData.screenshotPath)) {
      return null
    }

    try {
      const { PNG } = require('pngjs')
      const pixelmatchModule = require('pixelmatch')
      const pixelmatch = pixelmatchModule.default || pixelmatchModule

      const figmaImg = PNG.sync.read(fs.readFileSync(figmaData.imagePath))
      const webImg = PNG.sync.read(fs.readFileSync(websiteData.screenshotPath))

      // Use the figma design dimensions as the comparison target
      // Scale website screenshot to match figma dimensions for fair comparison
      const width = figmaImg.width
      const height = Math.min(figmaImg.height, webImg.height)

      const normalize = (img: any, w: number, h: number): Buffer => {
        const buf = Buffer.alloc(w * h * 4, 0)
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const srcX = Math.min(x, img.width - 1)
            const srcY = Math.min(y, img.height - 1)
            const srcIdx = (srcY * img.width + srcX) * 4
            const dstIdx = (y * w + x) * 4
            buf[dstIdx] = img.data[srcIdx]
            buf[dstIdx + 1] = img.data[srcIdx + 1]
            buf[dstIdx + 2] = img.data[srcIdx + 2]
            buf[dstIdx + 3] = img.data[srcIdx + 3]
          }
        }
        return buf
      }

      const data1 = normalize(figmaImg, width, height)
      const data2 = normalize(webImg, width, height)
      const diff = new PNG({ width, height })

      const diffPixels = pixelmatch(data1, data2, diff.data, width, height, {
        threshold: 0.2 // Slightly higher threshold for design-vs-implementation
      })

      const diffPath = path.join(this.outputDir, `figma-vs-website-${viewport.name}-diff.png`)
      fs.writeFileSync(diffPath, PNG.sync.write(diff))

      const totalPixels = width * height
      return {
        diffPixels,
        totalPixels,
        diffPercentage: Math.round((diffPixels / totalPixels) * 10000) / 100,
        diffImagePath: diffPath
      }
    } catch (err) {
      console.warn(`  Visual diff error: ${(err as Error).message}`)
      return null
    }
  }

  private compareTexts(
    figmaData: FigmaNodeData,
    websiteData: WebsiteData
  ): FigmaComparisonReport['textComparison'] {
    const figmaTexts = figmaData.textNodes
      .map(t => t.text.trim())
      .filter(t => t.length > 1)

    const websiteTexts = websiteData.textContent
      .filter(t => t.length > 1)

    // Normalize for comparison
    const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
    const figmaNormalized = figmaTexts.map(normalize)
    const websiteNormalized = websiteTexts.map(normalize)

    // Find matches using fuzzy matching
    const matched: string[] = []
    const missingOnWebsite: string[] = []
    const websiteMatched = new Set<number>()

    for (let i = 0; i < figmaNormalized.length; i++) {
      const figmaText = figmaNormalized[i]
      let bestMatch = -1
      let bestScore = 0

      for (let j = 0; j < websiteNormalized.length; j++) {
        if (websiteMatched.has(j)) continue
        const score = this.textSimilarity(figmaText, websiteNormalized[j])
        if (score > bestScore) {
          bestScore = score
          bestMatch = j
        }
      }

      if (bestScore >= 0.6 && bestMatch >= 0) {
        matched.push(figmaTexts[i])
        websiteMatched.add(bestMatch)
      } else {
        missingOnWebsite.push(figmaTexts[i])
      }
    }

    const extraOnWebsite = websiteTexts.filter((_, i) => !websiteMatched.has(i))

    const total = figmaTexts.length
    const matchPercentage = total > 0 ? Math.round((matched.length / total) * 10000) / 100 : 100

    return {
      figmaTexts,
      websiteTexts,
      matched,
      missingOnWebsite,
      extraOnWebsite,
      matchPercentage
    }
  }

  private textSimilarity(a: string, b: string): number {
    if (a === b) return 1

    // Check if one contains the other
    if (a.includes(b) || b.includes(a)) return 0.8

    // Jaccard word similarity
    const wordsA = new Set(a.split(/\s+/))
    const wordsB = new Set(b.split(/\s+/))
    let intersection = 0
    wordsA.forEach(w => { if (wordsB.has(w)) intersection++ })
    const union = wordsA.size + wordsB.size - intersection
    return union > 0 ? intersection / union : 0
  }

  // --------------------------------------------------------------------------
  // Style/CSS Comparison (Figma design tokens vs website computed styles)
  // --------------------------------------------------------------------------

  private compareStyles(
    figmaData: FigmaNodeData,
    websiteData: WebsiteData
  ): StyleComparisonItem[] {
    const results: StyleComparisonItem[] = []

    for (let fIdx = 0; fIdx < figmaData.textNodes.length; fIdx++) {
      const fNode = figmaData.textNodes[fIdx]
      // Use the same index-prefixed key written by extractWebsiteStyles
      const textKey = `${fIdx}__${fNode.text.substring(0, 55)}`
      const webStyles = websiteData.styles[textKey]
      if (!webStyles) continue

      // Font Size — strict match (±1px tolerance only for sub-pixel rounding)
      if (fNode.fontSize && webStyles['font-size']) {
        const webSize = parseFloat(webStyles['font-size'])
        const match = Math.abs(fNode.fontSize - webSize) <= 1
        results.push({
          figmaText: fNode.text.substring(0, 60),
          property: 'font-size',
          figmaValue: `${fNode.fontSize}px`,
          websiteValue: webStyles['font-size'],
          match
        })
      }

      // Font Weight
      if (fNode.fontWeight && webStyles['font-weight']) {
        const webWeight = parseInt(webStyles['font-weight'], 10)
        const match = fNode.fontWeight === webWeight
        results.push({
          figmaText: fNode.text.substring(0, 60),
          property: 'font-weight',
          figmaValue: String(fNode.fontWeight),
          websiteValue: webStyles['font-weight'],
          match
        })
      }

      // Font Family
      if (fNode.fontFamily && webStyles['font-family']) {
        const webFamily = webStyles['font-family'].toLowerCase()
        const figmaFamily = fNode.fontFamily.toLowerCase()
        const match = webFamily.includes(figmaFamily)
        results.push({
          figmaText: fNode.text.substring(0, 60),
          property: 'font-family',
          figmaValue: fNode.fontFamily,
          websiteValue: webStyles['font-family'],
          match
        })
      }

      // Color
      if (fNode.color && webStyles['color']) {
        const figmaColor = this.normalizeColor(fNode.color)
        const webColor = this.normalizeColor(webStyles['color'])
        const match = figmaColor === webColor || this.colorDistance(figmaColor, webColor) < 30
        results.push({
          figmaText: fNode.text.substring(0, 60),
          property: 'color',
          figmaValue: fNode.color,
          websiteValue: webStyles['color'],
          match
        })
      }

      // Background Color
      if (webStyles['background-color']) {
        results.push({
          figmaText: fNode.text.substring(0, 60),
          property: 'background-color',
          figmaValue: '(from Figma fill)',
          websiteValue: webStyles['background-color'],
          match: true // informational
        })
      }

      // Text Align
      if (fNode.textAlign && webStyles['text-align']) {
        const figmaAlign = fNode.textAlign.toLowerCase()
        const webAlign = webStyles['text-align'].toLowerCase()
        const alignMap: Record<string, string> = { left: 'left', center: 'center', right: 'right', justified: 'justify' }
        const match = (alignMap[figmaAlign] || figmaAlign) === webAlign ||
                      (figmaAlign === 'left' && webAlign === 'start') ||
                      (figmaAlign === 'right' && webAlign === 'end')
        results.push({
          figmaText: fNode.text.substring(0, 60),
          property: 'text-align',
          figmaValue: fNode.textAlign,
          websiteValue: webStyles['text-align'],
          match
        })
      }

      // Line Height
      if (fNode.lineHeight && webStyles['line-height']) {
        const figmaLH = typeof fNode.lineHeight === 'number' ? fNode.lineHeight : 0
        const webLH = parseFloat(webStyles['line-height'])
        const match = figmaLH === 0 || Math.abs(figmaLH - webLH) <= 1.5
        results.push({
          figmaText: fNode.text.substring(0, 60),
          property: 'line-height',
          figmaValue: String(fNode.lineHeight),
          websiteValue: webStyles['line-height'],
          match
        })
      }

      // Letter Spacing
      if (webStyles['letter-spacing']) {
        const figmaLS = fNode.letterSpacing || 0
        const webLS = parseFloat(webStyles['letter-spacing']) || 0
        const match = Math.abs(figmaLS - webLS) <= 1
        results.push({
          figmaText: fNode.text.substring(0, 60),
          property: 'letter-spacing',
          figmaValue: `${figmaLS}px`,
          websiteValue: webStyles['letter-spacing'],
          match
        })
      }

      // Padding, Margin (informational — Figma doesn't have direct equivalents)
      if (webStyles['padding']) {
        results.push({
          figmaText: fNode.text.substring(0, 60),
          property: 'padding',
          figmaValue: '(n/a in Figma)',
          websiteValue: webStyles['padding'],
          match: true
        })
      }
    }

    return results
  }

  private normalizeColor(color: string): string {
    // Extract r,g,b from rgb(r, g, b) or rgba(r, g, b, a)
    const match = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
    if (match) return `${match[1]},${match[2]},${match[3]}`
    return color.toLowerCase()
  }

  private colorDistance(a: string, b: string): number {
    const pa = a.split(',').map(Number)
    const pb = b.split(',').map(Number)
    if (pa.length < 3 || pb.length < 3) return 999
    return Math.sqrt(
      Math.pow(pa[0] - pb[0], 2) +
      Math.pow(pa[1] - pb[1], 2) +
      Math.pow(pa[2] - pb[2], 2)
    )
  }

  // --------------------------------------------------------------------------
  // Summary & Reporting
  // --------------------------------------------------------------------------

  private generateSummary(
    visualDiff: FigmaComparisonReport['visualDiff'],
    textComparison: FigmaComparisonReport['textComparison'],
    styleComparison: StyleComparisonItem[],
    layoutComparison: FigmaComparisonReport['layoutComparison'],
    overallScore: number
  ): string[] {
    const summary: string[] = []
    summary.push(`Overall Figma-vs-Website parity: ${overallScore}%`)

    if (visualDiff) {
      if (visualDiff.diffPercentage < 5) {
        summary.push(`Visual: ${visualDiff.diffPercentage}% pixel diff (excellent match)`)
      } else if (visualDiff.diffPercentage < 20) {
        summary.push(`Visual: ${visualDiff.diffPercentage}% pixel diff (good match, minor differences)`)
      } else {
        summary.push(`Visual: ${visualDiff.diffPercentage}% pixel diff (significant differences)`)
      }
    }

    summary.push(`Text content: ${textComparison.matchPercentage}% of Figma text found on website`)
    summary.push(`  ${textComparison.matched.length} matched, ${textComparison.missingOnWebsite.length} missing, ${textComparison.extraOnWebsite.length} extra`)

    if (textComparison.missingOnWebsite.length > 0) {
      summary.push('Missing on website (from Figma):')
      for (const t of textComparison.missingOnWebsite.slice(0, 10)) {
        summary.push(`  - "${t.substring(0, 80)}${t.length > 80 ? '...' : ''}"`)
      }
    }

    // Style comparison summary
    const mismatches = styleComparison.filter(s => !s.match)
    const totalStyleChecks = styleComparison.length
    summary.push(`CSS/Style checks: ${totalStyleChecks - mismatches.length}/${totalStyleChecks} match`)

    if (mismatches.length > 0) {
      summary.push('CSS mismatches:')
      for (const m of mismatches.slice(0, 15)) {
        summary.push(`  - "${m.figmaText.substring(0, 30)}" ${m.property}: Figma=${m.figmaValue} → Web=${m.websiteValue}`)
      }
    }

    summary.push(`Figma components: ${layoutComparison.figmaComponents}, Website elements: ${layoutComparison.websiteElements}`)

    return summary
  }

  private writeSummaryReport(reports: FigmaComparisonReport[], figmaData: FigmaNodeData): void {
    const lines: string[] = [
      '═══════════════════════════════════════════════════════════════',
      '  FIGMA vs WEBSITE COMPARISON REPORT',
      '═══════════════════════════════════════════════════════════════',
      '',
      `Figma:     ${this.config.figmaUrl}`,
      `Website:   ${this.config.websiteUrl}`,
      `Figma Node: "${figmaData.nodeName}" (${figmaData.width}x${figmaData.height})`,
      `Timestamp: ${new Date().toISOString()}`,
      `Text nodes in Figma: ${figmaData.textNodes.length}`,
      `Components in Figma: ${figmaData.children.length}`,
      ''
    ]

    for (const report of reports) {
      lines.push(`── Viewport: ${report.viewport} ──────────────────────────────`)
      lines.push(`  Overall Score: ${report.overallScore}%`)
      lines.push('')
      for (const s of report.summary) {
        lines.push(`  ${s}`)
      }
      lines.push('')

      // Figma text nodes detail
      if (figmaData.textNodes.length > 0) {
        lines.push('  Figma Design Text Nodes:')
        for (const t of figmaData.textNodes.slice(0, 30)) {
          lines.push(`    [${t.fontFamily} ${t.fontSize}px ${t.fontWeight}] "${t.text.substring(0, 60)}"`)
        }
        lines.push('')
      }
    }

    lines.push('═══════════════════════════════════════════════════════════════')

    const summaryPath = path.join(this.outputDir, 'figma-comparison-summary.txt')
    fs.writeFileSync(summaryPath, lines.join('\n'))
    console.log(`[Figma Comparator] Summary saved to ${summaryPath}`)
    console.log('\n' + lines.join('\n'))
  }

  // --------------------------------------------------------------------------
  // agent-browser CLI Wrapper
  // --------------------------------------------------------------------------

  private exec(command: string): string {
    const fullCmd = `npx agent-browser ${command}`
    try {
      return execSync(fullCmd, {
        encoding: 'utf-8',
        timeout: this.config.timeout! + 10000,
        cwd: process.cwd(),
        stdio: ['pipe', 'pipe', 'pipe']
      })
    } catch (err: any) {
      if (err.stdout) return err.stdout
      throw err
    }
  }

  async cleanup(): Promise<void> {
    if (this.sessionActive) {
      try { this.exec('close') } catch { /* best effort */ }
      this.sessionActive = false
    }
  }
}
