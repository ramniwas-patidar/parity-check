import * as cheerio from 'cheerio'
import { PageData, PDPData, Price, ProductVariant } from '../../models/types'

/**
 * PDPExtractor
 *
 * Extracts structured product detail data from product pages.
 * Handles Shopify, generic e-commerce, and structured data (JSON-LD).
 */
export class PDPExtractor {
  public extract(html: string, url: string): PageData {
    const $ = cheerio.load(html)
    const pdpData = this.extractPDPData($, url)

    return {
      url,
      pageType: 'pdp',
      title: $('title').text().trim() || '',
      h1: this.extractH1($),
      price: pdpData.price,
      description: pdpData.description || this.extractMetaDescription($),
      images: pdpData.images,
      metaTitle: this.extractMetaTitle($),
      metaDescription: this.extractMetaDescription($),
      extractedAt: new Date(),
      pdpData
    }
  }

  private extractPDPData($: cheerio.CheerioAPI, baseUrl: string): PDPData {
    // Try JSON-LD structured data first
    const jsonLd = this.extractJsonLd($)

    const productTitle = jsonLd?.name
      || $('h1').first().text().trim()
      || $('[class*="product-title"], [class*="product_title"], [class*="productTitle"]').first().text().trim()
      || ''

    const price = this.extractPrice($, jsonLd)
    const salePrice = this.extractSalePrice($, jsonLd)

    const images = this.extractProductImages($, baseUrl, jsonLd)

    const variants = this.extractVariants($)

    const addToCartPresent = $('button[name="add"], [class*="add-to-cart"], [class*="addToCart"], [id*="add-to-cart"], form[action*="/cart/add"] button').length > 0

    const description = jsonLd?.description
      || $('[class*="product-description"], [class*="product_description"], [itemprop="description"]').first().text().trim()
      || $('meta[name="description"]').attr('content')?.trim()
      || ''

    const breadcrumbs = this.extractBreadcrumbs($)
    const { reviewCount, averageRating } = this.extractReviews($, jsonLd)

    const relatedProducts: string[] = []
    $('[class*="related"] [class*="product"] a, [class*="recommend"] [class*="product"] a').each((_, el) => {
      const href = $(el).attr('href')
      if (href) {
        try { relatedProducts.push(new URL(href, baseUrl).href) } catch {}
      }
    })

    const availability = jsonLd?.offers?.availability
      || $('[class*="availability"], [class*="stock"]').first().text().trim()
      || ''

    return {
      productTitle,
      price,
      salePrice,
      currency: price?.currency || 'USD',
      images,
      imageCount: images.length,
      variants,
      addToCartPresent,
      description,
      breadcrumbs,
      reviewCount,
      averageRating,
      relatedProducts: Array.from(new Set(relatedProducts)),
      availability
    }
  }

