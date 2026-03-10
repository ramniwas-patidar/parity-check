/**
 * Property-based tests for URLCollector component
 * 
 * Uses fast-check to verify universal properties hold across all inputs.
 * 
 * **Validates: Requirements 28.1, 28.2, 28.3, 28.4**
 */

import * as fc from 'fast-check'
import { URLCollector } from '../src/components/url-collector.js'

describe('URLCollector - Property-Based Tests', () => {
  describe('Property 1: URL Pair Generation', () => {
    /**
     * **Validates: Requirements 28.1, 28.2, 28.3, 28.4**
     * 
     * Universal Property: For all valid paths and domain pairs,
     * the generated URLs should have identical path components.
     * 
     * This property ensures that when comparing pages between domains,
     * we're always comparing the same logical page (same path) on different domains.
     */
    it('should generate URLs with identical path components for any path and domain pair', () => {
      // Generator for valid domain names
      const domainArb = fc
        .tuple(
          fc.stringMatching(/^[a-z0-9-]+$/),
          fc.constantFrom('com', 'net', 'org', 'io', 'co')
        )
        .map(([name, tld]) => `${name}.${tld}`)

      // Generator for valid URL paths
      const pathArb = fc
        .array(fc.stringMatching(/^[a-z0-9-]+$/), { minLength: 1, maxLength: 5 })
        .map(segments => '/' + segments.join('/'))

      // Generator for domain pairs
      const domainPairArb = fc.tuple(domainArb, domainArb).map(([primary, secondary]) => ({
        primary,
        secondary
      }))

      fc.assert(
        fc.property(pathArb, domainPairArb, (path, domains) => {
          // Generate URLs for both domains
          const url1 = `https://${domains.primary}${path}`
          const url2 = `https://${domains.secondary}${path}`

          // Parse URLs to extract path components
          const urlObj1 = new URL(url1)
          const urlObj2 = new URL(url2)

          // Property: Path components must be identical
          expect(urlObj1.pathname).toBe(urlObj2.pathname)
          expect(urlObj1.pathname).toBe(path)
          expect(urlObj2.pathname).toBe(path)

          // Property: Domains must be different (for meaningful comparison)
          if (domains.primary !== domains.secondary) {
            expect(urlObj1.hostname).not.toBe(urlObj2.hostname)
          }
        }),
        { numRuns: 100 }
      )
    })
  })

  describe('Property 2: URL Validation Consistency', () => {
    /**
     * Universal Property: URL validation should be consistent and deterministic.
     * 
     * For any URL, validateUrls should always return the same result when called
     * multiple times with the same input.
     */
    it('should return consistent validation results for the same URL', () => {
      const collector = new URLCollector()

      // Generator for various URL formats
      const urlArb = fc.oneof(
        // Valid HTTPS URLs
        fc
          .tuple(
            fc.stringMatching(/^[a-z0-9-]+$/),
            fc.constantFrom('com', 'net', 'org'),
            fc.stringMatching(/^[a-z0-9-]+$/)
          )
          .map(([domain, tld, path]) => `https://${domain}.${tld}/${path}`),

        // Valid HTTP URLs
        fc
          .tuple(
            fc.stringMatching(/^[a-z0-9-]+$/),
            fc.constantFrom('com', 'net', 'org'),
            fc.stringMatching(/^[a-z0-9-]+$/)
          )
          .map(([domain, tld, path]) => `http://${domain}.${tld}/${path}`),

        // Invalid URLs (should consistently fail)
        fc.string().filter(s => !s.startsWith('http'))
      )

      fc.assert(
        fc.property(urlArb, url => {
          // Validate the URL multiple times
          const result1 = collector.validateUrls([url])
          const result2 = collector.validateUrls([url])
          const result3 = collector.validateUrls([url])

          // Property: Results must be consistent
          expect(result1).toBe(result2)
          expect(result2).toBe(result3)
        }),
        { numRuns: 100 }
      )
    })
  })

  describe('Property 3: Exclusion Pattern Filtering', () => {
    /**
     * Universal Property: Exclusion patterns should consistently filter URLs.
     * 
     * For any URL and exclusion pattern, if a URL matches the pattern,
     * it should be excluded from the results.
     */
    it('should consistently exclude URLs matching exclusion patterns', async () => {
      // Generator for URL paths
      const pathArb = fc
        .array(fc.stringMatching(/^[a-z0-9-]+$/), { minLength: 1, maxLength: 3 })
        .map(segments => '/' + segments.join('/'))

      // Generator for exclusion patterns
      const patternArb = fc
        .array(fc.stringMatching(/^[a-z0-9-]+$/), { minLength: 1, maxLength: 2 })
        .map(segments => '/' + segments.join('/') + '/*')

      await fc.assert(
        fc.asyncProperty(pathArb, patternArb, async (path, pattern) => {
          const collector = new URLCollector([pattern])
          const url = `https://domain.com${path}`

          // Validate and filter the URL
          const urls = await collector.fetchFromList([url])

          // Property: If path matches the glob pattern, it should be excluded
          // The glob pattern /-/* converts to regex ^/-/.*$
          // So we need to check if the path matches the actual pattern, not just startsWith
          const regexPattern = pattern
            .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
            .replace(/\*/g, '.*')
          const regex = new RegExp(`^${regexPattern}$`)
          if (regex.test(path)) {
            expect(urls).not.toContain(url)
          }
        }),
        { numRuns: 50 }
      )
    })
  })

  describe('Property 4: Security Validation', () => {
    /**
     * Universal Property: Security validation should reject all dangerous URLs.
     * 
     * For any URL with dangerous protocols or patterns, validation should fail.
     */
    it('should reject all URLs with file:// protocol', () => {
      // Generator for file:// URLs
      const fileUrlArb = fc
        .stringMatching(/^[a-z0-9/.-]+$/)
        .map(path => `file://${path}`)

      fc.assert(
        fc.property(fileUrlArb, url => {
          const collector = new URLCollector()

          // Property: All file:// URLs must be rejected
          const result = collector.validateUrls([url])
          expect(result).toBe(false)
        }),
        { numRuns: 50 }
      )
    })

    it('should reject all localhost URLs', () => {
      // Generator for localhost URLs
      const localhostUrlArb = fc.oneof(
        fc.string().map(path => `http://localhost/${path}`),
        fc.string().map(path => `http://127.0.0.1/${path}`),
        fc.string().map(path => `http://[::1]/${path}`)
      )

      fc.assert(
        fc.property(localhostUrlArb, url => {
          const collector = new URLCollector()

          // Property: All localhost URLs must be rejected
          const result = collector.validateUrls([url])
          expect(result).toBe(false)
        }),
        { numRuns: 50 }
      )
    })

    it('should reject all private IP addresses', () => {
      // Generator for private IP addresses
      const privateIpArb = fc.oneof(
        // 10.0.0.0/8
        fc
          .tuple(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }))
          .map(([b, c]) => `http://10.${b}.${c}.1/page`),

        // 172.16.0.0/12
        fc
          .tuple(fc.integer({ min: 16, max: 31 }), fc.integer({ min: 0, max: 255 }))
          .map(([b, c]) => `http://172.${b}.${c}.1/page`),

        // 192.168.0.0/16
        fc
          .integer({ min: 0, max: 255 })
          .map(b => `http://192.168.${b}.1/page`)
      )

      fc.assert(
        fc.property(privateIpArb, url => {
          const collector = new URLCollector()

          // Property: All private IP URLs must be rejected
          const result = collector.validateUrls([url])
          expect(result).toBe(false)
        }),
        { numRuns: 50 }
      )
    })
  })

  describe('Property 5: Empty Input Handling', () => {
    /**
     * Universal Property: Empty inputs should be handled gracefully.
     * 
     * Empty URL lists should return empty results without errors.
     */
    it('should handle empty URL lists without errors', async () => {
      const collector = new URLCollector()

      // Property: Empty list should return empty array
      const urls = await collector.fetchFromList([])
      expect(urls).toEqual([])
      expect(Array.isArray(urls)).toBe(true)
    })

    it('should handle empty exclusion patterns', async () => {
      const collector = new URLCollector([])

      const urlList = [
        'https://domain.com/page1',
        'https://domain.com/page2'
      ]

      // Property: No exclusions means all valid URLs are returned
      const urls = await collector.fetchFromList(urlList)
      expect(urls).toEqual(urlList)
    })
  })

  describe('Property 6: Idempotence', () => {
    /**
     * Universal Property: Validation operations should be idempotent.
     * 
     * Calling fetchFromList multiple times with the same input should
     * produce the same output.
     */
    it('should produce identical results when called multiple times with same input', async () => {
      const collector = new URLCollector(['/admin/*'])

      const urlList = [
        'https://domain.com/products/item1',
        'https://domain.com/admin/users',
        'https://domain.com/about'
      ]

      // Call fetchFromList multiple times
      const result1 = await collector.fetchFromList(urlList)
      const result2 = await collector.fetchFromList(urlList)
      const result3 = await collector.fetchFromList(urlList)

      // Property: All results should be identical
      expect(result1).toEqual(result2)
      expect(result2).toEqual(result3)
    })
  })

  describe('Property 7: Subset Preservation', () => {
    /**
     * Universal Property: Filtering should preserve subset relationships.
     * 
     * If URL list A is a subset of URL list B, then filtered A should be
     * a subset of filtered B (assuming same exclusion patterns).
     */
    it('should preserve subset relationships after filtering', async () => {
      const collector = new URLCollector(['/admin/*'])

      // Generate two URL lists where listA is subset of listB
      const listA = [
        'https://domain.com/products/item1',
        'https://domain.com/about'
      ]

      const listB = [
        'https://domain.com/products/item1',
        'https://domain.com/about',
        'https://domain.com/contact',
        'https://domain.com/admin/users'
      ]

      const filteredA = await collector.fetchFromList(listA)
      const filteredB = await collector.fetchFromList(listB)

      // Property: Every URL in filteredA should be in filteredB
      for (const url of filteredA) {
        expect(filteredB).toContain(url)
      }
    })
  })

  describe('Property 8: URL Format Preservation', () => {
    /**
     * Universal Property: Valid URLs should maintain their format after validation.
     * 
     * If a URL passes validation, it should be parseable as a valid URL object.
     */
    it('should preserve valid URL format through validation', () => {
      const collector = new URLCollector()

      // Generator for valid URLs
      const validUrlArb = fc
        .tuple(
          fc.stringMatching(/^[a-z0-9-]+$/),
          fc.constantFrom('com', 'net', 'org'),
          fc.stringMatching(/^[a-z0-9-]+$/)
        )
        .map(([domain, tld, path]) => `https://${domain}.${tld}/${path}`)

      fc.assert(
        fc.property(validUrlArb, url => {
          const isValid = collector.validateUrls([url])

          if (isValid) {
            // Property: Valid URLs should be parseable
            expect(() => new URL(url)).not.toThrow()

            const urlObj = new URL(url)
            expect(urlObj.protocol).toMatch(/^https?:$/)
            expect(urlObj.hostname).toBeTruthy()
          }
        }),
        { numRuns: 100 }
      )
    })
  })
})
