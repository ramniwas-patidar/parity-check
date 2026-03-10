import { Page } from 'playwright'
import { InteractionResult } from '../../models/types'

/**
 * Homepage interaction tests.
 * Tests navigation, hero carousel, and CTA buttons.
 */
export class HomeInteractions {
  public async run(page: Page): Promise<InteractionResult[]> {
    const results: InteractionResult[] = []

    results.push(...await this.testNavigation(page))
    results.push(...await this.testHeroCarousel(page))
    results.push(...await this.testCTAButtons(page))

    return results
  }

  private async testNavigation(page: Page): Promise<InteractionResult[]> {
    const results: InteractionResult[] = []

    const navItems = await page.$$('nav a, header a, .nav a, .menu a')
    const maxItems = Math.min(navItems.length, 5) // Test first 5 nav items

    for (let i = 0; i < maxItems; i++) {
      const item = navItems[i]
      const text = await item.textContent() || `Nav item ${i + 1}`

      try {
        // Check if hovering reveals a dropdown
        await item.hover({ timeout: 3000 })
        await page.waitForTimeout(500)

        const dropdown = await page.$('.dropdown:visible, [class*="submenu"]:visible, [class*="dropdown-menu"]:visible')
        const hasDropdown = dropdown !== null

        results.push({
          action: 'hover_nav_item',
          selector: `nav item: "${text.trim()}"`,
          pageType: 'home',
          success: true,
          expectedOutcome: 'Nav item is hoverable',
          actualOutcome: hasDropdown ? 'Dropdown appeared' : 'No dropdown (may be direct link)',
        })
      } catch (e) {
        results.push({
          action: 'hover_nav_item',
          selector: `nav item: "${text.trim()}"`,
          pageType: 'home',
          success: false,
          expectedOutcome: 'Nav item is hoverable',
          actualOutcome: 'Hover failed',
          error: (e as Error).message
        })
      }
    }

    return results
  }

  private async testHeroCarousel(page: Page): Promise<InteractionResult[]> {
    const results: InteractionResult[] = []

    const carouselSelectors = [
      '[class*="carousel"] [class*="next"]',
      '[class*="slider"] [class*="next"]',
      '[class*="swiper"] .swiper-button-next',
      'button[aria-label*="next" i]',
      'button[aria-label*="Next" i]'
    ]

    for (const selector of carouselSelectors) {
      const nextBtn = await page.$(selector)
      if (nextBtn) {
        try {
          await nextBtn.click({ timeout: 3000 })
          await page.waitForTimeout(1000)

          results.push({
            action: 'click_carousel_next',
            selector,
            pageType: 'home',
            success: true,
            expectedOutcome: 'Carousel advances to next slide',
            actualOutcome: 'Click succeeded'
          })
        } catch (e) {
          results.push({
            action: 'click_carousel_next',
            selector,
            pageType: 'home',
            success: false,
            expectedOutcome: 'Carousel advances to next slide',
            actualOutcome: 'Click failed',
            error: (e as Error).message
          })
        }
        break // Only test the first carousel found
      }
    }

    return results
  }

  private async testCTAButtons(page: Page): Promise<InteractionResult[]> {
    const results: InteractionResult[] = []

    const ctaSelectors = [
      'a[class*="cta"]',
      'button[class*="cta"]',
      'a[class*="hero"] button',
      '[class*="hero"] a[class*="btn"]',
      '[class*="banner"] a[class*="btn"]'
    ]

    for (const selector of ctaSelectors) {
      const btn = await page.$(selector)
      if (btn) {
        const text = await btn.textContent() || 'CTA Button'
        const isVisible = await btn.isVisible()

        results.push({
          action: 'verify_cta_visible',
          selector,
          pageType: 'home',
          success: isVisible,
          expectedOutcome: 'CTA button is visible',
          actualOutcome: isVisible ? `Visible: "${text.trim()}"` : 'Not visible'
        })
      }
    }

    return results
  }
}
