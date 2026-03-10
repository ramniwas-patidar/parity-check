import * as cheerio from 'cheerio';
import { PageData, PageType, Price } from '../models/types';
import { SectionDetector } from './section-detector';
import { HomepageExtractor } from './extractors/homepage-extractor';
import { PDPExtractor } from './extractors/pdp-extractor';
import { PLPExtractor } from './extractors/plp-extractor';

export class DataExtractor {
  private sectionDetector = new SectionDetector();
  private homepageExtractor = new HomepageExtractor();
  private pdpExtractor = new PDPExtractor();
  private plpExtractor = new PLPExtractor();

  /**
   * Parse HTML and extract data into a PageData object.
   * Routes to page-type-specific extractors when pageType is provided.
   */
  public extract(html: string, url: string, deepDashboard: boolean = false, pageType?: PageType): PageData {
    if (pageType === 'pdp') {
      return this.pdpExtractor.extract(html, url);
    }
    if (pageType === 'plp') {
      return this.plpExtractor.extract(html, url);
    }
    if (pageType === 'home' && deepDashboard) {
      return this.homepageExtractor.extract(html, url, true);
    }

    const $ = cheerio.load(html);

    const data: PageData = {
      url,
      pageType: pageType || 'home',
      title: this.extractTitle($),
      h1: this.extractH1($),
      price: this.extractPrice($),
      description: this.extractDescription($),
      images: this.extractImages($, url),
      ...this.extractMetaTags($),
      extractedAt: new Date()
    };

    if (deepDashboard) {
      data.sections = this.sectionDetector.detect(html, url);
    }

    return data;
  }

  private extractTitle($: cheerio.CheerioAPI): string {
    return $('title').text().trim() || '';
  }

  private extractH1($: cheerio.CheerioAPI): string[] {
    const h1s: string[] = [];
    $('h1').each((_, el) => {
      const text = $(el).text().trim();
      if (text) h1s.push(text);
    });
    return h1s;
  }

  private extractPrice($: cheerio.CheerioAPI): Price | null {
    // Try multiple common price selectors
    const selectors = [
      '[property="product:price:amount"]',
      '.price',
      '[class*="price"]',
      '#price',
      '[itemprop="price"]'
    ];

    for (const selector of selectors) {
      let rawText = '';
      if (selector.includes('product:price:amount') || selector.includes('itemprop="price"')) {
        rawText = $(selector).attr('content') || $(selector).text();
      } else {
        rawText = $(selector).first().text();
      }

      rawText = rawText.trim();
      if (rawText) {
        const parsed = this.parsePriceString(rawText);
        if (parsed) return parsed;
      }
    }

    return null;
  }

  private parsePriceString(str: string): Price | null {
    // Regex to find a number that might have decimals or commas
    const match = str.match(/(?:[A-Z]{3,}\s*)?(?:[^\d\s]+\s*)?(\d+(?:[.,]\d+)?)/);
    if (!match) return null;

    let valueStr = match[1];
    // Handle European formats like 1.234,56 by finding the last separator
    if (valueStr.includes(',') && valueStr.includes('.')) {
      if (valueStr.indexOf(',') > valueStr.indexOf('.')) {
        // e.g. 1.234,56
        valueStr = valueStr.replace(/\./g, '').replace(',', '.');
      } else {
        // e.g. 1,234.56
        valueStr = valueStr.replace(/,/g, '');
      }
    } else if (valueStr.includes(',')) {
      // e.g. 10,99 or 1,234
      // Determine if comma is a decimal separator or thousand separator based on position.
      // Usually decimal if 2 digits after. Let's just strip it if not the last 3 chars.
      if (valueStr.length - valueStr.lastIndexOf(',') === 3) {
        valueStr = valueStr.replace(',', '.');
      } else {
        valueStr = valueStr.replace(/,/g, '');
      }
    }

    const value = parseFloat(valueStr);
    if (isNaN(value)) return null;

    // Try to guess currency symbol
    let currency = 'USD';
    const upperStr = str.toUpperCase();
    if (upperStr.includes('€') || upperStr.includes('EUR')) currency = 'EUR';
    else if (upperStr.includes('£') || upperStr.includes('GBP')) currency = 'GBP';
    else if (upperStr.includes('CAD')) currency = 'CAD';
    else if (upperStr.includes('AUD')) currency = 'AUD';
    // Fallback to USD or the original symbol if needed, but let's stick to simple handling

    return { value, currency, rawText: str };
  }

  private extractDescription($: cheerio.CheerioAPI): string {
    return $('meta[name="description"]').attr('content')?.trim() 
      || $('meta[property="og:description"]').attr('content')?.trim()
      || '';
  }

  private extractImages($: cheerio.CheerioAPI, baseUrl: string): string[] {
    const images: string[] = [];
    $('img').each((_, el) => {
      const src = $(el).attr('src') || $(el).attr('data-src');
      if (src) {
        try {
          const absoluteUrl = new URL(src, baseUrl).href;
          images.push(absoluteUrl);
        } catch {
          // ignore invalid URLs that can't be resolved with the baseUrl
        }
      }
    });

    // Extract Open Graph image as well
    const ogImage = $('meta[property="og:image"]').attr('content');
    if (ogImage) {
      try {
        images.push(new URL(ogImage, baseUrl).href);
      } catch {
        // ignore
      }
    }
    
    // remove duplicates
    return Array.from(new Set(images));
  }

  private extractMetaTags($: cheerio.CheerioAPI): { metaTitle: string, metaDescription: string } {
    const metaTitle = $('meta[property="og:title"]').attr('content')?.trim()
      || $('meta[name="twitter:title"]').attr('content')?.trim()
      || $('title').text().trim()
      || '';

    const metaDescription = $('meta[property="og:description"]').attr('content')?.trim()
      || $('meta[name="twitter:description"]').attr('content')?.trim()
      || $('meta[name="description"]').attr('content')?.trim()
      || '';

    return { metaTitle, metaDescription };
  }
}
