import * as cheerio from 'cheerio'
import { PageData, PLPData, PLPProductCard, PLPFilter } from '../../models/types'

/**
 * PLPExtractor
 *
 * Extracts structured data from product listing / collection pages.
 */
export class PLPExtractor {
  public extract(html: string, url: string): PageData {
    const $ = cheerio.load(html)
    const plpData = this.extractPLPData($, url)

    return {
      url,
      pageType: 'plp',
      title: $('title').text().trim() || '',
      h1: this.extractH1($),
      price: null,
      description: this.extractMetaDescription($),
      images: this.extractImages($, url),
      metaTitle: this.extractMetaTitle($),
      metaDescription: this.extractMetaDescription($),
      extractedAt: new Date(),
      plpData
    }
  }

  private extractPLPData($: cheerio.CheerioAPI, baseUrl: string): PLPData {
    const collectionTitle = $('h1').first().text().trim()
      || $('[class*="collection-title"], [class*="category-title"]').first().text().trim()
      || ''

    const products = this.extractProductCards($, baseUrl)
    const filters = this.extractFilters($)
    const sortOptions = this.extractSortOptions($)
    const paginationType = this.detectPaginationType($)
    const resultCountText = $('[class*="result-count"], [class*="product-count"], [class*="collection-count"]').first().text().trim() || ''

    return {
      collectionTitle,
      productCount: products.length,
      products,
      filters,
      sortOptions,
      paginationType,
      resultCountText
    }
  }

  private extractProductCards($: cheerio.CheerioAPI, baseUrl: string): PLPProductCard[] {
    const cards: PLPProductCard[] = []
    const cardSelectors = [
      '[class*="product-card"]',
      '[class*="product-item"]',
      '[class*="product-grid"] > *',
      '[class*="collection-product"]',
      '.grid__item [class*="product"]',
      '[data-product-card]'
    ]

    const selector = cardSelectors.join(', ')
    $(selector).each((_, el) => {
      const card = $(el)

      const title = card.find('[class*="title"], [class*="name"], h2, h3').first().text().trim()
      const price = card.find('[class*="price"]').first().text().trim()
      const imgEl = card.find('img').first()
      const imageUrl = imgEl.attr('src') || imgEl.attr('data-src') || ''
      const linkEl = card.find('a').first()
      const productUrl = linkEl.attr('href') || ''

      if (title) {
        let resolvedImage = ''
        let resolvedUrl = ''
        try { resolvedImage = imageUrl ? new URL(imageUrl, baseUrl).href : '' } catch {}
        try { resolvedUrl = productUrl ? new URL(productUrl, baseUrl).href : '' } catch {}

        cards.push({
          title,
          price,
          imageUrl: resolvedImage,
          productUrl: resolvedUrl
        })
      }
    })

    return cards
  }

  private extractFilters($: cheerio.CheerioAPI): PLPFilter[] {
    const filters: PLPFilter[] = []

    $('[class*="filter-group"], [class*="facet"], [class*="filter-section"]').each((_, el) => {
      const group = $(el)
      const name = group.find('[class*="filter-label"], [class*="facet-label"], summary, legend, h3, h4').first().text().trim()

      const options: string[] = []
      group.find('input[type="checkbox"] + label, li a, [class*="filter-option"], [class*="facet-value"]').each((_, opt) => {
        const text = $(opt).text().trim()
        if (text) options.push(text)
      })

      if (name && options.length > 0) {
        filters.push({ name, options })
      }
    })

    return filters
  }

  private extractSortOptions($: cheerio.CheerioAPI): string[] {
    const options: string[] = []
    $('select[name*="sort"] option, [class*="sort"] select option, [class*="sort-by"] option').each((_, el) => {
      const text = $(el).text().trim()
      if (text) options.push(text)
    })
    return options
  }

  private detectPaginationType($: cheerio.CheerioAPI): 'numbered' | 'infinite-scroll' | 'load-more' | 'none' {
    // Check for numbered pagination
    if ($('[class*="pagination"] a, nav[aria-label="pagination"]').length > 0) {
      return 'numbered'
    }

    // Check for load more button
    if ($('[class*="load-more"], button:contains("Load More"), button:contains("Show More")').length > 0) {
      return 'load-more'
    }

    // Check for infinite scroll indicators
    if ($('[class*="infinite-scroll"], [data-infinite-scroll]').length > 0) {
      return 'infinite-scroll'
    }

    return 'none'
  }

  private extractH1($: cheerio.CheerioAPI): string[] {
    const h1s: string[] = []
    $('h1').each((_, el) => {
      const text = $(el).text().trim()
      if (text) h1s.push(text)
    })
    return h1s
  }

  private extractImages($: cheerio.CheerioAPI, baseUrl: string): string[] {
    const images: string[] = []
    $('img').each((_, el) => {
      const src = $(el).attr('src') || $(el).attr('data-src')
      if (src) {
        try { images.push(new URL(src, baseUrl).href) } catch {}
      }
    })
    return Array.from(new Set(images))
  }

  private extractMetaTitle($: cheerio.CheerioAPI): string {
    return $('meta[property="og:title"]').attr('content')?.trim()
      || $('meta[name="twitter:title"]').attr('content')?.trim()
      || $('title').text().trim()
      || ''
  }

  private extractMetaDescription($: cheerio.CheerioAPI): string {
    return $('meta[property="og:description"]').attr('content')?.trim()
      || $('meta[name="description"]').attr('content')?.trim()
      || ''
  }
}
