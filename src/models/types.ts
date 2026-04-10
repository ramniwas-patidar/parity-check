/**
 * Type definitions for Website Parity Checker
 * 
 * This module contains all TypeScript interfaces and types used throughout the
 * Website Parity Checker application. The types are organized into logical groups:
 * configuration, data models, comparison, AI analysis, crawling, authentication, and reporting.
 */

// ============================================================================
// Page Type
// ============================================================================

/** Supported page types for parity checking */
export type PageType = 'home' | 'pdp' | 'plp'

// ============================================================================
// Configuration Types
// ============================================================================

/**
 * Main configuration interface for the Website Parity Checker.
 * 
 * This interface defines all settings required to run a parity check between two domains.
 * It includes configuration for URL collection, crawling behavior, comparison logic,
 * AI analysis, reporting, alerts, and optional scheduling.
 * 
 * @example
 * ```typescript
 * const config: ParityCheckerConfig = {
 *   domains: { primary: 'domain.com', secondary: 'store.domain.com' },
 *   urlSource: { type: 'sitemap', sitemapUrl: 'https://domain.com/sitemap.xml' },
 *   crawlOptions: { timeout: 30000 },
 *   comparisonOptions: { enableVisualComparison: true, parityThreshold: 80 },
 *   aiOptions: { apiKey: 'sk-...', model: 'claude-sonnet-4-20250514', ... },
 *   reportOptions: { format: 'csv', outputPath: './report.csv', includeScreenshots: false },
 *   alertOptions: { enabled: true, threshold: 70 }
 * }
 * ```
 */
export interface ParityCheckerConfig {
  /** Configuration for the two domains to compare */
  domains: DomainPair
  /** Configuration for URL collection (sitemap or manual list) */
  urlSource: URLSource
  /** Options for page crawling behavior */
  crawlOptions: CrawlOptions
  /** Options for data comparison logic */
  comparisonOptions: ComparisonOptions
  /** Options for AI-powered analysis */
  aiOptions: AIOptions
  /** Options for report generation */
  reportOptions: ReportOptions
  /** Options for alert notifications */
  alertOptions: AlertConfig
  /** Optional scheduling configuration for automated runs */
  scheduleOptions?: ScheduleOptions
  /** Whether to enable verbose logging (default: false) */
  verbose?: boolean
  /** Whether to perform deep section-by-section analysis (best for dashboards) */
  deepDashboard?: boolean
  /** Page types to check (default: all) */
  pageTypes?: PageType[]
}

/**
 * Configuration for the two domains to compare.
 * 
 * Defines the primary and secondary domains that will be compared for content parity.
 * The same page path will be crawled on both domains and their content compared.
 * 
 * @example
 * ```typescript
 * const domains: DomainPair = {
 *   primary: 'domain.com',
 *   secondary: 'store.domain.com'
 * }
 * ```
 */
export interface DomainPair {
  /** Primary domain name (e.g., 'domain.com') */
  primary: string
  /** Secondary domain name to compare against (e.g., 'store.domain.com') */
  secondary: string
}

/**
 * Configuration for URL collection source.
 * 
 * Specifies how to collect URLs for parity checking. Supports two modes:
 * - 'sitemap': Fetch URLs from an XML sitemap
 * - 'list': Use a manually provided list of URLs
 * 
 * Optionally supports exclusion patterns to filter out unwanted URLs.
 * 
 * @example
 * ```typescript
 * // Sitemap mode
 * const urlSource: URLSource = {
 *   type: 'sitemap',
 *   sitemapUrl: 'https://domain.com/sitemap.xml',
 *   excludePatterns: ['/admin/*', '/api/*']
 * }
 * 
 * // List mode
 * const urlSource: URLSource = {
 *   type: 'list',
 *   urlList: [
 *     'https://domain.com/products/item-1',
 *     'https://domain.com/about'
 *   ]
 * }
 * ```
 */
export interface URLSource {
  /** Type of URL source: 'sitemap' or 'list' */
  type: 'sitemap' | 'list'
  /** URL of the sitemap.xml file (required if type is 'sitemap') */
  sitemapUrl?: string
  /** Array of URLs to check (required if type is 'list') */
  urlList?: string[]
  /** Array of glob patterns to exclude from URL collection */
  excludePatterns?: string[]
}

/**
 * Options for configuring page crawling behavior.
 * 
 * Controls how pages are crawled using the headless browser, including timeouts,
 * selectors to wait for, user agent, authentication, and concurrency limits.
 * 
 * @example
 * ```typescript
 * const crawlOptions: CrawlOptions = {
 *   timeout: 30000,
 *   waitForSelector: 'body',
 *   userAgent: 'ParityChecker/1.0',
 *   concurrency: 5,
 *   authCookies: { session_id: 'abc123' }
 * }
 * ```
 */
