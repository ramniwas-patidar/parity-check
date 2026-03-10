import { PageType } from '../models/types'

/**
 * PageClassifier Component
 *
 * Determines the page type (home, PDP, PLP) from a URL path.
 */
export class PageClassifier {
  /** URL patterns that indicate a Product Detail Page */
  private static readonly PDP_PATTERNS = [
    /\/products\//i,
    /\/product\//i,
    /\/p\//i,
    /\/item\//i,
    /\/dp\//i,
  ]

  /** URL patterns that indicate a Product Listing Page */
  private static readonly PLP_PATTERNS = [
    /\/collections\//i,
    /\/collection\//i,
    /\/category\//i,
    /\/categories\//i,
    /\/shop\//i,
    /\/catalog\//i,
    /\/c\//i,
  ]

  /**
   * Classify a URL path into a page type.
   */
  public classify(urlOrPath: string): PageType {
    let pathname: string
    try {
      pathname = new URL(urlOrPath).pathname
    } catch {
      pathname = urlOrPath
    }

    // Normalize
    pathname = pathname.toLowerCase()

    // Home page
    if (pathname === '/' || pathname === '') {
      return 'home'
    }

    // PDP patterns
    for (const pattern of PageClassifier.PDP_PATTERNS) {
      if (pattern.test(pathname)) return 'pdp'
    }

    // PLP patterns
    for (const pattern of PageClassifier.PLP_PATTERNS) {
      if (pattern.test(pathname)) return 'plp'
    }

    // Default to home for unrecognized paths
    return 'home'
  }

  /**
   * Filter URLs by page type.
   */
  public filterByType(urls: string[], types: PageType[]): string[] {
    return urls.filter(url => types.includes(this.classify(url)))
  }

  /**
   * Group URLs by page type.
   */
  public groupByType(urls: string[]): Record<PageType, string[]> {
    const groups: Record<PageType, string[]> = { home: [], pdp: [], plp: [] }
    for (const url of urls) {
      groups[this.classify(url)].push(url)
    }
    return groups
  }
}
