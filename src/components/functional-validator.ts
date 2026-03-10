import { Page } from 'playwright'
import { DashboardSection, DashboardElement, PageType, InteractionResult } from '../models/types'
import { HomeInteractions } from './interaction-tests/home-interactions'
import { PDPInteractions } from './interaction-tests/pdp-interactions'
import { PLPInteractions } from './interaction-tests/plp-interactions'

/**
 * FunctionalValidator Component
 * 
 * Performs live functional checks on page elements using a Playwright Page instance.
 * Verifies links, buttons, and form presence/behavior on the dashboard.
 */
export class FunctionalValidator {
  /**
   * Validates elements within the provided sections using a live browser page.
   * 
   * @param page - Active Playwright page
   * @param sections - Detected sections with elements to validate
   * @returns Promise resolving to updated sections with validation results
   */
  public async validate(page: Page, sections: DashboardSection[]): Promise<DashboardSection[]> {
    for (const section of sections) {
      for (const element of section.elements) {
        try {
          if (element.type === 'link' || element.type === 'button') {
            await this.validateLinkOrButton(page, element)
          } else if (element.type === 'form') {
            await this.validateForm(page, element)
          } else if (element.type === 'carousel') {
            await this.validateCarousel(page, element)
          }
        } catch (e) {
          console.error(`Error validating element ${element.label} in ${section.name}:`, (e as Error).message)
          element.technicalStatus = 'Broken'
        }
      }
    }
    return sections
  }

  /**
   * Runs page-type-specific interaction tests on a live page.
   */
  public async runInteractions(page: Page, pageType: PageType): Promise<InteractionResult[]> {
    switch (pageType) {
      case 'home':
        return new HomeInteractions().run(page)
      case 'pdp':
        return new PDPInteractions().run(page)
      case 'plp':
        return new PLPInteractions().run(page)
      default:
        return []
    }
  }

  /**
   * Validates a link or button by checking its destination and reachability.
   * 
   * @private
   */
  private async validateLinkOrButton(page: Page, element: DashboardElement): Promise<void> {
    const url = element.subValue
    if (!url || url.startsWith('javascript:') || url === '#') {
      element.technicalStatus = 'Working' // Anchor or JS button
      return
    }

    try {
      const response = await page.request.head(url, { failOnStatusCode: false })
      if (response && response.status() < 400) {
        element.technicalStatus = 'Working'
      } else {
        // Fallback to GET if HEAD fails
        const getResponse = await page.request.get(url, { failOnStatusCode: false })
        element.technicalStatus = (getResponse && getResponse.status() < 400) ? 'Working' : 'Broken'
      }
    } catch {
      element.technicalStatus = 'Broken'
    }
  }

  /**
   * Validates form presence and basic attributes.
   * 
   * @private
   */
  private async validateForm(page: Page, element: DashboardElement): Promise<void> {
    // Check if the form is actually visible and interactive
    const isVisible = await page.isVisible(element.attributes.id ? `#${element.attributes.id}` : `.${element.attributes.class.split(' ')[0]}`)
    element.technicalStatus = isVisible ? 'Working' : 'Broken'
  }

  /**
   * Validates carousel structure and slide count.
   * 
   * @private
   */
  private async validateCarousel(page: Page, element: DashboardElement): Promise<void> {
    // Basic check for carousel markers or navigation dots
    const selector = element.attributes.class ? `.${element.attributes.class.split(' ')[0]}` : 'div'
    const slideCount = await page.$$eval(`${selector} [class*="slide"], ${selector} [class*="item"]`, els => els.length)
    
    element.technicalStatus = slideCount > 0 ? 'Working' : 'Broken'
  }
}