export interface CrawlOptions {
  /** Maximum time to wait for page load in milliseconds (default: 30000) */
  timeout?: number
  /** CSS selector to wait for before considering page loaded */
  waitForSelector?: string
  /** Custom User-Agent header to use for requests */
  userAgent?: string
  /** Authentication cookies to set on browser context */
  authCookies?: Record<string, string>
  /** Authentication headers to set on all requests */
  authHeaders?: Record<string, string>
  /** Maximum number of concurrent page pairs to crawl (default: 5) */
  concurrency?: number
  /** Whether to scroll to the bottom of the page to trigger lazy loading (default: false) */
  fullPageScroll?: boolean
  /** Wait condition for page navigation (default: 'domcontentloaded') */
  waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' | 'commit'
}

/**
 * Options for configuring data comparison behavior.
 * 
 * Controls how extracted data is compared between domains, including whether to
 * perform visual comparison, the parity threshold for determining match status,
 * and custom field weights for score calculation.
 * 
 * @example
 * ```typescript
 * const comparisonOptions: ComparisonOptions = {
 *   enableVisualComparison: true,
 *   parityThreshold: 80,
 *   fieldWeights: {
 *     title: 15,
 *     h1: 15,
 *     price: 20,
 *     description: 15,
 *     images: 10,
 *     metaTitle: 12.5,
 *     metaDescription: 12.5
 *   }
 * }
 * ```
 */
export interface ComparisonOptions {
  /** Whether to perform visual comparison of screenshots */
  enableVisualComparison: boolean
  /** Parity score threshold (0-100) for determining overall match status */
  parityThreshold: number
  /** Custom weights for each field in parity score calculation */
  fieldWeights?: Record<string, number>
}

/**
 * Options for configuring AI-powered analysis.
 * 
 * Controls how the Claude API is used to analyze differences, including API credentials,
 * model selection, batching for efficiency, and thresholds for when to perform analysis.
 * 
 * @example
 * ```typescript
 * const aiOptions: AIOptions = {
 *   apiKey: process.env.CLAUDE_API_KEY!,
 *   model: 'claude-sonnet-4-20250514',
 *   maxTokens: 1024,
 *   temperature: 0.3,
 *   batchSize: 10,
 *   analysisThreshold: 80
 * }
 * ```
 */
export interface AIOptions {
  /** Whether to use Claude CLI instead of direct API (default: false) */
  useCLI?: boolean
  /** CLI command to use for prompts (e.g., 'claude -p' or 'anthropic -p') */
  cliCommand?: string
  /** Claude API key for authentication (optional if useCLI is true) */
  apiKey?: string
  /** Claude model to use (e.g., 'claude-sonnet-4-20250514') */
  model: string
  /** Maximum tokens to generate in API response */
  maxTokens: number
  /** Temperature for response generation (0-1, lower is more deterministic) */
  temperature: number
  /** Number of comparisons to batch into single API call (default: 10) */
  batchSize: number
  /** Parity score threshold (0-100) below which to perform AI analysis (default: 80) */
  analysisThreshold: number
  /** Skip AI analysis entirely (useful when no API key or CLI is available) */
  skipAI?: boolean
}

/**
 * Options for configuring report generation.
 * 
 * Controls the format and destination of generated reports, supporting CSV files,
 * Google Sheets, or both. Optionally includes screenshots in the report.
 * 
 * @example
 * ```typescript
 * // CSV report
 * const reportOptions: ReportOptions = {
 *   format: 'csv',
 *   outputPath: './reports/parity-report.csv',
 *   includeScreenshots: false
 * }
 * 
 * // Google Sheets report
 * const reportOptions: ReportOptions = {
 *   format: 'google-sheets',
 *   googleSheetId: '1abc123def456',
 *   includeScreenshots: false
 * }
 * ```
 */
export interface ReportOptions {
  /** Report format: 'csv', 'google-sheets', 'excel', or 'both' */
  format: 'csv' | 'google-sheets' | 'excel' | 'both'
  /** File path for CSV/Excel output (required if format includes 'csv' or 'excel') */
  outputPath?: string
  /** Google Sheets spreadsheet ID (required if format includes 'google-sheets') */
  googleSheetId?: string
  /** Whether to include screenshots in the report */
  includeScreenshots: boolean
  /** Domain pair for display in reports */
  domains?: DomainPair
}

/**
 * Configuration for alert notifications.
 * 
 * Controls when and how to send alerts when mismatches are detected, supporting
 * Slack webhooks and email notifications.
 * 
 * @example
 * ```typescript
 * const alertOptions: AlertConfig = {
 *   enabled: true,
 *   threshold: 70,
 *   slackWebhook: 'https://hooks.slack.com/services/...',
 *   emailRecipients: ['team@example.com'],
 *   emailFrom: 'alerts@example.com'
 * }
 * ```
 */
export interface AlertConfig {
  /** Whether alerts are enabled */
  enabled: boolean
  /** Parity score threshold (0-100) below which to send alerts */
  threshold: number
  /** Slack webhook URL for sending notifications */
  slackWebhook?: string
  /** Array of email addresses to receive alert notifications */
  emailRecipients?: string[]
  /** Email address to use as sender for alert emails */
  emailFrom?: string
}

