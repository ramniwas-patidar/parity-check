/**
 * Crawler Component
 * 
 * Uses Playwright headless browser to crawl pages from both domains in parallel.
 * Handles page navigation, HTML capture, screenshot capture, timeout handling,
 * error recovery, and browser resource cleanup.
 * 
 * Key features:
 * - Parallel crawling of domain pairs
 * - Configurable concurrency control (default: 5 concurrent pairs)
 * - Screenshot capture for visual comparison
 * - Timeout handling and error recovery
 * - Browser context reuse for performance
 * - Proper resource cleanup
 */

import { chromium, Browser, BrowserContext, Page } from 'playwright'
import pLimit from 'p-limit'
import { CrawlOptions, CrawlResult, PairCrawlResult, DomainPair } from '../models/types'

/**
 * Crawler class for headless browser automation.
 * 
 * Manages Playwright browser instances and provides methods for crawling
 * individual pages and page pairs across domains.
 */
export class Crawler {
  private browser: Browser | null = null
  private context: BrowserContext | null = null
  private options: CrawlOptions
  private concurrencyLimit: ReturnType<typeof pLimit>

  /**
   * Creates a new Crawler instance.
   * 
   * @param options - Crawl options including timeout, selectors, auth, and concurrency
   */
  constructor(options: CrawlOptions = {}) {
    this.options = {
      timeout: options.timeout || 30000,
      waitForSelector: options.waitForSelector || 'body',
      userAgent: options.userAgent || 'ParityChecker/1.0',
      concurrency: options.concurrency || 5,
      ...options
    }
    
    // Set up concurrency limiter
    this.concurrencyLimit = pLimit(this.options.concurrency!)
  }

