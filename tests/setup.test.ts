/**
 * Basic setup validation tests
 */

import * as types from '../src/models/types'

describe('Project Setup', () => {
  it('should export all required types', () => {
    expect(types).toBeDefined()
    expect(typeof types).toBe('object')
  })

  it('should have TypeScript compilation working', () => {
    // If this test runs, TypeScript compilation is working
    const config: types.ParityCheckerConfig = {
      domains: {
        primary: 'test.com',
        secondary: 'store.test.com',
      },
      urlSource: {
        type: 'list',
        urlList: ['https://test.com/page1'],
      },
      crawlOptions: {},
      comparisonOptions: {
        enableVisualComparison: false,
        parityThreshold: 80,
      },
      aiOptions: {
        apiKey: 'test-key',
        model: 'claude-sonnet-4-20250514',
        maxTokens: 1024,
        temperature: 0.3,
        batchSize: 10,
        analysisThreshold: 80,
      },
      reportOptions: {
        format: 'csv',
        includeScreenshots: false,
      },
      alertOptions: {
        enabled: false,
        threshold: 70,
      },
    }

    expect(config.domains.primary).toBe('test.com')
  })
})