/**
 * Configuration for scheduled execution.
 * 
 * Enables automatic execution of parity checks on a schedule using cron expressions.
 * 
 * @example
 * ```typescript
 * const scheduleOptions: ScheduleOptions = {
 *   enabled: true,
 *   cronExpression: '0 2 * * *', // Daily at 2 AM
 *   timezone: 'America/New_York'
 * }
 * ```
 */
export interface ScheduleOptions {
  /** Whether scheduled execution is enabled */
  enabled: boolean
  /** Cron expression defining the schedule (e.g., '0 2 * * *' for daily at 2 AM) */
  cronExpression: string
  /** Timezone for schedule execution (e.g., 'America/New_York') */
  timezone?: string
}

// ============================================================================
// Data Models
// ============================================================================

/**
 * Structured data extracted from a web page.
 * 
 * Contains all the key content fields that are compared between domains,
 * including title, headings, price, description, images, and meta tags.
 * All array fields are guaranteed to be initialized (never null/undefined).
 * 
 * @example
 * ```typescript
 * const pageData: PageData = {
 *   url: 'https://domain.com/products/item-1',
 *   title: 'Product Name - Domain',
 *   h1: ['Product Name', 'Key Features'],
 *   price: { value: 29.99, currency: 'USD', rawText: '$29.99' },
 *   description: 'Product description text...',
 *   images: ['https://domain.com/images/product-1.jpg'],
 *   metaTitle: 'Product Name | Domain',
 *   metaDescription: 'Buy Product Name at great prices...',
 *   extractedAt: new Date()
 * }
 * ```
 */
export interface PageData {
  /** Full URL of the page */
  url: string
  /** Detected page type */
  pageType?: PageType
  /** Page title from <title> tag */
  title: string
  /** Array of all H1 heading texts (empty array if none found) */
  h1: string[]
  /** Parsed price information, or null if no price found */
  price: Price | null
  /** Page description from meta tag or content */
  description: string
  /** Array of all image URLs (converted to absolute URLs) */
  images: string[]
  /** Meta title from og:title, twitter:title, or page title */
  metaTitle: string
  /** Meta description from og:description, twitter:description, or description meta tag */
  metaDescription: string
  /** Timestamp when data was extracted */
  extractedAt: Date
  /** Optional structured dashboard sections (for deep analysis) */
  sections?: DashboardSection[]
  /** PDP-specific extracted data */
  pdpData?: PDPData
  /** PLP-specific extracted data */
  plpData?: PLPData
}

/**
 * Represents a logical section of a dashboard/homepage.
 */
export interface DashboardSection {
  /** Name of the section (e.g., 'Hero Banner', 'Footer') */
  name: string
  /** Visual order of the section on the page (1-indexed) */
  order: number
  /** List of extracted UI elements within this section */
  elements: DashboardElement[]
  /** Combined text content of the section */
  rawText: string
  /** Key CSS classes used by the section container */
  cssClasses: string[]
  /** Selector used to identify this section */
  selector: string
}

/**
 * Represents a specific UI element within a dashboard section.
 */
export interface DashboardElement {
  /** Type of the element (e.g., 'heading', 'image', 'button') */
  type: 'heading' | 'text' | 'image' | 'button' | 'link' | 'icon' | 'form' | 'carousel' | 'product-card'
  /** Primary text or value of the element */
  value: string
  /** Secondary value (e.g., URL for links, src/alt for images, price for products) */
  subValue?: string
  /** Key HTML attributes (id, class, etc.) */
  attributes: Record<string, string>
  /** Technical status (Working/Broken) - populated during functional validation */
  technicalStatus?: 'Working' | 'Broken'
  /** Human-readable label or description (e.g., 'H1', 'Home Link') */
  label: string
  /** Computed CSS styles for this element (populated by CSSExtractor) */
  cssStyles?: CSSStyleData
  /** Page region where this element was found (header, main, footer) */
  pageRegion?: 'header' | 'main' | 'footer'
}

/**
 * Captured computed CSS styles for a UI element.
 */
export interface CSSStyleData {
  /** Layout properties */
  display: string
  position: string
  width: string
  height: string
  margin: string
  padding: string
  /** Typography properties */
  fontFamily: string
  fontSize: string
  fontWeight: string
  color: string
  lineHeight: string
  textAlign: string
  textDecoration: string
  textTransform: string
  letterSpacing: string
  /** Visual properties */
  backgroundColor: string
  backgroundImage: string
  border: string
  borderRadius: string
  boxShadow: string
  opacity: string
  /** Flex/Grid properties */
  flexDirection?: string
  justifyContent?: string
  alignItems?: string
  gap?: string
  /** Raw selector used to find this element */
  selector?: string
}

/**
 * Parsed price information from a web page.
 * 
 * Contains the numeric value, currency code, and original raw text
 * to support various price formats and comparison logic.
 * 
 * @example
 * ```typescript
 * const price: Price = {
 *   value: 29.99,
 *   currency: 'USD',
 *   rawText: '$29.99'
 * }
 * ```
 */
