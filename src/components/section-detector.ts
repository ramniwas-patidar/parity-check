import * as cheerio from 'cheerio'
import { DashboardSection, DashboardElement, ComponentBoundingBox } from '../models/types'

/**
 * SectionDetector Component
 * 
 * Analyzes HTML content to identify logical sections of a dashboard/homepage
 * and extract structured UI elements for deep parity checking.
 */
export class SectionDetector {
  /**
   * Detects and extracts sections from the provided HTML.
   * 
   * @param html - HTML content of the page
   * @param baseUrl - Base URL for resolving relative links
   * @returns Array of detected DashboardSection objects
   */
  public detect(html: string, baseUrl: string): DashboardSection[] {
    const $ = cheerio.load(html)
    const sections: DashboardSection[] = []

    // 1. Detect Header
    const header = $('header, #header, .header, .headerNav').first()
    if (header.length) {
      sections.push(this.extractSection($, header, 'Header', 1, baseUrl, 'header'))
    }

    // 2. Detect Main Content Sections (Hero, Carousels, etc.)
    // We look for direct children of <main> or the first large container, or fallback to body children
    const mainContainer = $('main, #main, #root, .main-content, #__next').first()
    
    // We want to find substantial blocks
    const potentialBlocks = mainContainer.length > 0 
      ? mainContainer.find('> div, > section, > div > div[class*="wrapper"], > div > div[class*="container"]')
      : $('body > div, body > section')

    let sectionIndex = 1
    potentialBlocks.each((_, block) => {
      const el = $(block)
      
      // Skip small utility elements, scripts, or very tiny wrappers
      if (el.is('script, style, noscript')) return
      if (el.text().trim().length < 5 && el.find('img, svg').length === 0) return
      
      // Skip if it's the header or footer we already caught
      if (el.is('header, footer') || el.hasClass('header') || el.hasClass('footer')) return

      // Try to determine a name from class or ID
      let name = el.attr('id') || el.attr('class')?.split(' ')[0] || `Section ${sectionIndex}`
      // Clean up common class suffixes like scss_...
      name = name.replace(/^scss_/, '').replace(/__.*$/, '').replace(/-wrapper$/, '').replace(/-container$/, '')
      name = name.charAt(0).toUpperCase() + name.slice(1)

      const section = this.extractSection($, el, name, sectionIndex + 1, baseUrl)
      if (section.elements.length > 0) {
        sections.push(section)
        sectionIndex++
      }
    })

    // 3. Detect Footer
    const footer = $('footer, #footer, .footer').first()
    if (footer.length) {
      sections.push(this.extractSection($, footer, 'Footer', sections.length + 1, baseUrl, 'footer'))
    }

    return sections
  }

  /**
   * Extracts detailed data from a specific DOM element as a section.
   * 
   * @private
   */
  private extractSection($: cheerio.CheerioAPI, el: cheerio.Cheerio<any>, name: string, order: number, baseUrl: string, pageRegion: 'header' | 'main' | 'footer' = 'main'): DashboardSection {
    const elements: DashboardElement[] = []
    
    // Extract Headings
    el.find('h1, h2, h3, h4, h5, h6').each((_, h) => {
      const heading = $(h)
      const text = heading.text().trim()
      if (!text) return
      
      const tagName = heading.prop('tagName')
      elements.push({
        type: 'heading',
        label: (tagName ? String(tagName) : 'HEADING').toUpperCase(),
        value: text,
        attributes: { class: heading.attr('class') || '' },
        pageRegion
      })
    })

    // Extract Buttons
    el.find('button, .button, .btn, a[class*="button"], a[class*="btn"]').each((_, b) => {
      const btn = $(b)
      const text = btn.text().trim() || btn.attr('value') || btn.attr('aria-label') || btn.attr('title') || 'Button'
      
      elements.push({
        type: 'button',
        label: 'Button',
        value: text,
        subValue: btn.attr('href') || '',
        attributes: { class: btn.attr('class') || '' },
        pageRegion
      })
    })

    // Extract Links (excluding those already caught as buttons)
    el.find('a').each((_, a) => {
      const link = $(a)
      // Check if this link was already added as a button
      if (link.hasClass('button') || link.hasClass('btn') || link.attr('class')?.includes('button')) return
      
      const href = link.attr('href')
      if (!href) return

      let text = link.text().trim()
      if (!text) {
        // Fallback for image-only or icon-only links
        text = link.attr('aria-label') || link.attr('title') || link.find('img').attr('alt') || href
      }

      elements.push({
        type: 'link',
        label: 'Link',
        value: text,
        subValue: this.resolveUrl(href, baseUrl),
        attributes: { class: link.attr('class') || '' },
        pageRegion
      })
    })

    // Extract Images
    el.find('img').each((_, i) => {
      const img = $(i)
      const src = img.attr('src') || img.attr('data-src')
      if (!src) return

      elements.push({
        type: 'image',
        label: 'Image',
        value: img.attr('alt') || 'No Alt Text',
        subValue: this.resolveUrl(src, baseUrl),
        attributes: {
          class: img.attr('class') || '',
          loading: img.attr('loading') || ''
        },
        pageRegion
      })
    })

    // Extract Product Cards (Heuristic)
    el.find('[class*="product"], [id*="product"]').each((_, p) => {
      const card = $(p)
      const title = card.find('[class*="title"], [class*="name"]').first().text().trim()
      const price = card.find('[class*="price"]').first().text().trim()
      if (!title || !price) return

      elements.push({
        type: 'product-card',
        label: 'Product Card',
        value: title,
        subValue: price,
        attributes: { class: card.attr('class') || '' },
        pageRegion
      })
    })

    return {
      name,
      order,
      elements,
      rawText: el.text().trim().substring(0, 500), // Sample for comparison
      cssClasses: (el.attr('class') || '').split(' ').filter(Boolean),
      selector: this.getSelector(el)
    }
  }