  private extractJsonLd($: cheerio.CheerioAPI): any {
    let productData: any = null
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const data = JSON.parse($(el).html() || '')
        if (data['@type'] === 'Product') {
          productData = data
        } else if (Array.isArray(data['@graph'])) {
          const product = data['@graph'].find((item: any) => item['@type'] === 'Product')
          if (product) productData = product
        }
      } catch {}
    })
    return productData
  }

  private extractPrice($: cheerio.CheerioAPI, jsonLd: any): Price | null {
    // From JSON-LD
    if (jsonLd?.offers?.price) {
      return {
        value: parseFloat(jsonLd.offers.price),
        currency: jsonLd.offers.priceCurrency || 'USD',
        rawText: `${jsonLd.offers.priceCurrency || '$'}${jsonLd.offers.price}`
      }
    }

    // From meta tags
    const priceContent = $('[property="product:price:amount"]').attr('content')
      || $('[itemprop="price"]').attr('content')
    if (priceContent) {
      const value = parseFloat(priceContent)
      if (!isNaN(value)) {
        const currency = $('[property="product:price:currency"]').attr('content')
          || $('[itemprop="priceCurrency"]').attr('content')
          || 'USD'
        return { value, currency, rawText: priceContent }
      }
    }

    // From DOM
    const priceText = $('[class*="price"]:not([class*="compare"]):not([class*="was"])').first().text().trim()
    if (priceText) {
      return this.parsePriceString(priceText)
    }

    return null
  }

  private extractSalePrice($: cheerio.CheerioAPI, jsonLd: any): Price | null {
    if (jsonLd?.offers?.lowPrice && jsonLd?.offers?.price && parseFloat(jsonLd.offers.lowPrice) < parseFloat(jsonLd.offers.price)) {
      return {
        value: parseFloat(jsonLd.offers.lowPrice),
        currency: jsonLd.offers.priceCurrency || 'USD',
        rawText: `${jsonLd.offers.lowPrice}`
      }
    }

    const saleText = $('[class*="sale-price"], [class*="compare-price"], [class*="was-price"]').first().text().trim()
    if (saleText) return this.parsePriceString(saleText)

    return null
  }

  private extractProductImages($: cheerio.CheerioAPI, baseUrl: string, jsonLd: any): string[] {
    const images: string[] = []

    // From JSON-LD
    if (jsonLd?.image) {
      const ldImages = Array.isArray(jsonLd.image) ? jsonLd.image : [jsonLd.image]
      for (const img of ldImages) {
        const src = typeof img === 'string' ? img : img?.url
        if (src) {
          try { images.push(new URL(src, baseUrl).href) } catch {}
        }
      }
    }

    // From product image galleries
    $('[class*="product-image"] img, [class*="product-gallery"] img, [class*="product-photo"] img, .product__media img').each((_, el) => {
      const src = $(el).attr('src') || $(el).attr('data-src')
      if (src) {
        try { images.push(new URL(src, baseUrl).href) } catch {}
      }
    })

    // OG image fallback
    const ogImage = $('meta[property="og:image"]').attr('content')
    if (ogImage) {
      try { images.push(new URL(ogImage, baseUrl).href) } catch {}
    }

    return Array.from(new Set(images))
  }

  private extractVariants($: cheerio.CheerioAPI): ProductVariant[] {
    const variants: ProductVariant[] = []

    // Shopify-style variant selectors
    $('select[name*="option"], [class*="variant-selector"], [class*="swatch"]').each((_, el) => {
      const label = $(el).closest('[class*="option"]').find('label').first().text().trim()
        || $(el).attr('aria-label')
        || 'Option'

      const options: string[] = []
      if ($(el).is('select')) {
        $(el).find('option').each((_, opt) => {
          const text = $(opt).text().trim()
          if (text && text !== 'Select') options.push(text)
        })
      } else {
        $(el).find('input[type="radio"], button, [class*="swatch-item"]').each((_, opt) => {
          const text = $(opt).attr('value') || $(opt).text().trim()
          if (text) options.push(text)
        })
      }

      if (options.length > 0) {
        variants.push({ type: label, options })
      }
    })

    return variants
  }

  private extractBreadcrumbs($: cheerio.CheerioAPI): string[] {
    const crumbs: string[] = []
    $('[class*="breadcrumb"] a, [class*="breadcrumb"] span, nav[aria-label="breadcrumb"] a').each((_, el) => {
      const text = $(el).text().trim()
      if (text) crumbs.push(text)
    })
    return crumbs
  }

  private extractReviews($: cheerio.CheerioAPI, jsonLd: any): { reviewCount: number; averageRating: number | null } {
    // From JSON-LD
    if (jsonLd?.aggregateRating) {
      return {
        reviewCount: parseInt(jsonLd.aggregateRating.reviewCount || '0', 10),
        averageRating: parseFloat(jsonLd.aggregateRating.ratingValue || '0') || null
      }
    }

    // From DOM
    const countText = $('[class*="review-count"], [class*="reviewCount"]').first().text().trim()
    const ratingText = $('[class*="rating-value"], [itemprop="ratingValue"]').first().text().trim()

    return {
      reviewCount: parseInt(countText, 10) || 0,
      averageRating: parseFloat(ratingText) || null
    }
  }

  private extractH1($: cheerio.CheerioAPI): string[] {
    const h1s: string[] = []
    $('h1').each((_, el) => {
      const text = $(el).text().trim()
      if (text) h1s.push(text)
    })
    return h1s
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

  private parsePriceString(str: string): Price | null {
    const match = str.match(/(?:[A-Z]{3,}\s*)?(?:[^\d\s]+\s*)?(\d+(?:[.,]\d+)?)/)
    if (!match) return null

    let valueStr = match[1]
    if (valueStr.includes(',') && valueStr.includes('.')) {
      if (valueStr.indexOf(',') > valueStr.indexOf('.')) {
        valueStr = valueStr.replace(/\./g, '').replace(',', '.')
      } else {
        valueStr = valueStr.replace(/,/g, '')
      }
    } else if (valueStr.includes(',')) {
      if (valueStr.length - valueStr.lastIndexOf(',') === 3) {
        valueStr = valueStr.replace(',', '.')
      } else {
        valueStr = valueStr.replace(/,/g, '')
      }
    }

    const value = parseFloat(valueStr)
    if (isNaN(value)) return null

    let currency = 'USD'
    if (str.includes('€') || str.toUpperCase().includes('EUR')) currency = 'EUR'
    else if (str.includes('£') || str.toUpperCase().includes('GBP')) currency = 'GBP'
    else if (str.includes('₹') || str.toUpperCase().includes('INR')) currency = 'INR'

    return { value, currency, rawText: str }
  }
}