export interface Price {
  /** Numeric price value */
  value: number
  /** Currency code (e.g., 'USD', 'EUR', 'GBP') */
  currency: string
  /** Original raw text from which price was parsed */
  rawText: string
}

/**
 * Meta tag information extracted from a web page.
 * 
 * Includes standard meta tags and Open Graph tags for social media.
 * Used internally during extraction; final values are stored in PageData.
 * 
 * @example
 * ```typescript
 * const metaTags: MetaTags = {
 *   title: 'Product Name | Domain',
 *   description: 'Buy Product Name...',
 *   ogTitle: 'Product Name',
 *   ogDescription: 'Product description for social media',
 *   ogImage: 'https://domain.com/images/og-image.jpg'
 * }
 * ```
 */
export interface MetaTags {
  /** Meta title tag content */
  title: string
  /** Meta description tag content */
  description: string
  /** Open Graph title (og:title) */
  ogTitle?: string
  /** Open Graph description (og:description) */
  ogDescription?: string
  /** Open Graph image URL (og:image) */
  ogImage?: string
}

// ============================================================================
// Comparison Types
// ============================================================================

/**
 * Result of comparing PageData between two domains.
 * 
 * Contains the original data from both domains, field-by-field comparison results,
 * an overall parity score (0-100), status classification, and optional visual diff.
 * 
 * The parity score is calculated as a weighted average of field similarities:
 * - Score >= 95: 'match' status
 * - Score 50-94: 'partial' status
 * - Score < 50: 'mismatch' status
 * 
 * @example
 * ```typescript
 * const result: ComparisonResult = {
 *   url: '/products/item-1',
 *   domain1: pageData1,
 *   domain2: pageData2,
 *   fieldComparisons: [
 *     { fieldName: 'title', match: true, value1: 'Title', value2: 'Title', similarity: 1.0 },
 *     { fieldName: 'price', match: false, value1: 29.99, value2: 24.99, difference: 'Price differs by $5.00' }
 *   ],
 *   parityScore: 87.5,
 *   overallStatus: 'partial',
 *   comparedAt: new Date()
 * }
 * ```
 */
export interface ComparisonResult {
  /** Relative URL path being compared */
  url: string
  /** Page type */
  pageType?: PageType
  /** Extracted data from primary domain */
  domain1: PageData
  /** Extracted data from secondary domain */
  domain2: PageData
  /** Array of field-by-field comparison results */
  fieldComparisons: FieldComparison[]
  /** Overall parity score (0-100) calculated from field comparisons */
  parityScore: number
  /** Overall status: 'match' (>=95), 'partial' (50-94), or 'mismatch' (<50) */
  overallStatus: 'match' | 'partial' | 'mismatch'
  /** Optional visual comparison result if screenshots were captured */
  visualDiff?: VisualDiff
  /** Timestamp when comparison was performed */
  comparedAt: Date
  /** Optional detailed section comparisons (for deep dashboard analysis) */
  sectionComparisons?: SectionComparison[]
}

/**
 * Detailed comparison result for a dashboard section.
 */
export interface SectionComparison {
  /** Name of the section */
  name: string
  /** Comparison status for this specific section */
  status: 'Matched' | 'Partial Match' | 'Mismatched' | 'Missing' | 'Extra'
  /** Original section data from primary domain */
  sourceSection?: DashboardSection
  /** Original section data from secondary domain */
  targetSection?: DashboardSection
  /** Comparison results for individual elements within the section */
  elementComparisons: ElementComparison[]
  /** AI-generated or system notes about this section's parity */
  notes?: string
}

/**
 * Detailed comparison result for a specific UI element.
 */
export interface ElementComparison {
  /** Type of the element (button, link, etc.) */
  type: string
  /** Label or identification for the element */
  label: string
  /** Value from primary domain */
  sourceValue?: string
  /** Value from secondary domain */
  targetValue?: string
  /** Comparison status for this specific element */
  status: 'Matched' | 'Partial Match' | 'Mismatched' | 'Missing' | 'Extra'
  /** Technical validation status */
  technicalStatus?: 'Working' | 'Broken'
  /** CSS comparison results for this element */
  cssDiffs?: CSSPropertyDiff[]
  /** Overall CSS match percentage (0-100) */
  cssMatchPercentage?: number
  /** CSS selector used for primary element */
  primarySelector?: string
  /** CSS selector used for secondary element */
  secondarySelector?: string
  /** Element index within the section (1-based, helps distinguish multiple same-type elements) */
  elementIndex?: number
  /** Page region where the primary element was found */
  primaryRegion?: 'header' | 'main' | 'footer'
  /** Page region where the secondary element was found */
  secondaryRegion?: 'header' | 'main' | 'footer'
  /** Whether elements were matched across different page regions */
  crossRegionMatch?: boolean
}

/**
 * A single CSS property difference between primary and secondary.
 */
