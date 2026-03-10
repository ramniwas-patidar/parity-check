import { Page } from 'playwright'
import { InteractionResult } from '../../models/types'

/**
 * PDP (Product Detail Page) interaction tests.
 * Tests image gallery, variant selection, add-to-cart, quantity, and accordions.
 */
export class PDPInteractions {
  public async run(page: Page): Promise<InteractionResult[]> {
    const results: InteractionResult[] = []

    results.push(...await this.testImageGallery(page))
    results.push(...await this.testVariantSelector(page))
    results.push(...await this.testAddToCart(page))
    results.push(...await this.testQuantitySelector(page))
    results.push(...await this.testAccordions(page))

    return results
  }

  private async testImageGallery(page: Page): Promise<InteractionResult[]> {
    const results: InteractionResult[] = []

    const thumbnails = await page.$$('[class*="thumbnail"] img, [class*="gallery"] img, [class*="product-image"] img')
    if (thumbnails.length > 1) {
      try {
        // Click second thumbnail
        await thumbnails[1].click({ timeout: 3000 })
        await page.waitForTimeout(500)

        results.push({
          action: 'click_image_thumbnail',
          selector: 'thumbnail[1]',
          pageType: 'pdp',
          success: true,
          expectedOutcome: 'Main image updates to selected thumbnail',
          actualOutcome: 'Thumbnail click succeeded'
        })
      } catch (e) {
        results.push({
          action: 'click_image_thumbnail',
          selector: 'thumbnail[1]',
          pageType: 'pdp',
          success: false,
          expectedOutcome: 'Main image updates to selected thumbnail',
          actualOutcome: 'Thumbnail click failed',
          error: (e as Error).message
        })
      }
    }

    return results
  }

  private async testVariantSelector(page: Page): Promise<InteractionResult[]> {
    const results: InteractionResult[] = []

    // Test size/color variant selectors
    const variantSelectors = [
      'select[name*="option"]',
      '[class*="variant"] select',
      '[class*="swatch"] button',
      '[class*="size-selector"] button',
      '[class*="color-selector"] button'
    ]

    for (const selector of variantSelectors) {
      const elements = await page.$$(selector)
      if (elements.length === 0) continue

      try {
        if (selector.includes('select')) {
          // For select dropdowns, pick the second option
          const options = await page.$$(`${selector} option`)
          if (options.length > 1) {
            const value = await options[1].getAttribute('value')
            if (value) {
              await page.selectOption(selector, value)
              await page.waitForTimeout(500)

              results.push({
                action: 'select_variant',
                selector,
                pageType: 'pdp',
                success: true,
                expectedOutcome: 'Variant selection updates product state',
                actualOutcome: `Selected variant option: ${value}`
              })
            }
          }
        } else {
          // For button-style selectors, click the second one
          if (elements.length > 1) {
            await elements[1].click({ timeout: 3000 })
            await page.waitForTimeout(500)

            results.push({
              action: 'click_variant',
              selector,
              pageType: 'pdp',
              success: true,
              expectedOutcome: 'Variant selection updates product state',
              actualOutcome: 'Variant click succeeded'
            })
          }
        }
        break // Only test first variant type found
      } catch (e) {
        results.push({
          action: 'select_variant',
          selector,
          pageType: 'pdp',
          success: false,
          expectedOutcome: 'Variant selection updates product state',
          actualOutcome: 'Variant interaction failed',
          error: (e as Error).message
        })
      }
    }

    return results
  }

  private async testAddToCart(page: Page): Promise<InteractionResult[]> {
    const results: InteractionResult[] = []

    const atcSelectors = [
      'button[name="add"]',
      '[class*="add-to-cart"]',
      '[class*="addToCart"]',
      '[id*="add-to-cart"]',
      'form[action*="/cart/add"] button[type="submit"]'
    ]

    for (const selector of atcSelectors) {
      const btn = await page.$(selector)
      if (!btn) continue

      const isVisible = await btn.isVisible()
      const isEnabled = await btn.isEnabled()
      const text = await btn.textContent() || ''

      results.push({
        action: 'verify_add_to_cart',
        selector,
        pageType: 'pdp',
        success: isVisible && isEnabled,
        expectedOutcome: 'Add to cart button is visible and enabled',
        actualOutcome: `Visible: ${isVisible}, Enabled: ${isEnabled}, Text: "${text.trim()}"`
      })
      break
    }

    return results
  }

  private async testQuantitySelector(page: Page): Promise<InteractionResult[]> {
    const results: InteractionResult[] = []

    const qtyInput = await page.$('input[name="quantity"], [class*="quantity"] input')
    if (qtyInput) {
      try {
        const currentValue = await qtyInput.inputValue()

        // Try increment button
        const incrementBtn = await page.$('[class*="quantity"] button:last-child, [class*="qty-plus"], button[aria-label*="Increase"]')
        if (incrementBtn) {
          await incrementBtn.click({ timeout: 3000 })
          await page.waitForTimeout(300)
          const newValue = await qtyInput.inputValue()

          results.push({
            action: 'click_quantity_increment',
            selector: 'quantity increment button',
            pageType: 'pdp',
            success: newValue !== currentValue,
            expectedOutcome: 'Quantity value increases',
            actualOutcome: `Value changed from ${currentValue} to ${newValue}`
          })
        }
      } catch (e) {
        results.push({
          action: 'click_quantity_increment',
          selector: 'quantity increment button',
          pageType: 'pdp',
          success: false,
          expectedOutcome: 'Quantity value increases',
          actualOutcome: 'Quantity interaction failed',
          error: (e as Error).message
        })
      }
    }

    return results
  }

  private async testAccordions(page: Page): Promise<InteractionResult[]> {
    const results: InteractionResult[] = []

    const accordionSelectors = [
      '[class*="accordion"] button',
      '[class*="accordion"] summary',
      'details summary',
      '[class*="tab-header"]',
      '[class*="collapsible"] button'
    ]

    for (const selector of accordionSelectors) {
      const items = await page.$$(selector)
      if (items.length === 0) continue

      try {
        await items[0].click({ timeout: 3000 })
        await page.waitForTimeout(500)

        results.push({
          action: 'click_accordion',
          selector,
          pageType: 'pdp',
          success: true,
          expectedOutcome: 'Accordion content toggles open/closed',
          actualOutcome: 'Accordion click succeeded'
        })
        break
      } catch (e) {
        results.push({
          action: 'click_accordion',
          selector,
          pageType: 'pdp',
          success: false,
          expectedOutcome: 'Accordion content toggles open/closed',
          actualOutcome: 'Accordion click failed',
          error: (e as Error).message
        })
      }
    }

    return results
  }
}
