import { DashboardSection, CSSStyleData } from '../models/types';

/**
 * CSSExtractor Component
 *
 * Uses a live Playwright page to capture computed CSS styles for each
 * DashboardElement within detected sections. This enables CSS-level
 * parity comparison between two domains.
 */
export class CSSExtractor {
  /** CSS properties to capture, grouped by category */
  private static readonly CSS_PROPERTIES: Record<string, string[]> = {
    layout: ['display', 'position', 'width', 'height', 'margin', 'padding'],
    typography: [
      'font-family', 'font-size', 'font-weight', 'color',
      'line-height', 'text-align', 'text-decoration', 'text-transform', 'letter-spacing'
    ],
    visual: [
      'background-color', 'background-image', 'border',
      'border-radius', 'box-shadow', 'opacity'
    ],
    flexbox: ['flex-direction', 'justify-content', 'align-items', 'gap']
  };

  /**
   * Extracts computed CSS styles for all elements in the given sections
   * using the live Playwright page.
   */
  public async extractStyles(page: any, sections: DashboardSection[]): Promise<void> {
    for (const section of sections) {
      for (const element of section.elements) {
        try {
          const selector = this.buildSelector(element, section);
          if (!selector) continue;

          const styles = await this.getComputedStyles(page, selector);
          if (styles) {
            element.cssStyles = styles;
          }
        } catch {
          // Skip elements where CSS extraction fails (element not found, etc.)
        }
      }
    }
  }

  /**
   * Builds a CSS selector to locate the element on the live page.
   */
  private buildSelector(element: any, section: DashboardSection): string | null {
    const sectionSelector = section.selector || '';

    // For headings, use tag name + text content match
    if (element.type === 'heading') {
      const tag = element.label.toLowerCase(); // H1, H2, etc.
      if (sectionSelector) {
        return `${sectionSelector} ${tag}`;
      }
      return tag;
    }

    // For images, use src attribute
    if (element.type === 'image' && element.subValue) {
      // Use partial src match to handle CDN URL differences
      const src = element.subValue;
      try {
        const filename = new URL(src).pathname.split('/').pop();
        if (filename) {
          return `img[src*="${filename}"]`;
        }
      } catch {
        // fall through
      }
    }

    // For buttons, use text content or class
    if (element.type === 'button') {
      const cls = element.attributes?.class;
      if (cls) {
        const firstClass = cls.split(' ').filter(Boolean)[0];
        if (firstClass) return `${sectionSelector} .${firstClass}`.trim();
      }
      return `${sectionSelector} button`.trim();
    }

    // For links, try href match
    if (element.type === 'link' && element.subValue) {
      try {
        const href = new URL(element.subValue).pathname;
        return `a[href*="${href}"]`;
      } catch {
        // fall through
      }
    }

    // For product cards
    if (element.type === 'product-card') {
      const cls = element.attributes?.class;
      if (cls) {
        const firstClass = cls.split(' ').filter(Boolean)[0];
        if (firstClass) return `.${firstClass}`;
      }
    }

    // Fallback: use section selector + element class
    const cls = element.attributes?.class;
    if (cls) {
      const firstClass = cls.split(' ').filter(Boolean)[0];
      if (firstClass) return `${sectionSelector} .${firstClass}`.trim();
    }

    return null;
  }

  /**
   * Gets computed CSS styles for the first element matching the selector.
   */
  private async getComputedStyles(page: any, selector: string): Promise<CSSStyleData | null> {
    const allProps = [
      ...CSSExtractor.CSS_PROPERTIES.layout,
      ...CSSExtractor.CSS_PROPERTIES.typography,
      ...CSSExtractor.CSS_PROPERTIES.visual,
      ...CSSExtractor.CSS_PROPERTIES.flexbox
    ];

    try {
      const styles = await page.evaluate(
        ({ sel, props }: { sel: string; props: string[] }) => {
          const el = document.querySelector(sel);
          if (!el) return null;

          const computed = window.getComputedStyle(el);
          const result: Record<string, string> = {};
          for (const prop of props) {
            result[prop] = computed.getPropertyValue(prop) || '';
          }
          return result;
        },
        { sel: selector, props: allProps }
      );

      if (!styles) return null;

      return {
        display: styles['display'] || '',
        position: styles['position'] || '',
        width: styles['width'] || '',
        height: styles['height'] || '',
        margin: styles['margin'] || '',
        padding: styles['padding'] || '',
        fontFamily: styles['font-family'] || '',
        fontSize: styles['font-size'] || '',
        fontWeight: styles['font-weight'] || '',
        color: styles['color'] || '',
        lineHeight: styles['line-height'] || '',
        textAlign: styles['text-align'] || '',
        textDecoration: styles['text-decoration'] || '',
        textTransform: styles['text-transform'] || '',
        letterSpacing: styles['letter-spacing'] || '',
        backgroundColor: styles['background-color'] || '',
        backgroundImage: styles['background-image'] || '',
        border: styles['border'] || '',
        borderRadius: styles['border-radius'] || '',
        boxShadow: styles['box-shadow'] || '',
        opacity: styles['opacity'] || '',
        flexDirection: styles['flex-direction'] || '',
        justifyContent: styles['justify-content'] || '',
        alignItems: styles['align-items'] || '',
        gap: styles['gap'] || '',
        selector
      };
    } catch {
      return null;
    }
  }
}