export interface CSSPropertyDiff {
  /** CSS property name (e.g., 'fontSize', 'backgroundColor') */
  property: string
  /** CSS category: layout, typography, visual, flexbox */
  category: 'layout' | 'typography' | 'visual' | 'flexbox'
  /** Value from primary domain */
  primaryValue: string
  /** Value from secondary domain */
  secondaryValue: string
  /** Whether values match */
  match: boolean
}

/**
 * Comparison result for a single field between two PageData objects.
 * 
 * Contains the field name, whether it's an exact match, the values from both domains,
 * an optional similarity score (0-1), and an optional human-readable difference description.
 * 
 * @example
 * ```typescript
 * // Exact match
 * const fieldComparison: FieldComparison = {
 *   fieldName: 'title',
 *   match: true,
 *   value1: 'Product Name',
 *   value2: 'Product Name',
 *   similarity: 1.0
 * }
 * 
 * // Partial match
 * const fieldComparison: FieldComparison = {
 *   fieldName: 'description',
 *   match: false,
 *   value1: 'Original description',
 *   value2: 'Modified description',
 *   similarity: 0.75
 * }
 * 
 * // Price mismatch
 * const fieldComparison: FieldComparison = {
 *   fieldName: 'price',
 *   match: false,
 *   value1: { value: 29.99, currency: 'USD', rawText: '$29.99' },
 *   value2: { value: 24.99, currency: 'USD', rawText: '$24.99' },
 *   difference: 'Price differs by $5.00'
 * }
 * ```
 */
export interface FieldComparison {
  /** Name of the field being compared (e.g., 'title', 'price', 'h1') */
  fieldName: string
  /** Whether the field values match exactly */
  match: boolean
  /** Value from primary domain */
  value1: unknown
  /** Value from secondary domain */
  value2: unknown
  /** Similarity score between 0 and 1 (1 = identical, 0 = completely different) */
  similarity?: number
  /** Human-readable description of the difference */
  difference?: string
}

/**
 * Result of visual comparison between two screenshots.
 * 
 * Contains pixel-level similarity metrics and optionally a diff image
 * highlighting the visual differences between the two screenshots.
 * 
 * @example
 * ```typescript
 * const visualDiff: VisualDiff = {
 *   similarity: 0.923,
 *   diffPixels: 1542,
 *   diffPercentage: 7.7,
 *   hasSignificantDiff: true,
 *   diffImage: Buffer.from(...)
 * }
 * ```
 */
export interface VisualDiff {
  /** Similarity score between 0 and 1 (1 = identical) */
  similarity: number
  /** Number of pixels that differ between the two screenshots */
  diffPixels: number
  /** Percentage of pixels that differ (0-100) */
  diffPercentage: number
  /** Optional diff image buffer highlighting differences */
  diffImage?: Buffer
  /** Whether the difference is considered significant (based on threshold) */
  hasSignificantDiff: boolean
}

// ============================================================================
// AI Analysis Types
// ============================================================================

/**
 * AI-powered analysis of comparison differences.
 * 
 * Contains a human-readable summary, critical issues requiring attention,
 * actionable suggestions for fixing mismatches, an impact level assessment,
 * and additional notes from the AI analysis.
 * 
 * Generated by the Claude API for comparisons with parity scores below the
 * analysis threshold. High-scoring comparisons receive placeholder analyses.
 * 
 * @example
 * ```typescript
 * const analysis: AIAnalysis = {
 *   summary: 'Price and description differ significantly between domains',
 *   criticalIssues: [
 *     'Price mismatch: $29.99 vs $24.99 (17% difference)',
 *     'H1 heading missing on secondary domain'
 *   ],
 *   suggestions: [
 *     'Update price on secondary domain to match primary',
 *     'Add H1 heading to secondary domain page'
 *   ],
 *   impactLevel: 'high',
 *   notes: 'Price discrepancy may confuse customers and affect conversion rates'
 * }
 * ```
 */
export interface AIAnalysis {
  /** Brief summary of the key differences (1-2 sentences) */
  summary: string
  /** Array of critical issues that need immediate attention */
  criticalIssues: string[]
  /** Array of specific suggestions to fix the mismatches */
  suggestions: string[]
  /** Impact level: 'low', 'medium', 'high', or 'critical' */
  impactLevel: 'low' | 'medium' | 'high' | 'critical'
  /** Additional notes or context from the AI analysis */
  notes: string
}

// ============================================================================
// Crawling Types
// ============================================================================

/**
 * Result of crawling a single page.
 * 
 * Contains the page URL, HTML content, optional screenshot buffer,
 * HTTP status code, and load time metrics.
 * 
 * @example
 * ```typescript
 * const crawlResult: CrawlResult = {
 *   url: 'https://domain.com/products/item-1',
 *   html: '<!DOCTYPE html><html>...',
 *   screenshot: Buffer.from(...),
 *   statusCode: 200,
 *   loadTime: 1234
 * }
 * ```
 */
