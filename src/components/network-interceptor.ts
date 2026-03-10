import { Page } from 'playwright'
import { APICall, APIComparison } from '../models/types'

/**
 * NetworkInterceptor Component
 *
 * Captures and compares API calls made during page loads using Playwright's
 * response event. Filters out static assets and third-party requests.
 */
export class NetworkInterceptor {
  /** File extensions to ignore */
  private static readonly STATIC_EXTENSIONS = [
    '.js', '.css', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico',
    '.woff', '.woff2', '.ttf', '.eot', '.map', '.webp', '.avif'
  ]

  /** Third-party domains to ignore */
  private static readonly IGNORED_DOMAINS = [
    'google-analytics.com', 'googletagmanager.com', 'facebook.com',
    'fbcdn.net', 'doubleclick.net', 'hotjar.com', 'sentry.io',
    'cdn.shopify.com', 'fonts.googleapis.com', 'fonts.gstatic.com'
  ]

  /**
   * Attach network listeners to a page and collect API calls.
   * Returns a function to retrieve collected calls.
   */
  public attach(page: Page, siteDomain: string): { getCalls: () => APICall[] } {
    const calls: APICall[] = []
    const startTimes = new Map<string, number>()

    page.on('request', (request) => {
      startTimes.set(request.url(), Date.now())
    })

    page.on('response', async (response) => {
      const url = response.url()

      // Filter out static assets and third-party
      if (this.shouldIgnore(url, siteDomain)) return

      const startTime = startTimes.get(url) || Date.now()
      const responseTimeMs = Date.now() - startTime

      let responseBody: any = null
      const contentType = response.headers()['content-type'] || ''

      try {
        if (contentType.includes('application/json')) {
          responseBody = await response.json()
        }
      } catch {
        // Response body may not be available
      }

      let pathname: string
      try {
        pathname = new URL(url).pathname
      } catch {
        pathname = url
      }

      calls.push({
        url,
        pathname,
        method: response.request().method(),
        statusCode: response.status(),
        responseBody,
        responseTimeMs,
        contentType
      })
    })

    return { getCalls: () => calls }
  }

  /**
   * Compare API calls from primary and secondary sites.
   */
  public compare(primaryCalls: APICall[], secondaryCalls: APICall[]): APIComparison[] {
    const comparisons: APIComparison[] = []

    // Index secondary calls by pathname + method
    const secondaryIndex = new Map<string, APICall>()
    for (const call of secondaryCalls) {
      secondaryIndex.set(`${call.method}:${call.pathname}`, call)
    }

    for (const primary of primaryCalls) {
      const key = `${primary.method}:${primary.pathname}`
      const secondary = secondaryIndex.get(key)

      if (secondary) {
        // Both sides have this endpoint
        const { missingKeys, extraKeys, structureMatch } = this.compareStructure(
          primary.responseBody,
          secondary.responseBody
        )

        comparisons.push({
          endpoint: primary.pathname,
          method: primary.method,
          primaryStatus: primary.statusCode,
          secondaryStatus: secondary.statusCode,
          structureMatch,
          missingKeys,
          extraKeys,
          responseTimeDelta: secondary.responseTimeMs - primary.responseTimeMs
        })

        secondaryIndex.delete(key)
      } else {
        // Only in primary
        comparisons.push({
          endpoint: primary.pathname,
          method: primary.method,
          primaryStatus: primary.statusCode,
          secondaryStatus: 0,
          structureMatch: false,
          missingKeys: [],
          extraKeys: [],
          responseTimeDelta: 0
        })
      }
    }

    // Remaining secondary-only endpoints
    for (const [, secondary] of secondaryIndex) {
      comparisons.push({
        endpoint: secondary.pathname,
        method: secondary.method,
        primaryStatus: 0,
        secondaryStatus: secondary.statusCode,
        structureMatch: false,
        missingKeys: [],
        extraKeys: [],
        responseTimeDelta: 0
      })
    }

    return comparisons
  }

  /**
   * Compare JSON structure (keys only, not values) between two responses.
   */
  private compareStructure(
    primary: any,
    secondary: any
  ): { missingKeys: string[]; extraKeys: string[]; structureMatch: boolean } {
    if (!primary || !secondary) {
      return { missingKeys: [], extraKeys: [], structureMatch: primary == null && secondary == null }
    }

    const primaryKeys = this.flattenKeys(primary)
    const secondaryKeys = this.flattenKeys(secondary)

    const primarySet = new Set(primaryKeys)
    const secondarySet = new Set(secondaryKeys)

    const missingKeys = primaryKeys.filter(k => !secondarySet.has(k))
    const extraKeys = secondaryKeys.filter(k => !primarySet.has(k))

    return {
      missingKeys,
      extraKeys,
      structureMatch: missingKeys.length === 0 && extraKeys.length === 0
    }
  }

  /**
   * Flatten JSON object keys into dot-notation paths.
   */
  private flattenKeys(obj: any, prefix: string = ''): string[] {
    if (obj === null || obj === undefined || typeof obj !== 'object') return []

    const keys: string[] = []

    if (Array.isArray(obj)) {
      // For arrays, inspect first element structure
      if (obj.length > 0) {
        keys.push(...this.flattenKeys(obj[0], `${prefix}[]`))
      }
      keys.push(`${prefix}[]`)
    } else {
      for (const key of Object.keys(obj)) {
        const fullKey = prefix ? `${prefix}.${key}` : key
        keys.push(fullKey)
        if (typeof obj[key] === 'object' && obj[key] !== null) {
          keys.push(...this.flattenKeys(obj[key], fullKey))
        }
      }
    }

    return keys
  }

  /**
   * Check if a URL should be ignored (static asset or third-party).
   */
  private shouldIgnore(url: string, siteDomain: string): boolean {
    // Check static extensions
    const lowerUrl = url.toLowerCase()
    for (const ext of NetworkInterceptor.STATIC_EXTENSIONS) {
      if (lowerUrl.includes(ext)) return true
    }

    // Check third-party domains
    try {
      const hostname = new URL(url).hostname
      // Allow the site's own domain
      if (!hostname.includes(siteDomain.replace(/^www\./, ''))) {
        // Check if it's a known third-party
        for (const ignored of NetworkInterceptor.IGNORED_DOMAINS) {
          if (hostname.includes(ignored)) return true
        }
      }
    } catch {
      return true
    }

    return false
  }
}
