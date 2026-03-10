/**
 * Unit tests for AuthenticationManager component
 * 
 * Tests authentication methods including cookie setting, header setting,
 * login flow handling, and authentication verification.
 */

import { AuthenticationManager } from '../src/components/auth-manager.js'
import { AuthConfig, LoginCredentials } from '../src/models/types.js'

// Mock Playwright types
interface MockPage {
  context: () => MockBrowserContext
  setExtraHTTPHeaders: (headers: Record<string, string>) => Promise<void>
  goto: (url: string, options?: any) => Promise<void>
  waitForSelector: (selector: string, options?: any) => Promise<void>
  fill: (selector: string, value: string) => Promise<void>
  click: (selector: string) => Promise<void>
  waitForNavigation: (options?: any) => Promise<void>
  url: () => string
  locator: (selector: string) => MockLocator
  on: (event: string, handler: (response: any) => void) => void
  request: {
    post: (url: string, options?: any) => Promise<MockResponse>
  }
}

interface MockBrowserContext {
  addCookies: (cookies: any[]) => Promise<void>
  cookies: () => Promise<any[]>
  clearCookies: () => Promise<void>
}

interface MockLocator {
  count: () => Promise<number>
}

interface MockResponse {
  ok: () => boolean
  status: () => number
  statusText: () => string
  json: () => Promise<any>
}