export interface CrawlResult {
  /** Full URL of the crawled page */
  url: string
  /** HTML content of the page */
  html: string
  /** Optional screenshot buffer (if screenshot capture is enabled) */
  screenshot?: Buffer
  /** HTTP status code (e.g., 200, 404, 500) */
  statusCode: number
  /** Page load time in milliseconds */
  loadTime: number
}

/**
 * Result of crawling a page pair (same path on both domains).
 * 
 * Contains the crawl results for both the primary and secondary domains,
 * enabling parallel comparison of the same page across domains.
 * 
 * @example
 * ```typescript
 * const pairResult: PairCrawlResult = {
 *   primary: {
 *     url: 'https://domain.com/products/item-1',
 *     html: '<!DOCTYPE html>...',
 *     statusCode: 200,
 *     loadTime: 1234
 *   },
 *   secondary: {
 *     url: 'https://store.domain.com/products/item-1',
 *     html: '<!DOCTYPE html>...',
 *     statusCode: 200,
 *     loadTime: 1456
 *   }
 * }
 * ```
 */
export interface PairCrawlResult {
  /** Crawl result from primary domain */
  primary: CrawlResult
  /** Crawl result from secondary domain */
  secondary: CrawlResult
}

// ============================================================================
// Authentication Types
// ============================================================================

/**
 * Configuration for page authentication.
 * 
 * Supports three authentication methods:
 * 1. Cookies: Set authentication cookies on browser context
 * 2. Headers: Set custom authentication headers (e.g., Bearer tokens)
 * 3. Login flow: Automated form submission with credentials
 * 
 * @example
 * ```typescript
 * // Cookie-based authentication
 * const authConfig: AuthConfig = {
 *   cookies: {
 *     session_id: 'abc123def456',
 *     auth_token: 'xyz789'
 *   }
 * }
 * 
 * // Header-based authentication
 * const authConfig: AuthConfig = {
 *   headers: {
 *     'Authorization': 'Bearer sk-...',
 *     'X-API-Key': 'api-key-123'
 *   }
 * }
 * 
 * // Login flow authentication
 * const authConfig: AuthConfig = {
 *   loginUrl: 'https://domain.com/login',
 *   credentials: {
 *     username: 'user@example.com',
 *     password: 'password123',
 *     usernameSelector: '#username',
 *     passwordSelector: '#password',
 *     submitSelector: 'button[type="submit"]'
 *   }
 * }
 * ```
 */
export interface AuthConfig {
  /** Authentication cookies to set on browser context */
  cookies?: Record<string, string>
  /** Authentication headers to set on all requests */
  headers?: Record<string, string>
  /** URL of the login page (for login flow authentication) */
  loginUrl?: string
  /** Login credentials and selectors (for login flow authentication) */
  credentials?: LoginCredentials
}

/**
 * Login credentials and form selectors for automated login.
 * 
 * Defines the username, password, and CSS selectors for the login form fields
 * to enable automated form submission for authentication.
 * 
 * @example
 * ```typescript
 * const credentials: LoginCredentials = {
 *   username: 'user@example.com',
 *   password: 'password123',
 *   usernameSelector: '#username',
 *   passwordSelector: '#password',
 *   submitSelector: 'button[type="submit"]'
 * }
 * ```
 */
export interface LoginCredentials {
  /** Username or email for login */
  username: string
  /** Password for login */
  password: string
  /** CSS selector for username input field */
  usernameSelector: string
  /** CSS selector for password input field */
  passwordSelector: string
  /** CSS selector for submit button */
  submitSelector: string
}

// ============================================================================
// Report Types
// ============================================================================

/**
 * Single row in a parity check report.
 * 
 * Contains the page URL, match status for each field, overall parity score,
 * AI analysis notes, and status classification. Used for both CSV and
 * Google Sheets report generation.
 * 
 * @example
 * ```typescript
 * const reportRow: ReportRow = {
 *   pageUrl: '/products/item-1',
 *   titleMatch: true,
 *   h1Match: true,
 *   priceMatch: false,
 *   descriptionMatch: true,
 *   imageMatch: true,
 *   metaTitleMatch: true,
 *   metaDescriptionMatch: true,
 *   parityScore: 87.5,
 *   aiNotes: 'Price mismatch detected',
 *   status: 'partial',
 *   criticalIssues: 'Price differs by $5.00',
 *   suggestions: 'Update price on secondary domain'
 * }
 * ```
 */
