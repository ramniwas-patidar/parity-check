/**
 * Unit tests for URLCollector component
 * 
 * Tests URL collection from sitemap and list sources, validation,
 * filtering, security checks, and retry logic.
 */

import { URLCollector } from '../src/components/url-collector.js'
import { URLSource } from '../src/models/types.js'

// Mock fetch globally
global.fetch = jest.fn()

describe('URLCollector', () => {
  let collector: URLCollector

  beforeEach(() => {
    collector = new URLCollector()
    jest.clearAllMocks()
  })

  describe('fetchFromSitemap', () => {
    it('should fetch and parse sitemap successfully', async () => {
      const mockSitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://domain.com/page1</loc>
  </url>
  <url>
    <loc>https://domain.com/page2</loc>
  </url>
  <url>
    <loc>https://domain.com/page3</loc>
  </url>
</urlset>`

      ;(global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => mockSitemapXml
      })

      const urls = await collector.fetchFromSitemap('https://domain.com/sitemap.xml')

      expect(urls).toEqual([
        'https://domain.com/page1',
        'https://domain.com/page2',
        'https://domain.com/page3'
      ])
      expect(global.fetch).toHaveBeenCalledTimes(1)
      expect(global.fetch).toHaveBeenCalledWith('https://domain.com/sitemap.xml')
    })

    it('should filter URLs based on exclusion patterns', async () => {
      const mockSitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://domain.com/products/item1</loc>
  </url>
  <url>
    <loc>https://domain.com/admin/users</loc>
  </url>
  <url>
    <loc>https://domain.com/api/data</loc>
  </url>
  <url>
    <loc>https://domain.com/about</loc>
  </url>
</urlset>`

      ;(global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => mockSitemapXml
      })

      const collectorWithExclusions = new URLCollector(['/admin/*', '/api/*'])
      const urls = await collectorWithExclusions.fetchFromSitemap(
        'https://domain.com/sitemap.xml'
      )

      expect(urls).toEqual([
        'https://domain.com/products/item1',
        'https://domain.com/about'
      ])
    })

    it('should retry on fetch failure with exponential backoff', async () => {
      ;(global.fetch as jest.Mock)
        .mockRejectedValueOnce(new Error('Network error'))
        .mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://domain.com/page1</loc>
  </url>
</urlset>`
        })

      const urls = await collector.fetchFromSitemap('https://domain.com/sitemap.xml')

      expect(urls).toEqual(['https://domain.com/page1'])
      expect(global.fetch).toHaveBeenCalledTimes(3)
    })

    it('should throw error after 3 failed attempts', async () => {
      ;(global.fetch as jest.Mock).mockRejectedValue(new Error('Network error'))

      await expect(
        collector.fetchFromSitemap('https://domain.com/sitemap.xml')
      ).rejects.toThrow(/Failed to fetch sitemap after 3 attempts/)
    })

    it('should throw error on HTTP error status', async () => {
      ;(global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found'
      })

      await expect(
        collector.fetchFromSitemap('https://domain.com/sitemap.xml')
      ).rejects.toThrow(/Failed to fetch sitemap after 3 attempts/)
    })

    it('should handle empty sitemap', async () => {
      const mockSitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
</urlset>`

      ;(global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => mockSitemapXml
      })

      const urls = await collector.fetchFromSitemap('https://domain.com/sitemap.xml')

      expect(urls).toEqual([])
    })

    it('should ignore empty loc elements', async () => {
      const mockSitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://domain.com/page1</loc>
  </url>
  <url>
    <loc></loc>
  </url>
  <url>
    <loc>   </loc>
  </url>
  <url>
    <loc>https://domain.com/page2</loc>
  </url>
</urlset>`

      ;(global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => mockSitemapXml
      })

      const urls = await collector.fetchFromSitemap('https://domain.com/sitemap.xml')

      expect(urls).toEqual(['https://domain.com/page1', 'https://domain.com/page2'])
    })
  })

  describe('fetchFromList', () => {
    it('should validate and return URL list', async () => {
      const urlList = [
        'https://domain.com/page1',
        'https://domain.com/page2',
        'https://domain.com/page3'
      ]

      const urls = await collector.fetchFromList(urlList)

      expect(urls).toEqual(urlList)
    })

    it('should filter URLs based on exclusion patterns', async () => {
      const urlList = [
        'https://domain.com/products/item1',
        'https://domain.com/admin/users',
        'https://domain.com/api/data',
        'https://domain.com/about'
      ]

      const collectorWithExclusions = new URLCollector(['/admin/*', '/api/*'])
      const urls = await collectorWithExclusions.fetchFromList(urlList)

      expect(urls).toEqual([
        'https://domain.com/products/item1',
        'https://domain.com/about'
      ])
    })

    it('should throw error for invalid URLs', async () => {
      const urlList = ['https://domain.com/page1', 'not-a-valid-url', 'https://domain.com/page2']

      await expect(collector.fetchFromList(urlList)).rejects.toThrow(
        'URL list contains invalid URLs'
      )
    })

    it('should handle empty list', async () => {
      const urls = await collector.fetchFromList([])
      expect(urls).toEqual([])
    })
  })

  describe('validateUrls', () => {
    it('should validate correct HTTP/HTTPS URLs', () => {
      const urls = [
        'https://domain.com/page1',
        'http://domain.com/page2',
        'https://store.domain.com/products/item'
      ]

      expect(collector.validateUrls(urls)).toBe(true)
    })

    it('should reject file:// protocol', () => {
      const urls = ['file:///etc/passwd']

      expect(collector.validateUrls(urls)).toBe(false)
    })

    it('should reject localhost URLs', () => {
      const urls = [
        'http://localhost/page',
        'http://127.0.0.1/page',
        'http://[::1]/page'
      ]

      for (const url of urls) {
        expect(collector.validateUrls([url])).toBe(false)
      }
    })

    it('should reject internal IP addresses', () => {
      const urls = [
        'http://10.0.0.1/page',
        'http://172.16.0.1/page',
        'http://192.168.1.1/page',
        'http://127.0.0.1/page'
      ]

      for (const url of urls) {
        expect(collector.validateUrls([url])).toBe(false)
      }
    })

    it('should accept public IP addresses', () => {
      const urls = ['http://8.8.8.8/page', 'http://1.1.1.1/page']

      expect(collector.validateUrls(urls)).toBe(true)
    })

    it('should reject URLs with injection patterns', () => {
      const urls = [
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'https://domain.com/page?param=<script>alert(1)</script>',
        'https://domain.com/page?onclick=alert(1)'
      ]

      for (const url of urls) {
        expect(collector.validateUrls([url])).toBe(false)
      }
    })

    it('should reject malformed URLs', () => {
      const urls = ['not-a-url', 'htp://domain.com', '://domain.com']

      for (const url of urls) {
        expect(collector.validateUrls([url])).toBe(false)
      }
    })

    it('should handle empty array', () => {
      expect(collector.validateUrls([])).toBe(true)
    })
  })

  describe('exclusion patterns', () => {
    it('should match exact paths', () => {
      const collectorWithExclusions = new URLCollector(['/admin'])
      const urls = ['https://domain.com/admin', 'https://domain.com/admin/users']

      const filtered = urls.filter(
        url => !(collectorWithExclusions as any).isExcluded(url)
      )

      expect(filtered).toEqual(['https://domain.com/admin/users'])
    })

    it('should match wildcard patterns', () => {
      const collectorWithExclusions = new URLCollector(['/admin/*', '/api/*'])
      const urls = [
        'https://domain.com/admin/users',
        'https://domain.com/admin/settings',
        'https://domain.com/api/data',
        'https://domain.com/products/item',
        'https://domain.com/about'
      ]

      const filtered = urls.filter(
        url => !(collectorWithExclusions as any).isExcluded(url)
      )

      expect(filtered).toEqual([
        'https://domain.com/products/item',
        'https://domain.com/about'
      ])
    })

    it('should match multiple wildcards', () => {
      const collectorWithExclusions = new URLCollector(['/*/admin/*'])
      const urls = [
        'https://domain.com/en/admin/users',
        'https://domain.com/fr/admin/settings',
        'https://domain.com/products/item',
        'https://domain.com/admin/users'
      ]

      const filtered = urls.filter(
        url => !(collectorWithExclusions as any).isExcluded(url)
      )

      expect(filtered).toEqual([
        'https://domain.com/products/item',
        'https://domain.com/admin/users'
      ])
    })

    it('should handle special regex characters in patterns', () => {
      const collectorWithExclusions = new URLCollector(['/products/item-1.html'])
      const urls = [
        'https://domain.com/products/item-1.html',
        'https://domain.com/products/item-2.html'
      ]

      const filtered = urls.filter(
        url => !(collectorWithExclusions as any).isExcluded(url)
      )

      expect(filtered).toEqual(['https://domain.com/products/item-2.html'])
    })
  })

  describe('collect', () => {
    it('should collect from sitemap when type is sitemap', async () => {
      const mockSitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://domain.com/page1</loc>
  </url>
</urlset>`

      ;(global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => mockSitemapXml
      })

      const urlSource: URLSource = {
        type: 'sitemap',
        sitemapUrl: 'https://domain.com/sitemap.xml'
      }

      const urls = await collector.collect(urlSource)

      expect(urls).toEqual(['https://domain.com/page1'])
    })

    it('should collect from list when type is list', async () => {
      const urlSource: URLSource = {
        type: 'list',
        urlList: ['https://domain.com/page1', 'https://domain.com/page2']
      }

      const urls = await collector.collect(urlSource)

      expect(urls).toEqual(['https://domain.com/page1', 'https://domain.com/page2'])
    })

    it('should throw error when sitemapUrl is missing for sitemap type', async () => {
      const urlSource: URLSource = {
        type: 'sitemap'
      }

      await expect(collector.collect(urlSource)).rejects.toThrow(
        'sitemapUrl is required when urlSource.type is "sitemap"'
      )
    })

    it('should throw error when urlList is missing for list type', async () => {
      const urlSource: URLSource = {
        type: 'list'
      }

      await expect(collector.collect(urlSource)).rejects.toThrow(
        'urlList must be non-empty array when urlSource.type is "list"'
      )
    })

    it('should throw error when urlList is empty for list type', async () => {
      const urlSource: URLSource = {
        type: 'list',
        urlList: []
      }

      await expect(collector.collect(urlSource)).rejects.toThrow(
        'urlList must be non-empty array when urlSource.type is "list"'
      )
    })

    it('should throw error for invalid type', async () => {
      const urlSource = {
        type: 'invalid'
      } as any

      await expect(collector.collect(urlSource)).rejects.toThrow(
        'Invalid urlSource.type: invalid'
      )
    })
  })

  describe('security validation', () => {
    it('should reject various localhost representations', () => {
      const urls = [
        'http://localhost:3000/page',
        'http://127.0.0.1:8080/page',
        'http://[::1]:3000/page'
      ]

      for (const url of urls) {
        expect(collector.validateUrls([url])).toBe(false)
      }
    })

    it('should reject private network ranges', () => {
      const urls = [
        'http://10.0.0.1/page', // 10.0.0.0/8
        'http://10.255.255.255/page',
        'http://172.16.0.1/page', // 172.16.0.0/12
        'http://172.31.255.255/page',
        'http://192.168.0.1/page', // 192.168.0.0/16
        'http://192.168.255.255/page'
      ]

      for (const url of urls) {
        expect(collector.validateUrls([url])).toBe(false)
      }
    })

    it('should accept public IP ranges', () => {
      const urls = [
        'http://8.8.8.8/page',
        'http://1.1.1.1/page',
        'http://172.15.0.1/page', // Just outside 172.16.0.0/12
        'http://172.32.0.1/page', // Just outside 172.16.0.0/12
        'http://11.0.0.1/page' // Just outside 10.0.0.0/8
      ]

      expect(collector.validateUrls(urls)).toBe(true)
    })

    it('should reject javascript protocol', () => {
      const urls = [
        'javascript:alert(1)',
        'JavaScript:alert(1)',
        'JAVASCRIPT:alert(1)'
      ]

      for (const url of urls) {
        expect(collector.validateUrls([url])).toBe(false)
      }
    })

    it('should reject data protocol', () => {
      const urls = [
        'data:text/html,<h1>Test</h1>',
        'Data:text/html,<h1>Test</h1>',
        'DATA:text/html,<h1>Test</h1>'
      ]

      for (const url of urls) {
        expect(collector.validateUrls([url])).toBe(false)
      }
    })

    it('should sanitize URLs with script tags', () => {
      const urls = [
        'https://domain.com/page?param=<script>alert(1)</script>',
        'https://domain.com/page?param=<SCRIPT>alert(1)</SCRIPT>'
      ]

      for (const url of urls) {
        expect(collector.validateUrls([url])).toBe(false)
      }
    })

    it('should sanitize URLs with event handlers', () => {
      const urls = [
        'https://domain.com/page?onclick=alert(1)',
        'https://domain.com/page?onload=alert(1)',
        'https://domain.com/page?onerror=alert(1)'
      ]

      for (const url of urls) {
        expect(collector.validateUrls([url])).toBe(false)
      }
    })
  })

  describe('edge cases', () => {
    it('should handle URLs with query parameters', async () => {
      const urls = [
        'https://domain.com/page?param1=value1&param2=value2',
        'https://domain.com/page?search=test'
      ]

      expect(collector.validateUrls(urls)).toBe(true)
    })

    it('should handle URLs with fragments', async () => {
      const urls = [
        'https://domain.com/page#section1',
        'https://domain.com/page#top'
      ]

      expect(collector.validateUrls(urls)).toBe(true)
    })

    it('should handle URLs with ports', async () => {
      const urls = [
        'https://domain.com:443/page',
        'http://domain.com:8080/page'
      ]

      expect(collector.validateUrls(urls)).toBe(true)
    })

    it('should handle URLs with subdomains', async () => {
      const urls = [
        'https://www.domain.com/page',
        'https://store.domain.com/page',
        'https://api.store.domain.com/page'
      ]

      expect(collector.validateUrls(urls)).toBe(true)
    })

    it('should handle international domain names', async () => {
      const urls = ['https://münchen.de/page', 'https://日本.jp/page']

      expect(collector.validateUrls(urls)).toBe(true)
    })

    it('should handle very long URLs', async () => {
      const longPath = '/page/' + 'a'.repeat(1000)
      const urls = [`https://domain.com${longPath}`]

      expect(collector.validateUrls(urls)).toBe(true)
    })
  })
})
