/**
 * AuthenticationManager Component
 * 
 * Handles authentication for pages behind login walls. Supports three authentication methods:
 * 1. Cookies: Set authentication cookies on browser context
 * 2. Headers: Set custom authentication headers (e.g., Bearer tokens, API keys)
 * 3. Login flow: Automated form submission with credentials
 * 
 * Key features:
 * - Set authentication cookies before page navigation
 * - Set custom authentication headers on all requests
 * - Handle login form submission for credential-based auth
 * - Verify authentication status after login
 * - Maintain session state across multiple page crawls
 * - Handle authentication failures (401/403 status codes)
 * - Implement token refresh mechanism if available
 */

import { Page, BrowserContext } from 'playwright'
import { AuthConfig, LoginCredentials } from '../models/types'

/**
 * AuthenticationManager class for handling page authentication.
 * 
 * Provides methods for setting cookies, headers, handling login flows,
 * and verifying authentication status.
 */
export class AuthenticationManager {
  /**
   * Authenticates a page using the provided authentication configuration.
   * 
   * Applies authentication cookies, headers, or performs login flow based on
   * the provided configuration.
   * 
   * @param page - Playwright page instance
   * @param authConfig - Authentication configuration
   * @throws Error if authentication fails
   */
  async authenticate(page: Page, authConfig: AuthConfig): Promise<void> {
    // Set cookies if provided
    if (authConfig.cookies) {
      await this.setCookies(page, authConfig.cookies)
    }

    // Set headers if provided
    if (authConfig.headers) {
      await this.setHeaders(page, authConfig.headers)
    }

    // Handle login flow if credentials provided
    if (authConfig.loginUrl && authConfig.credentials) {
      await this.handleLoginFlow(page, authConfig.credentials, authConfig.loginUrl)
    }
  }

  /**
   * Sets authentication cookies on the browser context.
   * 
   * Cookies are set on the browser context so they persist across all pages
   * and navigation within that context.
   * 
   * @param page - Playwright page instance
   * @param cookies - Record of cookie name-value pairs
   */
  async setCookies(page: Page, cookies: Record<string, string>): Promise<void> {
    const context = page.context()
    
    // Convert cookies object to Playwright cookie format
    const cookieArray = Object.entries(cookies).map(([name, value]) => ({
      name,
      value,
      domain: '', // Will be set automatically by browser based on current domain
      path: '/'
    }))

    await context.addCookies(cookieArray)
  }

  /**
   * Sets custom authentication headers on all requests.
   * 
   * Headers are set on the page context so they are included in all
   * subsequent HTTP requests made by the page.
   * 
   * @param page - Playwright page instance
   * @param headers - Record of header name-value pairs
   */
  async setHeaders(page: Page, headers: Record<string, string>): Promise<void> {
    await page.setExtraHTTPHeaders(headers)
  }

  /**
   * Handles credential-based authentication via login form submission.
   * 
   * Navigates to the login URL, fills in the username and password fields,
   * submits the form, and waits for navigation to complete.
   * 
   * @param page - Playwright page instance
   * @param credentials - Login credentials and form selectors
   * @param loginUrl - URL of the login page
   * @throws Error if login fails or form elements not found
   */
  async handleLoginFlow(
    page: Page,
    credentials: LoginCredentials,
    loginUrl: string
  ): Promise<void> {
    try {
      // Navigate to login page
      await page.goto(loginUrl, { waitUntil: 'networkidle', timeout: 30000 })

      // Wait for login form to be visible
      await page.waitForSelector(credentials.usernameSelector, { timeout: 10000 })

      // Fill in username
      await page.fill(credentials.usernameSelector, credentials.username)

      // Fill in password
      await page.fill(credentials.passwordSelector, credentials.password)

      // Click submit button and wait for navigation
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle', timeout: 30000 }),
        page.click(credentials.submitSelector)
      ])

