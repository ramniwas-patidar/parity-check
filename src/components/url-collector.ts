/**
 * URLCollector Component
 * 
 * Collects page URLs from sitemap.xml or provided URL list.
 * Supports URL validation, filtering with exclusion patterns, and retry logic.
 * 
 * Validates Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 13.1, 13.2, 13.3, 19.1, 19.2, 19.3, 19.4
 */

import * as cheerio from 'cheerio'
import { URLSource } from '../models/types.js'

/**
 * URLCollector class for collecting and validating URLs from various sources.
 * 
 * Supports two collection modes:
 * 1. Sitemap: Fetches and parses sitemap.xml to extract URLs
 * 2. List: Accepts and validates a manually provided list of URLs
 * 
 * Features:
 * - URL format validation
 * - Security validation (blocks file://, localhost, internal IPs)
 * - Exclusion pattern filtering
 * - Retry logic with exponential backoff for sitemap fetches
 */
export class URLCollector {
  private excludePatterns: string[]

  /**
   * Creates a new URLCollector instance.
   * 
   * @param excludePatterns - Array of glob patterns to exclude from URL collection
   */
  constructor(excludePatterns: string[] = []) {
    this.excludePatterns = excludePatterns
  }

  /**
   * Fetches URLs from a sitemap.xml file.
   * 
   * Implements retry logic with exponential backoff (3 attempts).
   * Parses XML sitemap and extracts all <loc> elements.
   * Filters URLs based on exclusion patterns.
   * 
   * **Validates: Requirements 1.1, 1.4, 13.1, 13.2, 13.3**
   * 
   * @param sitemapUrl - URL of the sitemap.xml file
   * @returns Promise resolving to array of valid URLs
   * @throws Error if sitemap fetch fails after all retry attempts
   * 
   * @example
   * ```typescript
   * const collector = new URLCollector(['/admin/*', '/api/*'])
   * const urls = await collector.fetchFromSitemap('https://domain.com/sitemap.xml')
   * // Returns: ['https://domain.com/products/item-1', 'https://domain.com/about', ...]
   * ```
   */
  async fetchFromSitemap(sitemapUrl: string): Promise<string[]> {
    const maxAttempts = 3
    let lastError: Error | null = null

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        // Fetch sitemap XML
        const response = await fetch(sitemapUrl)

        if (!response.ok) {
          throw new Error(
            `Failed to fetch sitemap: HTTP ${response.status} ${response.statusText}`
          )
        }

        const xml = await response.text()

        // Parse XML and extract URLs
        const $ = cheerio.load(xml, { xmlMode: true })
        const urls: string[] = []

        $('url > loc').each((_, element) => {
          const url = $(element).text().trim()
          if (url) {
            urls.push(url)
          }
        })

        // Validate all URLs
        if (!this.validateUrls(urls)) {
          throw new Error('Sitemap contains invalid URLs')
        }

        // Filter excluded patterns
        const filtered = urls.filter(url => !this.isExcluded(url))

        console.log(
          `Successfully fetched ${filtered.length} URLs from sitemap (${urls.length - filtered.length} excluded)`
        )

        return filtered
      } catch (error) {
        lastError = error as Error
        console.error(
          `Sitemap fetch attempt ${attempt}/${maxAttempts} failed:`,
          error instanceof Error ? error.message : String(error)
        )

        // If not the last attempt, wait with exponential backoff
        if (attempt < maxAttempts) {
          const backoffMs = Math.pow(2, attempt) * 1000 // 2s, 4s, 8s
          console.log(`Retrying in ${backoffMs / 1000} seconds...`)
          await this.sleep(backoffMs)
        }
      }
    }

    // All retry attempts failed
    throw new Error(
      `Failed to fetch sitemap after ${maxAttempts} attempts: ${lastError?.message}. ` +
        `Suggestion: Use a manual URL list instead by setting urlSource.type to 'list'.`
    )
  }

  /**
   * Accepts and validates a manual list of URLs.
   * 
   * Validates URL format and security constraints.
   * Filters URLs based on exclusion patterns.
   * 
   * **Validates: Requirements 1.2, 1.5**
   * 
   * @param urls - Array of URLs to validate and filter
   * @returns Promise resolving to array of valid URLs
   * @throws Error if any URL is invalid
   * 
   * @example
   * ```typescript
   * const collector = new URLCollector(['/admin/*'])
   * const urls = await collector.fetchFromList([
   *   'https://domain.com/products/item-1',
   *   'https://domain.com/about'
   * ])
   * // Returns: ['https://domain.com/products/item-1', 'https://domain.com/about']
   * ```
   */
  async fetchFromList(urls: string[]): Promise<string[]> {
    // Validate all URLs
    if (!this.validateUrls(urls)) {
      throw new Error('URL list contains invalid URLs')
    }

    // Filter excluded patterns
    const filtered = urls.filter(url => !this.isExcluded(url))

    console.log(
      `Validated ${filtered.length} URLs from list (${urls.length - filtered.length} excluded)`
    )

    return filtered
  }

  /**
   * Validates that all URLs are in valid format and meet security constraints.
   * 
   * Validation checks:
   * - Valid URL format
   * - HTTP or HTTPS protocol only (no file://)
   * - Not localhost or internal IP addresses
   * - No injection attack patterns
   * 
   * **Validates: Requirements 1.5, 19.1, 19.2, 19.3, 19.4**
   * 
   * @param urls - Array of URLs to validate
   * @returns true if all URLs are valid, false otherwise
   * 
   * @example
   * ```typescript
   * const collector = new URLCollector()
   * collector.validateUrls(['https://domain.com/page']) // true
   * collector.validateUrls(['file:///etc/passwd']) // false
   * collector.validateUrls(['http://localhost/page']) // false
   * ```
   */
  validateUrls(urls: string[]): boolean {
    for (const url of urls) {
      if (!this.isValidUrl(url)) {
        console.error(`Invalid URL: ${url}`)
        return false
      }

      if (!this.isSecureUrl(url)) {
        console.error(`Security validation failed for URL: ${url}`)
        return false
      }
    }

    return true
  }

  /**
   * Checks if a URL is in valid format.
   * 
   * @param url - URL string to validate
   * @returns true if URL is valid format, false otherwise
   */
  private isValidUrl(url: string): boolean {
    try {
      const urlObj = new URL(url)
      // Must be HTTP or HTTPS
      return urlObj.protocol === 'http:' || urlObj.protocol === 'https:'
    } catch {
      return false
    }
  }

  /**
   * Checks if a URL meets security constraints.
   * 
   * Security checks:
   * - Rejects file:// protocol
   * - Rejects localhost
   * - Rejects internal IP addresses (127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16)
   * - Sanitizes against injection attacks
   * 
   * **Validates: Requirements 19.1, 19.2, 19.3, 19.4**
   * 
   * @param url - URL string to validate
   * @returns true if URL is secure, false otherwise
   */
  private isSecureUrl(url: string): boolean {
    try {
      const urlObj = new URL(url)

      // Reject file:// protocol
      if (urlObj.protocol === 'file:') {
        return false
      }

      // Reject localhost
      if (
        urlObj.hostname === 'localhost' ||
        urlObj.hostname === '127.0.0.1' ||
        urlObj.hostname === '::1' ||
        urlObj.hostname === '[::1]'
      ) {
        return false
      }

      // Reject internal IP addresses
      if (this.isInternalIp(urlObj.hostname)) {
        return false
      }

      // Sanitize against injection attacks
      if (this.hasInjectionPattern(url)) {
        return false
      }

      return true
    } catch {
      return false
    }
  }

  /**
   * Checks if a hostname is an internal IP address.
   * 
   * Checks for:
   * - 127.0.0.0/8 (loopback)
   * - 10.0.0.0/8 (private)
   * - 172.16.0.0/12 (private)
   * - 192.168.0.0/16 (private)
   * 
   * @param hostname - Hostname to check
   * @returns true if hostname is internal IP, false otherwise
   */
  private isInternalIp(hostname: string): boolean {
    // Check if it's an IPv4 address
    const ipv4Regex = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
    const match = hostname.match(ipv4Regex)

    if (!match) {
      return false
    }

    const octets = match.slice(1, 5).map(Number)

    // Check for invalid octets
    if (octets.some(octet => octet > 255)) {
      return false
    }

    const [first, second] = octets

    // 127.0.0.0/8 (loopback)
    if (first === 127) {
      return true
    }

    // 10.0.0.0/8 (private)
    if (first === 10) {
      return true
    }

    // 172.16.0.0/12 (private)
    if (first === 172 && second >= 16 && second <= 31) {
      return true
    }

    // 192.168.0.0/16 (private)
    if (first === 192 && second === 168) {
      return true
    }

    return false
  }

  /**
   * Checks if a URL contains potential injection attack patterns.
   * 
   * Looks for suspicious patterns like:
   * - JavaScript protocol
   * - Data protocol
   * - Script tags
   * - Event handlers
   * 
   * @param url - URL string to check
   * @returns true if injection pattern detected, false otherwise
   */
  private hasInjectionPattern(url: string): boolean {
    const injectionPatterns = [
      /javascript:/i,
      /data:/i,
      /<script/i,
      /on\w+\s*=/i, // Event handlers like onclick=
      /eval\(/i,
      /expression\(/i
    ]

    return injectionPatterns.some(pattern => pattern.test(url))
  }

  /**
   * Checks if a URL matches any exclusion pattern.
   * 
   * Supports glob-style patterns:
   * - * matches any characters
   * - /admin/* matches /admin/anything
   * 
   * @param url - URL to check
   * @returns true if URL should be excluded, false otherwise
   * 
   * @example
   * ```typescript
   * const collector = new URLCollector(['/admin/*', '/api/*'])
   * collector.isExcluded('https://domain.com/admin/users') // true
   * collector.isExcluded('https://domain.com/products/item-1') // false
   * ```
   */
  private isExcluded(url: string): boolean {
    try {
      const urlObj = new URL(url)
      const pathname = urlObj.pathname

      for (const pattern of this.excludePatterns) {
        if (this.matchesPattern(pathname, pattern)) {
          return true
        }
      }

      return false
    } catch {
      // If URL parsing fails, exclude it to be safe
      return true
    }
  }

  /**
   * Checks if a pathname matches a glob pattern.
   * 
   * Converts glob pattern to regex:
   * - * becomes .*
   * - Escapes special regex characters
   * 
   * @param pathname - URL pathname to check
   * @param pattern - Glob pattern to match against
   * @returns true if pathname matches pattern, false otherwise
   */
  private matchesPattern(pathname: string, pattern: string): boolean {
    // Convert glob pattern to regex
    // Escape special regex characters except *
    const regexPattern = pattern
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')

    const regex = new RegExp(`^${regexPattern}$`)
    return regex.test(pathname)
  }

  /**
   * Sleep utility for retry backoff.
   * 
   * @param ms - Milliseconds to sleep
   * @returns Promise that resolves after the specified time
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms))
  }

  /**
   * Collects URLs from the configured source.
   * 
   * Convenience method that delegates to fetchFromSitemap or fetchFromList
   * based on the URLSource configuration.
   * 
   * @param urlSource - URL source configuration
   * @returns Promise resolving to array of valid URLs
   * @throws Error if configuration is invalid or collection fails
   * 
   * @example
   * ```typescript
   * const collector = new URLCollector(['/admin/*'])
   * 
   * // From sitemap
   * const urls1 = await collector.collect({
   *   type: 'sitemap',
   *   sitemapUrl: 'https://domain.com/sitemap.xml'
   * })
   * 
   * // From list
   * const urls2 = await collector.collect({
   *   type: 'list',
   *   urlList: ['https://domain.com/page1', 'https://domain.com/page2']
   * })
   * ```
   */
  async collect(urlSource: URLSource): Promise<string[]> {
    if (urlSource.type === 'sitemap') {
      if (!urlSource.sitemapUrl) {
        throw new Error('sitemapUrl is required when urlSource.type is "sitemap"')
      }
      return this.fetchFromSitemap(urlSource.sitemapUrl)
    } else if (urlSource.type === 'list') {
      if (!urlSource.urlList || urlSource.urlList.length === 0) {
        throw new Error('urlList must be non-empty array when urlSource.type is "list"')
      }
      return this.fetchFromList(urlSource.urlList)
    } else {
      throw new Error(`Invalid urlSource.type: ${urlSource.type}`)
    }
  }
}