describe('AuthenticationManager', () => {
  let authManager: AuthenticationManager
  let mockPage: MockPage
  let mockContext: MockBrowserContext

  beforeEach(() => {
    authManager = new AuthenticationManager()

    // Create mock browser context
    mockContext = {
      addCookies: jest.fn().mockResolvedValue(undefined),
      cookies: jest.fn().mockResolvedValue([]),
      clearCookies: jest.fn().mockResolvedValue(undefined)
    }

    // Create mock page
    mockPage = {
      context: jest.fn().mockReturnValue(mockContext),
      setExtraHTTPHeaders: jest.fn().mockResolvedValue(undefined),
      goto: jest.fn().mockResolvedValue(undefined),
      waitForSelector: jest.fn().mockResolvedValue(undefined),
      fill: jest.fn().mockResolvedValue(undefined),
      click: jest.fn().mockResolvedValue(undefined),
      waitForNavigation: jest.fn().mockResolvedValue(undefined),
      url: jest.fn().mockReturnValue('https://domain.com/dashboard'),
      locator: jest.fn().mockReturnValue({
        count: jest.fn().mockResolvedValue(0)
      }),
      on: jest.fn(),
      request: {
        post: jest.fn().mockResolvedValue({
          ok: () => true,
          status: () => 200,
          statusText: () => 'OK',
          json: async () => ({ access_token: 'new-token-123' })
        })
      }
    }
  })

  describe('setCookies', () => {
    it('should set authentication cookies on browser context', async () => {
      const cookies = {
        session_id: 'abc123',
        auth_token: 'xyz789'
      }

      await authManager.setCookies(mockPage as any, cookies)

      expect(mockContext.addCookies).toHaveBeenCalledWith([
        { name: 'session_id', value: 'abc123', domain: '', path: '/' },
        { name: 'auth_token', value: 'xyz789', domain: '', path: '/' }
      ])
    })

    it('should handle empty cookies object', async () => {
      await authManager.setCookies(mockPage as any, {})

      expect(mockContext.addCookies).toHaveBeenCalledWith([])
    })
  })

  describe('setHeaders', () => {
    it('should set authentication headers on page', async () => {
      const headers = {
        'Authorization': 'Bearer token123',
        'X-API-Key': 'api-key-456'
      }

      await authManager.setHeaders(mockPage as any, headers)

      expect(mockPage.setExtraHTTPHeaders).toHaveBeenCalledWith(headers)
    })

    it('should handle empty headers object', async () => {
      await authManager.setHeaders(mockPage as any, {})

      expect(mockPage.setExtraHTTPHeaders).toHaveBeenCalledWith({})
    })
  })

  describe('handleLoginFlow', () => {
    it('should successfully complete login flow with valid credentials', async () => {
      const credentials: LoginCredentials = {
        username: 'user@example.com',
        password: 'password123',
        usernameSelector: '#username',
        passwordSelector: '#password',
        submitSelector: 'button[type="submit"]'
      }

      const loginUrl = 'https://domain.com/login'

      await authManager.handleLoginFlow(mockPage as any, credentials, loginUrl)

      expect(mockPage.goto).toHaveBeenCalledWith(loginUrl, expect.any(Object))
      expect(mockPage.waitForSelector).toHaveBeenCalledWith('#username', expect.any(Object))
      expect(mockPage.fill).toHaveBeenCalledWith('#username', 'user@example.com')
      expect(mockPage.fill).toHaveBeenCalledWith('#password', 'password123')
      expect(mockPage.click).toHaveBeenCalledWith('button[type="submit"]')
    })

    it('should throw error if login form elements not found', async () => {
      mockPage.waitForSelector = jest.fn().mockRejectedValue(new Error('Selector not found'))

      const credentials: LoginCredentials = {
        username: 'user@example.com',
        password: 'password123',
        usernameSelector: '#username',
        passwordSelector: '#password',
        submitSelector: 'button[type="submit"]'
      }

      await expect(
        authManager.handleLoginFlow(mockPage as any, credentials, 'https://domain.com/login')
      ).rejects.toThrow('Login flow failed')
    })
  })

  describe('isAuthenticated', () => {
    it('should return true when not on login page and no login form present', async () => {
      mockPage.url = jest.fn().mockReturnValue('https://domain.com/dashboard')
      mockPage.locator = jest.fn().mockReturnValue({
        count: jest.fn().mockResolvedValue(0)
      })

      const result = await authManager.isAuthenticated(mockPage as any)

      expect(result).toBe(true)
    })

    it('should return false when on login page', async () => {
      mockPage.url = jest.fn().mockReturnValue('https://domain.com/login')

      const result = await authManager.isAuthenticated(mockPage as any)

      expect(result).toBe(false)
    })

    it('should return false when login form is present', async () => {
      mockPage.url = jest.fn().mockReturnValue('https://domain.com/dashboard')
      mockPage.locator = jest.fn().mockReturnValue({
        count: jest.fn().mockResolvedValue(1)
      })

      const result = await authManager.isAuthenticated(mockPage as any)

      expect(result).toBe(false)
    })

    it('should return false on verification error', async () => {
      mockPage.url = jest.fn().mockImplementation(() => {
        throw new Error('Page error')
      })

      const result = await authManager.isAuthenticated(mockPage as any)

      expect(result).toBe(false)
    })
  })

  describe('authenticate', () => {
    it('should apply cookies when provided', async () => {
      const authConfig: AuthConfig = {
        cookies: { session_id: 'abc123' }
      }

      await authManager.authenticate(mockPage as any, authConfig)

      expect(mockContext.addCookies).toHaveBeenCalled()
    })

    it('should apply headers when provided', async () => {
      const authConfig: AuthConfig = {
        headers: { 'Authorization': 'Bearer token123' }
      }

      await authManager.authenticate(mockPage as any, authConfig)

      expect(mockPage.setExtraHTTPHeaders).toHaveBeenCalled()
    })

    it('should handle login flow when credentials provided', async () => {
      const authConfig: AuthConfig = {
        loginUrl: 'https://domain.com/login',
        credentials: {
          username: 'user@example.com',
          password: 'password123',
          usernameSelector: '#username',
          passwordSelector: '#password',
          submitSelector: 'button[type="submit"]'
        }
      }

      await authManager.authenticate(mockPage as any, authConfig)

      expect(mockPage.goto).toHaveBeenCalled()
      expect(mockPage.fill).toHaveBeenCalledTimes(2)
    })
  })

  describe('refreshToken', () => {
    it('should successfully refresh token and update headers', async () => {
      const refreshTokenUrl = 'https://domain.com/api/refresh'
      const refreshToken = 'refresh-token-123'

      const newToken = await authManager.refreshToken(
        mockPage as any,
        refreshTokenUrl,
        refreshToken
      )

      expect(newToken).toBe('new-token-123')
      expect(mockPage.setExtraHTTPHeaders).toHaveBeenCalledWith({
        'Authorization': 'Bearer new-token-123'
      })
    })

    it('should return null if refresh fails', async () => {
      mockPage.request.post = jest.fn().mockResolvedValue({
        ok: () => false,
        status: () => 401,
        statusText: () => 'Unauthorized',
        json: async () => ({})
      })

      const newToken = await authManager.refreshToken(
        mockPage as any,
        'https://domain.com/api/refresh',
        'refresh-token-123'
      )

      expect(newToken).toBeNull()
    })
  })

  describe('extractAuthCookies', () => {
    it('should extract cookies from browser context', async () => {
      mockContext.cookies = jest.fn().mockResolvedValue([
        { name: 'session_id', value: 'abc123' },
        { name: 'auth_token', value: 'xyz789' }
      ])

      const cookies = await authManager.extractAuthCookies(mockContext as any)

      expect(cookies).toEqual({
        session_id: 'abc123',
        auth_token: 'xyz789'
      })
    })

    it('should return empty object when no cookies present', async () => {
      mockContext.cookies = jest.fn().mockResolvedValue([])

      const cookies = await authManager.extractAuthCookies(mockContext as any)

      expect(cookies).toEqual({})
    })
  })

  describe('clearAuthentication', () => {
    it('should clear cookies and headers', async () => {
      await authManager.clearAuthentication(mockPage as any)

      expect(mockContext.clearCookies).toHaveBeenCalled()
      expect(mockPage.setExtraHTTPHeaders).toHaveBeenCalledWith({})
    })
  })
})