      // Verify authentication succeeded
      const isAuth = await this.isAuthenticated(page)
      if (!isAuth) {
        throw new Error('Authentication failed: Login form submitted but authentication verification failed')
      }
    } catch (error) {
      if (error instanceof Error) {
        throw new Error(`Login flow failed: ${error.message}`)
      }
      throw new Error('Login flow failed: Unknown error')
    }
  }

  /**
   * Verifies if the page is currently authenticated.
   * 
   * Checks for common authentication failure indicators:
   * - HTTP status codes 401 (Unauthorized) or 403 (Forbidden)
   * - Presence of login form elements
   * - Redirect to login page
   * 
   * @param page - Playwright page instance
   * @returns True if authenticated, false otherwise
   */
  async isAuthenticated(page: Page): Promise<boolean> {
    try {
      // Check if current URL contains common login paths
      const currentUrl = page.url()
      const loginPaths = ['/login', '/signin', '/auth', '/authenticate']
      const isOnLoginPage = loginPaths.some(path => currentUrl.toLowerCase().includes(path))
      
      if (isOnLoginPage) {
        return false
      }

      // Check for common login form elements
      const hasLoginForm = await page.locator('input[type="password"]').count() > 0
      if (hasLoginForm) {
        return false
      }

      // Check for authentication error messages
      const errorSelectors = [
        'text=/unauthorized/i',
        'text=/access denied/i',
        'text=/forbidden/i',
        'text=/please log in/i',
        'text=/authentication required/i'
      ]

      for (const selector of errorSelectors) {
        const hasError = await page.locator(selector).count() > 0
        if (hasError) {
          return false
        }
      }

      // If no authentication failure indicators found, assume authenticated
      return true
    } catch (error) {
      // If verification fails, assume not authenticated
      console.warn('Authentication verification failed:', error)
      return false
    }
  }

  /**
   * Handles authentication failures by checking response status codes.
   * 
   * Monitors page responses for 401 (Unauthorized) or 403 (Forbidden) status codes
   * and logs authentication failures.
   * 
   * @param page - Playwright page instance
   * @param onAuthFailure - Callback function to execute on authentication failure
   */
  async handleAuthenticationFailures(
    page: Page,
    onAuthFailure: (statusCode: number, url: string) => void
  ): Promise<void> {
    page.on('response', (response) => {
      const statusCode = response.status()
      if (statusCode === 401 || statusCode === 403) {
        const url = response.url()
        console.error(`Authentication failure: ${statusCode} for ${url}`)
        onAuthFailure(statusCode, url)
      }
    })
  }

  /**
   * Attempts to refresh an expired authentication token.
   * 
   * This is a placeholder implementation that can be customized based on
   * the specific token refresh mechanism used by the target application.
   * 
   * Common approaches:
   * - Call a refresh token endpoint with a refresh token
   * - Re-authenticate using stored credentials
   * - Use a refresh token from cookies
   * 
   * @param page - Playwright page instance
   * @param refreshTokenUrl - URL of the token refresh endpoint
   * @param refreshToken - Refresh token to use
   * @returns New authentication token, or null if refresh failed
   */
  async refreshToken(
    page: Page,
    refreshTokenUrl: string,
    refreshToken: string
  ): Promise<string | null> {
    try {
      // Make API call to refresh token endpoint
      const response = await page.request.post(refreshTokenUrl, {
        data: {
          refresh_token: refreshToken
        },
        headers: {
          'Content-Type': 'application/json'
        }
      })

      if (response.ok()) {
        const data = await response.json()
        
        // Extract new token from response (adjust based on API structure)
        const newToken = data.access_token || data.token || data.auth_token
        
        if (newToken) {
          // Update authorization header with new token
          await page.setExtraHTTPHeaders({
            'Authorization': `Bearer ${newToken}`
          })
          
          return newToken
        }
      }

      console.error(`Token refresh failed: ${response.status()} ${response.statusText()}`)
      return null
    } catch (error) {
      console.error('Token refresh error:', error)
      return null
    }
  }

  /**
   * Extracts authentication cookies from the current browser context.
   * 
   * Useful for persisting authentication state across sessions or
   * transferring authentication to other browser contexts.
   * 
   * @param context - Playwright browser context
   * @returns Record of cookie name-value pairs
   */
  async extractAuthCookies(context: BrowserContext): Promise<Record<string, string>> {
    const cookies = await context.cookies()
    
    // Convert cookie array to name-value record
    const authCookies: Record<string, string> = {}
    for (const cookie of cookies) {
      authCookies[cookie.name] = cookie.value
    }
    
    return authCookies
  }

  /**
   * Clears all authentication cookies and headers from the page.
   * 
   * Useful for testing unauthenticated access or switching between
   * different authentication contexts.
   * 
   * @param page - Playwright page instance
   */
  async clearAuthentication(page: Page): Promise<void> {
    const context = page.context()
    
    // Clear all cookies
    await context.clearCookies()
    
    // Reset headers to empty
    await page.setExtraHTTPHeaders({})
  }
}