  /**
   * Resolves a relative URL against a base URL.
   * 
   * @private
   */
  private resolveUrl(url: string, baseUrl: string): string {
    try {
      if (url.startsWith('data:')) return url
      return new URL(url, baseUrl).toString()
    } catch {
      return url
    }
  }

  /**
   * Generates a simple CSS selector for an element.
   * 
   * @private
   */
  private getSelector(el: cheerio.Cheerio<any>): string {
    const id = el.attr('id')
    if (id) return `#${id}`

    const tagName = el.prop('tagName')?.toLowerCase() || 'div'
    const classes = (el.attr('class') || '').split(' ').join('.')
    return classes ? `${tagName}.${classes}` : tagName
  }

  /**
   * Extracts bounding boxes for key UI components using a live Playwright page.
   * This enables mapping pixel differences to specific components.
   */
  public async extractBoundingBoxes(page: any): Promise<ComponentBoundingBox[]> {
    const componentSelectors: { name: string; selectors: string[] }[] = [
      { name: 'Header', selectors: ['header', '#header', '.header', '[role="banner"]'] },
      { name: 'Navigation', selectors: ['nav', '#nav', '.navbar', '.navigation', '[role="navigation"]'] },
      { name: 'Hero Section', selectors: ['.hero', '#hero', '[class*="hero"]', '[class*="banner"]', '.banner'] },
      { name: 'Main Content', selectors: ['main', '#main', '[role="main"]', '.main-content'] },
      { name: 'Product Card', selectors: ['[class*="product-card"]', '[class*="productCard"]', '.product-item'] },
      { name: 'Sidebar', selectors: ['aside', '.sidebar', '#sidebar', '[role="complementary"]'] },
      { name: 'Form', selectors: ['form', '.form', '#contact-form', '#search-form'] },
      { name: 'Footer', selectors: ['footer', '#footer', '.footer', '[role="contentinfo"]'] },
    ];

    const boxes: ComponentBoundingBox[] = [];

    for (const comp of componentSelectors) {
      for (const selector of comp.selectors) {
        try {
          const element = await page.$(selector);
          if (element) {
            const box = await element.boundingBox();
            if (box && box.width > 0 && box.height > 0) {
              boxes.push({
                name: comp.name,
                selector,
                x: Math.round(box.x),
                y: Math.round(box.y),
                width: Math.round(box.width),
                height: Math.round(box.height)
              });
              break; // Use first matching selector for this component
            }
          }
        } catch {
          // Selector not found, try next
        }
      }
    }

    // Also extract bounding boxes for major section-level divs
    try {
      const sectionElements = await page.$$('body > div, body > section, main > div, main > section');
      let sectionIndex = 1;
      for (const el of sectionElements) {
        const box = await el.boundingBox();
        if (box && box.width > 50 && box.height > 50) {
          const tagName = await el.evaluate((e: Element) => e.tagName.toLowerCase());
          const className = await el.evaluate((e: Element) => e.className?.toString().split(' ')[0] || '');
          const existingName = className || `${tagName}-section-${sectionIndex}`;

          // Skip if we already have a component covering this area
          const overlaps = boxes.some(b =>
            Math.abs(b.y - Math.round(box.y)) < 20 &&
            Math.abs(b.height - Math.round(box.height)) < 20
          );

          if (!overlaps) {
            boxes.push({
              name: existingName.charAt(0).toUpperCase() + existingName.slice(1),
              selector: className ? `.${className}` : `${tagName}:nth-child(${sectionIndex})`,
              x: Math.round(box.x),
              y: Math.round(box.y),
              width: Math.round(box.width),
              height: Math.round(box.height)
            });
            sectionIndex++;
          }
        }
      }
    } catch {
      // Fallback: section extraction failed
    }

    // Sort by Y position (top to bottom)
    return boxes.sort((a, b) => a.y - b.y);
  }
}
