import { Page } from 'playwright'
import { InteractionResult } from '../../models/types'

/**
 * PLP (Product Listing Page) interaction tests.
 * Tests filters, sort, pagination, and product card clicks.
 */
export class PLPInteractions {
  public async run(page: Page): Promise<InteractionResult[]> {
    const results: InteractionResult[] = []

    results.push(...await this.testFilters(page))
    results.push(...await this.testSort(page))
    results.push(...await this.testPagination(page))
    results.push(...await this.testProductCardClick(page))

    return results
  }

  private async testFilters(page: Page): Promise<InteractionResult[]> {
    const results: InteractionResult[] = []

    const filterSelectors = [
      '[class*="filter"] input[type="checkbox"]',
      '[class*="facet"] input[type="checkbox"]',
      '[class*="filter-option"] a',
      '[class*="filter"] button'
    ]

    for (const selector of filterSelectors) {
      const items = await page.$$(selector)
      if (items.length === 0) continue

      try {
        // Get initial product count
        const initialCount = await page.$$('[class*="product-card"], [class*="product-item"]').then(els => els.length)

        await items[0].click({ timeout: 3000 })
        await page.waitForTimeout(2000) // Wait for filter results

        const newCount = await page.$$('[class*="product-card"], [class*="product-item"]').then(els => els.length)

        results.push({
          action: 'click_filter',
          selector,
          pageType: 'plp',
          success: true,
          expectedOutcome: 'Product grid updates with filtered results',
          actualOutcome: `Products: ${initialCount} → ${newCount}`
        })
        break
      } catch (e) {
        results.push({
          action: 'click_filter',
          selector,
          pageType: 'plp',
          success: false,
          expectedOutcome: 'Product grid updates with filtered results',
          actualOutcome: 'Filter interaction failed',
          error: (e as Error).message
        })
      }
    }

    return results
  }

  private async testSort(page: Page): Promise<InteractionResult[]> {
    const results: InteractionResult[] = []

    const sortSelect = await page.$('select[name*="sort"], [class*="sort"] select, [class*="sort-by"] select')
    if (sortSelect) {
      try {
        const options = await page.$$('select[name*="sort"] option, [class*="sort"] select option')
        if (options.length > 1) {
          const value = await options[1].getAttribute('value')
          if (value) {
            await sortSelect.selectOption(value)
            await page.waitForTimeout(2000)

            results.push({
              action: 'select_sort_option',
              selector: 'sort select',
              pageType: 'plp',
              success: true,
              expectedOutcome: 'Product order changes based on sort selection',
              actualOutcome: `Selected sort: ${value}`
            })
          }
        }
      } catch (e) {
        results.push({
          action: 'select_sort_option',
          selector: 'sort select',
          pageType: 'plp',
          success: false,
          expectedOutcome: 'Product order changes based on sort selection',
          actualOutcome: 'Sort interaction failed',
          error: (e as Error).message
        })
      }
    }

    return results
  }

  private async testPagination(page: Page): Promise<InteractionResult[]> {
    const results: InteractionResult[] = []

    // Test numbered pagination
    const nextPage = await page.$('[class*="pagination"] a[rel="next"], [class*="pagination"] a:has-text("Next"), [class*="pagination"] a:has-text("2")')
    if (nextPage) {
      try {
        const isVisible = await nextPage.isVisible()
        results.push({
          action: 'verify_pagination_next',
          selector: 'pagination next link',
          pageType: 'plp',
          success: isVisible,
          expectedOutcome: 'Pagination next button is visible and functional',
          actualOutcome: isVisible ? 'Next page link is visible' : 'Next page link not visible'
        })
      } catch (e) {
        results.push({
          action: 'verify_pagination_next',
          selector: 'pagination next link',
          pageType: 'plp',
          success: false,
          expectedOutcome: 'Pagination next button is visible and functional',
          actualOutcome: 'Pagination check failed',
          error: (e as Error).message
        })
      }
    }

    // Test load more
    const loadMore = await page.$('button:has-text("Load More"), button:has-text("Show More"), [class*="load-more"]')
    if (loadMore) {
      try {
        const isVisible = await loadMore.isVisible()
        results.push({
          action: 'verify_load_more',
          selector: 'load more button',
          pageType: 'plp',
          success: isVisible,
          expectedOutcome: 'Load more button is visible',
          actualOutcome: isVisible ? 'Load more button present' : 'Load more button not visible'
        })
      } catch (e) {
        results.push({
          action: 'verify_load_more',
          selector: 'load more button',
          pageType: 'plp',
          success: false,
          expectedOutcome: 'Load more button is visible',
          actualOutcome: 'Load more check failed',
          error: (e as Error).message
        })
      }
    }

    return results
  }

  private async testProductCardClick(page: Page): Promise<InteractionResult[]> {
    const results: InteractionResult[] = []

    const cardLink = await page.$('[class*="product-card"] a, [class*="product-item"] a')
    if (cardLink) {
      try {
        const href = await cardLink.getAttribute('href')
        const isVisible = await cardLink.isVisible()

        results.push({
          action: 'verify_product_card_link',
          selector: 'product card link',
          pageType: 'plp',
          success: isVisible && !!href,
          expectedOutcome: 'Product card has a valid link to PDP',
          actualOutcome: `Visible: ${isVisible}, href: ${href || 'none'}`
        })
      } catch (e) {
        results.push({
          action: 'verify_product_card_link',
          selector: 'product card link',
          pageType: 'plp',
          success: false,
          expectedOutcome: 'Product card has a valid link to PDP',
          actualOutcome: 'Product card check failed',
          error: (e as Error).message
        })
      }
    }

    return results
  }
}