export interface ReportRow {
  /** Relative URL path of the page */
  pageUrl: string
  /** Full primary website URL */
  primaryWebsite: string
  /** Full secondary website URL */
  secondaryWebsite: string
  /** Whether title field matches exactly */
  titleMatch: boolean
  /** Value from primary domain */
  title1: string
  /** Value from secondary domain */
  title2: string
  /** Whether H1 field matches exactly */
  h1Match: boolean
  /** Value from primary domain */
  h1_1: string
  /** Value from secondary domain */
  h1_2: string
  /** Whether price field matches exactly */
  priceMatch: boolean
  /** Value from primary domain */
  price1: string
  /** Value from secondary domain */
  price2: string
  /** Whether description field matches exactly */
  descriptionMatch: boolean
  /** Value from primary domain */
  description1: string
  /** Value from secondary domain */
  description2: string
  /** Whether images field matches exactly */
  imageMatch: boolean
  /** Value from primary domain */
  images1: string
  /** Value from secondary domain */
  images2: string
  /** Whether meta title field matches exactly */
  metaTitleMatch: boolean
  /** Value from primary domain */
  metaTitle1: string
  /** Value from secondary domain */
  metaTitle2: string
  /** Whether meta description field matches exactly */
  metaDescriptionMatch: boolean
  /** Value from primary domain */
  metaDescription1: string
  /** Value from secondary domain */
  metaDescription2: string
  /** Comma-separated list of matched field names */
  matchedFields: string
  /** Comma-separated list of unmatched/mismatched field names */
  unmatchedFields: string
  /** Comma-separated list of missing field names (empty on one side) */
  missingFields: string
  /** Overall parity score (0-100) */
  parityScore: number
  /** AI analysis notes */
  aiNotes: string
  /** Overall status: 'match', 'partial', or 'mismatch' */
  status: string
  /** Comma-separated critical issues from AI analysis */
  criticalIssues: string
  /** Comma-separated suggestions from AI analysis */
  suggestions: string
}

/**
 * Output information for a generated report.
 * 
 * Contains the report format and either a file path (for CSV) or
 * a URL (for Google Sheets).
 * 
 * @example
 * ```typescript
 * // CSV report output
 * const output: ReportOutput = {
 *   format: 'csv',
 *   path: './reports/parity-report.csv'
 * }
 * 
 * // Google Sheets report output
 * const output: ReportOutput = {
 *   format: 'google-sheets',
 *   url: 'https://docs.google.com/spreadsheets/d/1abc123def456'
 * }
 * ```
 */
export interface ReportOutput {
  /** Report format: 'csv', 'google-sheets', or 'excel' */
  format: 'csv' | 'google-sheets' | 'excel'
  /** File path for CSV/Excel reports */
  path?: string
  /** URL for Google Sheets reports */
  url?: string
}

/**
 * Configuration for Google Sheets report generation.
 * 
 * Controls the spreadsheet structure, tab names, append behavior,
 * row limits, and formatting options for Google Sheets reports.
 * 
 * @example
 * ```typescript
 * const config: GoogleSheetsReportConfig = {
 *   spreadsheetId: '1abc123def456',
 *   resultsTabName: 'Parity Results',
 *   summaryTabName: 'Summary',
 *   appendMode: true,
 *   maxRows: 10000,
 *   applyFormatting: true
 * }
 * ```
 */
export interface GoogleSheetsReportConfig {
  /** Google Sheets spreadsheet ID */
  spreadsheetId: string
  /** Name of the tab for detailed results (default: 'Parity Results') */
  resultsTabName: string
  /** Name of the tab for summary statistics (default: 'Summary') */
  summaryTabName: string
  /** Whether to append new rows or overwrite (default: true) */
  appendMode: boolean
  /** Maximum number of rows to retain (oldest deleted when exceeded, default: 10000) */
  maxRows: number
  /** Whether to apply conditional formatting (default: true) */
  applyFormatting: boolean
}

// ============================================================================
// API Interception Types
// ============================================================================

/** A captured API call during page load */
export interface APICall {
  /** Full URL */
  url: string
  /** URL pathname (domain-agnostic) */
  pathname: string
  /** HTTP method */
  method: string
  /** Response status code */
  statusCode: number
  /** Parsed response body (JSON if applicable) */
  responseBody: any
  /** Response time in milliseconds */
  responseTimeMs: number
  /** Content-Type header */
  contentType: string
}

/** Comparison result for a matched API endpoint */
export interface APIComparison {
  /** API endpoint path */
  endpoint: string
  /** HTTP method */
  method: string
  /** Status from primary */
  primaryStatus: number
  /** Status from secondary */
  secondaryStatus: number
  /** Whether JSON structure matches */
  structureMatch: boolean
  /** Keys present in primary but missing in secondary */
  missingKeys: string[]
  /** Keys present in secondary but missing in primary */
  extraKeys: string[]
  /** Response time difference in ms (secondary - primary) */
  responseTimeDelta: number
  /** Page type where this API was captured */
  pageType?: PageType
}

// ============================================================================
// Interaction Testing Types
// ============================================================================

/** Result of an interaction test */
export interface InteractionResult {
  /** Action identifier (e.g., 'click_add_to_cart') */
  action: string
  /** CSS selector used */
  selector: string
  /** Page type */
  pageType: PageType
  /** Whether the interaction succeeded */
  success: boolean
  /** Expected outcome description */
  expectedOutcome: string
  /** Actual outcome description */
  actualOutcome: string
  /** Post-interaction screenshot */
  screenshot?: Buffer
  /** Error message if failed */
  error?: string
}

// ============================================================================
// Viewport Types
// ============================================================================

