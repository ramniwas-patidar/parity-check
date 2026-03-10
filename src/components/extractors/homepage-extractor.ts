import * as cheerio from 'cheerio'
import { PageData } from '../../models/types'
import { SectionDetector } from '../section-detector'

/**
 * HomepageExtractor
 *
 * Extracts structured data from homepage/landing pages.
 * Delegates section detection to the existing SectionDetector for deep mode.
 */
export class HomepageExtractor {
  private sectionDetector = new SectionDetector()

  public extract(html: string, url: string, deep: boolean): PageData {
    const $ = cheerio.load(html)

    const data: PageData = {
      url,
      pageType: 'home',
      title: $('title').text().trim() || '',
      h1: this.extractAllH1($),
      price: null,
      description: this.extractDescription($),
      images: this.extractImages($, url),
      ...this.extractMetaTags($),
      extractedAt: new Date()
    }

    if (deep) {
      data.sections = this.sectionDetector.detect(html, url)
    }

    return data
  }

  private extractAllH1($: cheerio.CheerioAPI): string[] {
    const h1s: string[] = []
    $('h1').each((_, el) => {
      const text = $(el).text().trim()
      if (text) h1s.push(text)
    })
    return h1s
  }

  private extractDescription($: cheerio.CheerioAPI): string {
    return $('meta[name="description"]').attr('content')?.trim()
      || $('meta[property="og:description"]').attr('content')?.trim()
      || ''
  }

  private extractImages($: cheerio.CheerioAPI, baseUrl: string): string[] {
    const images: string[] = []
    $('img').each((_, el) => {
      const src = $(el).attr('src') || $(el).attr('data-src')
      if (src) {
        try { images.push(new URL(src, baseUrl).href) } catch {}
      }
    })
    const ogImage = $('meta[property="og:image"]').attr('content')
    if (ogImage) {
      try { images.push(new URL(ogImage, baseUrl).href) } catch {}
    }
    return Array.from(new Set(images))
  }

  private extractMetaTags($: cheerio.CheerioAPI): { metaTitle: string; metaDescription: string } {
    const metaTitle = $('meta[property="og:title"]').attr('content')?.trim()
      || $('meta[name="twitter:title"]').attr('content')?.trim()
      || $('title').text().trim()
      || ''
    const metaDescription = $('meta[property="og:description"]').attr('content')?.trim()
      || $('meta[name="twitter:description"]').attr('content')?.trim()
      || $('meta[name="description"]').attr('content')?.trim()
      || ''
    return { metaTitle, metaDescription }
  }
}