  /**
   * Initializes the Playwright browser and context.
   * 
   * Creates a new browser instance with configured options and sets up
   * authentication if provided.
   * 
   * @private
   */
  private async initialize(): Promise<void> {
    if (this.browser) {
      return // Already initialized
    }

    // Launch browser
    this.browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    })

    // Create browser context with options
    this.context = await this.browser.newContext({
      userAgent: this.options.userAgent,
      viewport: { width: 1920, height: 1080 }
    })

    // Set authentication cookies if provided
    if (this.options.authCookies) {
      const cookies = Object.entries(this.options.authCookies).map(([name, value]) => ({
        name,
        value,
        domain: '', // Will be set automatically by browser
        path: '/'
      }))
      await this.context.addCookies(cookies)
    }

    // Set authentication headers if provided
    if (this.options.authHeaders) {
      await this.context.setExtraHTTPHeaders(this.options.authHeaders)
    }
  }

  /**
   * Crawls a single page and captures HTML content.
   * 
   * Navigates to the specified URL, waits for the page to load, captures HTML,
   * and optionally captures a screenshot.
   * 
   * @param url - Full URL to crawl
   * @param captureScreenshot - Whether to capture a screenshot (default: false)
   * @returns Promise resolving to CrawlResult with HTML, screenshot, status, and load time
   * 
   * @example
   * ```typescript
   * const result = await crawler.crawlPage('https://domain.com/products/item-1', true)
   * console.log(`Status: ${result.statusCode}, Load time: ${result.loadTime}ms`)
   * ```
   */
  async crawlPage(url: string, captureScreenshot: boolean = false, onPage?: (page: Page) => Promise<void>): Promise<CrawlResult> {
    await this.initialize()

    const startTime = Date.now()
    let page: Page | null = null

    try {
      // Create new page
      page = await this.context!.newPage()

      // For ngrok URLs, use domcontentloaded first to handle the interstitial page
      const isNgrok = url.includes('ngrok')
      const initialWaitUntil = isNgrok ? 'domcontentloaded' : (this.options.waitUntil || 'domcontentloaded')

      // Navigate to URL with timeout and configured wait condition
      let response = await page.goto(url, {
        timeout: this.options.timeout,
        waitUntil: initialWaitUntil
      })

      if (!response) {
        throw new Error(`Failed to load page: ${url}`)
      }

      // Handle ngrok interstitial page (free tier shows "Visit Site" warning)
      if (isNgrok) {
        try {
          const visitButton = await page.$('button#ngrok-skip, button[id*="ngrok"], a.ngrok-skip, button:has-text("Visit Site"), a:has-text("Visit Site")')
          if (visitButton) {
            await visitButton.click()
            await page.waitForLoadState('networkidle', { timeout: this.options.timeout })
            // Response updated after interstitial click
          }
        } catch (_) {
          // No ngrok interstitial, continue normally
        }
      }

      // Wait for selector if specified
      if (this.options.waitForSelector) {
        await page.waitForSelector(this.options.waitForSelector, {
          timeout: this.options.timeout
        })
      }

      // Scroll to bottom if requested to trigger lazy loading
      if (this.options.fullPageScroll) {
        await this.scrollFullPage(page)
        // Wait a small amount after scroll for any lazy-loaded content to render
        await page.waitForTimeout(1000)
      }

      // Execute custom logic while page is open if callback provided
      if (onPage) {
        await onPage(page)
      }

      // Capture HTML content
      const html = await page.content()

      // Capture screenshot if requested
      let screenshot: Buffer | undefined
      if (captureScreenshot) {
        screenshot = await page.screenshot({
          fullPage: true,
          type: 'png'
        })
      }

      const loadTime = Date.now() - startTime

      return {
        url,
        html,
        screenshot,
        statusCode: response ? response.status() : 200,
        loadTime
      }
    } catch (error) {
      const loadTime = Date.now() - startTime
      
      // Handle timeout errors
      if (error instanceof Error && error.message.includes('Timeout')) {
        console.error(`Timeout crawling ${url}: ${error.message}`)
        return {
          url,
          html: '',
          statusCode: 0,
          loadTime
        }
      }

      // Handle other errors
      console.error(`Error crawling ${url}:`, error)
      throw error
    } finally {
      // Clean up page
      if (page) {
        await page.close()
      }
    }
  }

  /**
   * Scrolls the page to the bottom to trigger lazy loading.
   * 
   * @param page - Playwright page instance
   * @private
   */
  private async scrollFullPage(page: Page): Promise<void> {
    await page.evaluate(async () => {
      await new Promise<void>((resolve) => {
        let totalHeight = 0
        const distance = 100
        const timer = setInterval(() => {
          const scrollHeight = document.body.scrollHeight
          window.scrollBy(0, distance)
          totalHeight += distance

          if (totalHeight >= scrollHeight) {
            clearInterval(timer)
            resolve()
          }
        }, 100)
      })
    })
  }

  /**
   * Crawls the same page path on both domains in parallel.
   * 
   * Generates URLs for both domains using the provided path, then crawls
   * both pages concurrently for efficiency.
   * 
   * @param basePath - Relative path to crawl (e.g., '/products/item-1')
   * @param domains - Domain pair configuration
   * @param captureScreenshot - Whether to capture screenshots (default: false)
   * @returns Promise resolving to PairCrawlResult with results from both domains
   * 
   * @example
   * ```typescript
   * const domains = { primary: 'domain.com', secondary: 'store.domain.com' }
   * const result = await crawler.crawlPair('/products/item-1', domains, true)
   * console.log(`Primary: ${result.primary.statusCode}, Secondary: ${result.secondary.statusCode}`)
   * ```
   */
  async crawlPair(
    basePath: string,
    domains: DomainPair,
    captureScreenshot: boolean = false,
    onPage?: { primary?: (page: Page) => Promise<void>, secondary?: (page: Page) => Promise<void> }
  ): Promise<PairCrawlResult> {
    // Generate URLs for both domains
    const primaryUrl = this.buildUrl(domains.primary, basePath)
    const secondaryUrl = this.buildUrl(domains.secondary, basePath)

    // Crawl both pages in parallel with concurrency control
    const [primary, secondary] = await Promise.all([
      this.concurrencyLimit(() => this.crawlPage(primaryUrl, captureScreenshot, onPage?.primary)),
      this.concurrencyLimit(() => this.crawlPage(secondaryUrl, captureScreenshot, onPage?.secondary))
    ])

    return {
      primary,
      secondary
    }
  }

  /**
   * Captures a screenshot of a specific URL.
   * 
   * Convenience method for capturing screenshots without full page crawl.
   * 
   * @param url - Full URL to capture
   * @returns Promise resolving to screenshot Buffer
   * 
   * @example
   * ```typescript
   * const screenshot = await crawler.captureScreenshot('https://domain.com/products/item-1')
   * fs.writeFileSync('screenshot.png', screenshot)
   * ```
   */
  async captureScreenshot(url: string): Promise<Buffer> {
    const result = await this.crawlPage(url, true)
    
    if (!result.screenshot) {
      throw new Error(`Failed to capture screenshot for ${url}`)
    }

    return result.screenshot
  }

  /**
   * Closes the browser and releases all resources.
   * 
   * Should be called when crawling is complete to ensure proper cleanup
   * of browser processes and prevent memory leaks.
   * 
   * @example
   * ```typescript
   * try {
   *   await crawler.crawlPair('/products/item-1', domains)
   * } finally {
   *   await crawler.close()
   * }
   * ```
   */
  async close(): Promise<void> {
    try {
      // Close context first
      if (this.context) {
        await this.context.close()
        this.context = null
      }

      // Close browser
      if (this.browser) {
        await this.browser.close()
        this.browser = null
      }
    } catch (error) {
      console.error('Error closing browser:', error)
      throw error
    }
  }

  /**
   * Builds a full URL from domain and path.
   * 
   * Ensures proper URL formatting with https:// protocol.
   * 
   * @param domain - Domain name (e.g., 'domain.com')
   * @param path - Relative path (e.g., '/products/item-1')
   * @returns Full URL string
   * 
   * @private
   */
  private buildUrl(domain: string, path: string): string {
    // Ensure path starts with /
    const normalizedPath = path.startsWith('/') ? path : `/${path}`
    
    // Ensure domain doesn't have protocol
    const normalizedDomain = domain.replace(/^https?:\/\//, '')
    
    return `https://${normalizedDomain}${normalizedPath}`
  }
}