/** Viewport configuration for responsive testing */
export interface ViewportConfig {
  name: string
  width: number
  height: number
}

/** Visual diff result for a specific viewport */
export interface ViewportVisualDiff {
  viewport: ViewportConfig
  diff: VisualDiff
}

// ============================================================================
// Visual Regression Analysis Types
// ============================================================================

/** Bounding box for a UI component on the page */
export interface ComponentBoundingBox {
  /** Component name (e.g., 'Header', 'Hero Section', 'Footer') */
  name: string
  /** CSS selector used to identify this component */
  selector: string
  /** X coordinate (left edge) */
  x: number
  /** Y coordinate (top edge) */
  y: number
  /** Width in pixels */
  width: number
  /** Height in pixels */
  height: number
}

/** A rectangular region of mismatched pixels */
export interface MismatchRegion {
  /** X coordinate of the region's top-left corner */
  x: number
  /** Y coordinate of the region's top-left corner */
  y: number
  /** Width of the region */
  width: number
  /** Height of the region */
  height: number
  /** Number of mismatched pixels in this region */
  mismatchedPixels: number
}

/** Type of visual difference detected */
export type VisualDifferenceType =
  | 'layout_shift'
  | 'spacing_change'
  | 'color_change'
  | 'font_change'
  | 'missing_element'
  | 'extra_element'
  | 'size_change'
  | 'unknown'

/** Pixel analysis for a single UI component */
export interface ComponentPixelAnalysis {
  /** Component name */
  componentName: string
  /** CSS selector */
  selector: string
  /** Bounding box of the component */
  boundingBox: ComponentBoundingBox
  /** Total pixels in this component's area */
  totalPixels: number
  /** Number of mismatched pixels within this component */
  mismatchedPixels: number
  /** Mismatch percentage for this component (0-100) */
  mismatchPercentage: number
  /** Detected type(s) of visual difference */
  differenceTypes: VisualDifferenceType[]
  /** Human-readable description of the difference */
  differenceDescription: string
}

/** Severity classification for visual regression issues */
export type RegressionSeverity = 'critical' | 'high' | 'medium' | 'low'

/** A classified visual regression issue */
export interface RegressionIssue {
  /** Severity level */
  severity: RegressionSeverity
  /** Component affected */
  componentName: string
  /** Description of the issue */
  description: string
  /** Type of visual difference */
  differenceType: VisualDifferenceType
  /** Mismatched pixel count */
  mismatchedPixels: number
  /** Mismatch percentage */
  mismatchPercentage: number
}

/** Possible root cause for a visual regression */
export interface RootCauseHypothesis {
  /** The suspected cause */
  cause: 'css_change' | 'font_rendering' | 'backend_data_variation' | 'responsive_layout_change' | 'frontend_build_difference' | 'image_change' | 'content_change'
  /** Human-readable explanation */
  explanation: string
  /** Confidence level (0-1) */
  confidence: number
  /** Components affected by this root cause */
  affectedComponents: string[]
}

/** Complete visual regression report for a page */
export interface VisualRegressionReport {
  /** Page URL */
  url: string
  /** Timestamp of analysis */
  analyzedAt: Date
  /** Overall pixel difference stats */
  overallDiff: {
    totalPixels: number
    mismatchedPixels: number
    mismatchPercentage: number
    regionsDetected: number
  }
  /** Mismatch regions detected in the diff image */
  mismatchRegions: MismatchRegion[]
  /** Per-component pixel analysis */
  componentAnalyses: ComponentPixelAnalysis[]
  /** Classified regression issues sorted by severity */
  issues: RegressionIssue[]
  /** Overall risk level */
  riskLevel: RegressionSeverity
  /** Root cause hypotheses */
  rootCauses: RootCauseHypothesis[]
  /** Recommended actions for engineers */
  recommendedActions: string[]
}

// ============================================================================
// PDP-Specific Extraction Types
// ============================================================================

/** Extracted product detail page data */
export interface PDPData {
  productTitle: string
  price: Price | null
  salePrice: Price | null
  currency: string
  images: string[]
  imageCount: number
  variants: ProductVariant[]
  addToCartPresent: boolean
  description: string
  breadcrumbs: string[]
  reviewCount: number
  averageRating: number | null
  relatedProducts: string[]
  availability: string
}

/** Product variant (size, color, etc.) */
export interface ProductVariant {
  type: string
  options: string[]
}

// ============================================================================
// PLP-Specific Extraction Types
// ============================================================================

/** Extracted product listing page data */
export interface PLPData {
  collectionTitle: string
  productCount: number
  products: PLPProductCard[]
  filters: PLPFilter[]
  sortOptions: string[]
  paginationType: 'numbered' | 'infinite-scroll' | 'load-more' | 'none'
  resultCountText: string
}

/** A product card in a listing page */
export interface PLPProductCard {
  title: string
  price: string
  imageUrl: string
  productUrl: string
}

/** A filter group in a listing page */
export interface PLPFilter {
  name: string
  options: string[]
}
