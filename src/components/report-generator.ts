import { createObjectCsvWriter } from 'csv-writer';
import { google } from 'googleapis';
import * as ExcelJS from 'exceljs';
import {
  ReportOptions,
  ReportOutput,
  ComparisonResult,
  AIAnalysis,
  ReportRow,
  APIComparison,
  InteractionResult,
  VisualRegressionReport
} from '../models/types';
import * as fs from 'fs';
import * as path from 'path';

export class ReportGenerator {
  private options: ReportOptions;

  constructor(options: ReportOptions) {
    this.options = options;
  }

  public async generateReport(
    comparisons: ComparisonResult[],
    aiAnalyses: AIAnalysis[],
    apiComparisons: APIComparison[] = [],
    interactionResults: InteractionResult[] = [],
    visualRegressionReports: VisualRegressionReport[] = []
  ): Promise<ReportOutput[]> {
    const rows = this.formatRows(comparisons, aiAnalyses);
    const outputs: ReportOutput[] = [];

    if (this.options.format === 'csv' || this.options.format === 'both') {
      const outputPath = this.options.outputPath || './parity-report.csv';
      await this.generateCSV(rows, outputPath);
      outputs.push({ format: 'csv', path: outputPath });

      // If deep dashboard comparisons exist, generate a detailed per-element report
      if (comparisons.some(c => c.sectionComparisons && c.sectionComparisons.length > 0)) {
        const deepPath = outputPath.replace('.csv', '-detailed.csv');
        await this.generateDeepCSV(comparisons, deepPath);
        outputs.push({ format: 'csv', path: deepPath });
      }

      // Generate Visual Regression CSV if reports exist
      if (visualRegressionReports.length > 0) {
        const vrPath = outputPath.replace('.csv', '-visual-regression.csv');
        await this.generateVisualRegressionCSV(visualRegressionReports, vrPath);
        outputs.push({ format: 'csv', path: vrPath });
      }
    }

    if (this.options.format === 'excel' || this.options.format === 'both') {
      const outputPath = this.options.outputPath ? this.options.outputPath.replace('.csv', '.xlsx') : './parity-report.xlsx';
      await this.generateExcel(rows, comparisons, aiAnalyses, outputPath, apiComparisons, interactionResults, visualRegressionReports);
      outputs.push({ format: 'excel', path: outputPath });
    }

    if (this.options.format === 'google-sheets' || this.options.format === 'both') {
      if (!this.options.googleSheetId) {
        throw new Error('googleSheetId is required for Google Sheets report format');
      }
      const url = await this.uploadToGoogleSheets(rows, this.options.googleSheetId);
      outputs.push({ format: 'google-sheets', url });
    }

    return outputs;
  }

  private getPrimaryUrl(pageUrl: string): string {
    const domain = this.options.domains?.primary || '';
    if (!domain) return pageUrl;
    const pagePath = pageUrl.startsWith('/') ? pageUrl : `/${pageUrl}`;
    return `https://${domain}${pagePath}`;
  }

  private getSecondaryUrl(pageUrl: string): string {
    const domain = this.options.domains?.secondary || '';
    if (!domain) return pageUrl;
    const pagePath = pageUrl.startsWith('/') ? pageUrl : `/${pageUrl}`;
    return `https://${domain}${pagePath}`;
  }

  private async generateExcel(rows: ReportRow[], comparisons: ComparisonResult[], aiAnalyses: AIAnalysis[], outputPath: string, apiComparisons: APIComparison[] = [], interactionResults: InteractionResult[] = [], visualRegressionReports: VisualRegressionReport[] = []): Promise<void> {
    const workbook = new ExcelJS.Workbook();
    const summarySheet = workbook.addWorksheet('Summary');
    const detailedSheet = workbook.addWorksheet('Detailed Parity');

    // --- 1. Summary Sheet ---
    summarySheet.columns = [
      { header: 'Page URL', key: 'pageUrl', width: 30 },
      { header: 'Primary Website', key: 'primaryWebsite', width: 40 },
      { header: 'Secondary Website', key: 'secondaryWebsite', width: 40 },
      { header: 'Status', key: 'status', width: 15 },
      { header: 'Parity Score (%)', key: 'parityScore', width: 15 },
      { header: 'Matched Fields', key: 'matchedFields', width: 40 },
      { header: 'Unmatched Fields', key: 'unmatchedFields', width: 40 },
      { header: 'Missing Fields', key: 'missingFields', width: 40 },
      { header: 'Critical Issues', key: 'criticalIssues', width: 50 },
      { header: 'Suggestions', key: 'suggestions', width: 50 },
      { header: 'AI Notes', key: 'aiNotes', width: 50 }
    ];

    rows.forEach(row => {
      const summaryRow = summarySheet.addRow(row);
      // Color code status
      const statusCell = summaryRow.getCell('status');
      if (row.status === 'match') {
        statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } }; // Light Green
      } else if (row.status === 'mismatch') {
        statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } }; // Light Red
      } else if (row.status === 'partial') {
        statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEB9C' } }; // Light Yellow
      }
    });

    // Add Overall Summary at the bottom
    summarySheet.addRow({});
    const avgScore = rows.length > 0 ? rows.reduce((acc, r) => acc + r.parityScore, 0) / rows.length : 0;
    summarySheet.addRow({
      pageUrl: 'Average Parity Score',
      status: `${avgScore.toFixed(2)}%`,
      parityScore: rows.length,
      criticalIssues: `Total Pages Analyzed: ${rows.length}`
    });

    // --- 2. Detailed Parity Sheet (Element Level) ---
    detailedSheet.columns = [
      { header: 'Page URL', key: 'pageUrl', width: 30 },
      { header: 'Primary Website', key: 'primaryWebsite', width: 40 },
      { header: 'Secondary Website', key: 'secondaryWebsite', width: 40 },
      { header: 'Section', key: 'sectionName', width: 20 },
      { header: 'Element Type', key: 'elementType', width: 15 },
      { header: 'Element Label', key: 'label', width: 20 },
      { header: 'Primary Value', key: 'sourceValue', width: 40 },
      { header: 'Secondary Value', key: 'comparedValue', width: 40 },
      { header: 'Match Status', key: 'matchStatus', width: 18 },
      { header: 'Technical Status', key: 'technicalStatus', width: 18 },
      { header: 'Notes', key: 'notes', width: 30 }
    ];

    for (const comp of comparisons) {
      if (!comp.sectionComparisons) continue;
      const primaryUrl = this.getPrimaryUrl(comp.url);
      const secondaryUrl = this.getSecondaryUrl(comp.url);

      for (const section of comp.sectionComparisons) {
        for (const element of section.elementComparisons) {
          const excelRow = detailedSheet.addRow({
            pageUrl: comp.url,
            primaryWebsite: primaryUrl,
            secondaryWebsite: secondaryUrl,
            sectionName: section.name,
            elementType: element.type,
            label: element.label,
            sourceValue: element.sourceValue,
            comparedValue: element.targetValue,
            matchStatus: element.status,
            technicalStatus: element.technicalStatus || 'N/A',
            notes: section.notes || ''
          });

          // Color code Match Status
          const statusCell = excelRow.getCell('matchStatus');
          if (element.status === 'Matched') {
            statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };
          } else if (element.status === 'Mismatched' || element.status === 'Missing') {
            statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
          } else if (element.status === 'Partial Match') {
            statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEB9C' } }; // Light Yellow
          } else if (element.status === 'Extra') {
            statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB4C6E7' } }; // Light Blue
          }

          // Color code Technical Status
          const techCell = excelRow.getCell('technicalStatus');
          if (element.technicalStatus === 'Working') {
            techCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };
          } else if (element.technicalStatus === 'Broken') {
            techCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
          }
        }
      }
    }

    // --- 3. AI Analysis Sheet ---
    const aiSheet = workbook.addWorksheet('AI Analysis');
    aiSheet.columns = [
      { header: 'Page URL', key: 'pageUrl', width: 40 },
      { header: 'Summary', key: 'summary', width: 50 },
      { header: 'Impact Level', key: 'impactLevel', width: 15 },
      { header: 'Critical Issues', key: 'criticalIssues', width: 50 },
      { header: 'Suggestions', key: 'suggestions', width: 50 }
    ];

    comparisons.forEach((comp, idx) => {
      const ai = aiAnalyses[idx];
      if (ai) {
        const aiRow = aiSheet.addRow({
          pageUrl: comp.url,
          summary: ai.summary,
          impactLevel: ai.impactLevel,
          criticalIssues: ai.criticalIssues.join('; '),
          suggestions: ai.suggestions.join('; ')
        });

        // Color code impact level
        const impactCell = aiRow.getCell('impactLevel');
        if (ai.impactLevel === 'critical' || ai.impactLevel === 'high') {
          impactCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
        } else if (ai.impactLevel === 'medium') {
          impactCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEB9C' } };
        }
      }
    });

    // --- 4. CSS Comparison Sheet ---
    const cssSheet = workbook.addWorksheet('CSS Comparison');
    cssSheet.columns = [
      { header: 'Page URL', key: 'pageUrl', width: 25 },
      { header: 'Section', key: 'sectionName', width: 20 },
      { header: 'Primary Region', key: 'primaryRegion', width: 14 },
      { header: 'Secondary Region', key: 'secondaryRegion', width: 14 },
      { header: 'Cross-Region?', key: 'crossRegion', width: 13 },
      { header: 'Element Type', key: 'elementType', width: 12 },
      { header: 'Element Label', key: 'label', width: 15 },
      { header: '#', key: 'elementIndex', width: 5 },
      { header: 'Element Text (Primary)', key: 'primaryText', width: 35 },
      { header: 'Element Text (Secondary)', key: 'secondaryText', width: 35 },
      { header: 'Primary Selector', key: 'primarySelector', width: 25 },
      { header: 'Secondary Selector', key: 'secondarySelector', width: 25 },
      { header: 'Content Match', key: 'contentStatus', width: 14 },
      { header: 'CSS Match %', key: 'cssMatchPct', width: 12 },
      { header: 'CSS Category', key: 'cssCategory', width: 12 },
      { header: 'CSS Property', key: 'cssProperty', width: 18 },
      { header: 'Primary CSS', key: 'primaryCSS', width: 35 },
      { header: 'Secondary CSS', key: 'secondaryCSS', width: 35 },
      { header: 'CSS Status', key: 'cssStatus', width: 12 }
    ];

    for (const comp of comparisons) {
      if (!comp.sectionComparisons) continue;
      for (const section of comp.sectionComparisons) {
        for (const element of section.elementComparisons) {
          if (!element.cssDiffs || element.cssDiffs.length === 0) continue;

          for (const diff of element.cssDiffs) {
            const cssRow = cssSheet.addRow({
              pageUrl: comp.url,
              sectionName: section.name,
              primaryRegion: element.primaryRegion || '',
              secondaryRegion: element.secondaryRegion || '',
              crossRegion: element.crossRegionMatch ? 'YES' : '',
              elementType: element.type,
              label: element.label,
              elementIndex: element.elementIndex || '',
              primaryText: element.sourceValue || '',
              secondaryText: element.targetValue || '',
              primarySelector: element.primarySelector || '',
              secondarySelector: element.secondarySelector || '',
              contentStatus: element.status,
              cssMatchPct: element.cssMatchPercentage != null ? `${element.cssMatchPercentage}%` : 'N/A',
              cssCategory: diff.category,
              cssProperty: diff.property,
              primaryCSS: diff.primaryValue || '(empty)',
              secondaryCSS: diff.secondaryValue || '(empty)',
              cssStatus: diff.match ? 'Match' : 'Diff'
            });

            // Highlight cross-region matches in orange
            if (element.crossRegionMatch) {
              const crossCell = cssRow.getCell('crossRegion');
              crossCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC000' } };
              crossCell.font = { bold: true, color: { argb: 'FF000000' } };
            }

            // Color code CSS status
            const cssStatusCell = cssRow.getCell('cssStatus');
            if (diff.match) {
              cssStatusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };
            } else {
              cssStatusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
            }

            // Color code CSS match percentage
            const cssPctCell = cssRow.getCell('cssMatchPct');
            if (element.cssMatchPercentage != null) {
              if (element.cssMatchPercentage >= 90) {
                cssPctCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };
              } else if (element.cssMatchPercentage >= 50) {
                cssPctCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEB9C' } };
              } else {
                cssPctCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
              }
            }

            // Color code category
            const catCell = cssRow.getCell('cssCategory');
            const catColors: Record<string, string> = {
              typography: 'FFE2EFDA', // light green
              layout: 'FFDCE6F1',     // light blue
              visual: 'FFFCE4D6',     // light orange
              flexbox: 'FFE4DFEC'     // light purple
            };
            if (catColors[diff.category]) {
              catCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: catColors[diff.category] } };
            }
          }
        }
      }
    }

    // --- 5. API Comparison Sheet ---
    const apiSheet = workbook.addWorksheet('API Comparison');
    apiSheet.columns = [
      { header: 'Endpoint', key: 'endpoint', width: 40 },
      { header: 'Method', key: 'method', width: 10 },
      { header: 'Page Type', key: 'pageType', width: 10 },
      { header: 'Primary Status', key: 'primaryStatus', width: 15 },
      { header: 'Secondary Status', key: 'secondaryStatus', width: 15 },
      { header: 'Structure Match', key: 'structureMatch', width: 15 },
      { header: 'Missing Keys', key: 'missingKeys', width: 40 },
      { header: 'Extra Keys', key: 'extraKeys', width: 40 },
      { header: 'Response Time Delta (ms)', key: 'responseTimeDelta', width: 22 }
    ];

    for (const api of apiComparisons) {
      const apiRow = apiSheet.addRow({
        endpoint: api.endpoint,
        method: api.method,
        pageType: api.pageType || '',
        primaryStatus: api.primaryStatus || 'N/A',
        secondaryStatus: api.secondaryStatus || 'N/A',
        structureMatch: api.structureMatch ? 'Yes' : 'No',
        missingKeys: api.missingKeys.join(', ') || 'None',
        extraKeys: api.extraKeys.join(', ') || 'None',
        responseTimeDelta: api.responseTimeDelta
      });

      // Color code structure match
      const structCell = apiRow.getCell('structureMatch');
      if (api.structureMatch) {
        structCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };
      } else {
        structCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
      }

      // Color code missing endpoint (status 0)
      if (api.primaryStatus === 0) {
        apiRow.getCell('primaryStatus').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEB9C' } };
      }
      if (api.secondaryStatus === 0) {
        apiRow.getCell('secondaryStatus').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEB9C' } };
      }

      // Highlight slow responses (>2x slower)
      if (api.responseTimeDelta > 0) {
        const deltaCell = apiRow.getCell('responseTimeDelta');
        if (api.responseTimeDelta > 1000) {
          deltaCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
        } else if (api.responseTimeDelta > 500) {
          deltaCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEB9C' } };
        }
      }
    }

    // --- 6. Interactions Sheet ---
    const interSheet = workbook.addWorksheet('Interactions');
    interSheet.columns = [
      { header: 'Action', key: 'action', width: 25 },
      { header: 'Selector', key: 'selector', width: 30 },
      { header: 'Page Type', key: 'pageType', width: 10 },
      { header: 'Success', key: 'success', width: 10 },
      { header: 'Expected Outcome', key: 'expectedOutcome', width: 40 },
      { header: 'Actual Outcome', key: 'actualOutcome', width: 40 },
      { header: 'Error', key: 'error', width: 40 }
    ];

    for (const ir of interactionResults) {
      const irRow = interSheet.addRow({
        action: ir.action,
        selector: ir.selector,
        pageType: ir.pageType,
        success: ir.success ? 'Pass' : 'Fail',
        expectedOutcome: ir.expectedOutcome,
        actualOutcome: ir.actualOutcome,
        error: ir.error || ''
      });

      const successCell = irRow.getCell('success');
      if (ir.success) {
        successCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };
      } else {
        successCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
      }
    }

    // --- 7. Legend / Column Descriptions Sheet ---
    const legendSheet = workbook.addWorksheet('Legend');
    legendSheet.columns = [
      { header: 'Column / Status', key: 'name', width: 25 },
      { header: 'Description', key: 'description', width: 80 },
      { header: 'Color', key: 'color', width: 15 }
    ];

    const legendData = [
      // -- Sheet descriptions --
      { name: '--- SHEETS ---', description: '', color: '' },
      { name: 'Summary', description: 'High-level page comparison: one row per URL showing parity score, matched/unmatched fields, and AI insights.', color: '' },
      { name: 'Detailed Parity', description: 'Element-level comparison: every heading, link, button, image etc. from both sites compared side by side.', color: '' },
      { name: 'AI Analysis', description: 'AI-generated insights about differences, including impact level and suggestions.', color: '' },
      { name: 'CSS Comparison', description: 'CSS style-level comparison: computed CSS properties for each matched element compared between primary and secondary.', color: '' },
      { name: 'API Comparison', description: 'Network API call comparison: endpoints captured during page load, matched by path, with structure and response time analysis.', color: '' },
      { name: 'Interactions', description: 'Functional interaction test results: click/hover/select actions run on both sites with pass/fail outcomes.', color: '' },
      { name: '', description: '', color: '' },

      // -- Summary sheet columns --
      { name: '--- SUMMARY COLUMNS ---', description: '', color: '' },
      { name: 'Page URL', description: 'The relative path being compared (e.g., "/" for homepage).', color: '' },
      { name: 'Primary Website', description: 'Full URL of the primary (source-of-truth) website.', color: '' },
      { name: 'Secondary Website', description: 'Full URL of the secondary (compared) website.', color: '' },
      { name: 'Status', description: 'Overall parity status: "match" (score >= threshold), "partial" (50-94%), "mismatch" (< 50%).', color: '' },
      { name: 'Parity Score (%)', description: 'Weighted average of field-level similarities (0-100). Higher = more similar.', color: '' },
      { name: 'Matched Fields', description: 'Fields that are identical on both websites (e.g., title, description, metaTitle).', color: '' },
      { name: 'Unmatched Fields', description: 'Fields present on both sites but with different values (e.g., images with different URLs).', color: '' },
      { name: 'Missing Fields', description: 'Fields that have content on one site but are empty/absent on the other (e.g., H1 exists on primary but not secondary).', color: '' },
      { name: '', description: '', color: '' },

      // -- Detailed Parity columns --
      { name: '--- DETAILED COLUMNS ---', description: '', color: '' },
      { name: 'Section', description: 'Logical page section (e.g., Header, Footer, Main content area). Sections are matched by content similarity across sites.', color: '' },
      { name: 'Element Type', description: 'Type of UI element: heading, link, button, image, text, product-card, etc.', color: '' },
      { name: 'Element Label', description: 'Human-readable identifier (e.g., "H1", "H2", "Home Link", "Logo Image").', color: '' },
      { name: 'Primary Value', description: 'The element\'s text/URL/content as found on the primary website.', color: '' },
      { name: 'Secondary Value', description: 'The element\'s text/URL/content as found on the secondary website.', color: '' },
      { name: '', description: '', color: '' },

      // -- CSS Comparison columns --
      { name: '--- CSS COLUMNS ---', description: '', color: '' },
      { name: 'CSS Match %', description: 'Percentage of CSS properties that match between primary and secondary for this element (0-100%).', color: '' },
      { name: 'CSS Category', description: 'Category of the CSS property being compared.', color: '' },
      { name: 'CSS Property', description: 'The specific CSS property name (e.g., fontSize, backgroundColor, padding).', color: '' },
      { name: 'Primary CSS', description: 'The computed CSS value of this property on the primary website.', color: '' },
      { name: 'Secondary CSS', description: 'The computed CSS value of this property on the secondary website.', color: '' },
      { name: 'CSS Status', description: 'Whether this CSS property matches (Match) or differs (Diff) between the two sites.', color: '' },
      { name: '', description: '', color: '' },

      // -- CSS Categories --
      { name: '--- CSS CATEGORIES ---', description: '', color: '' },
      { name: 'typography', description: 'Font, text styling: font-family, font-size, font-weight, color, line-height, text-align, text-decoration, text-transform, letter-spacing.', color: '' },
      { name: 'layout', description: 'Box model & positioning: display, position, width, height, margin, padding.', color: '' },
      { name: 'visual', description: 'Appearance: background-color, background-image, border, border-radius, box-shadow, opacity.', color: '' },
      { name: 'flexbox', description: 'Flex/Grid layout: flex-direction, justify-content, align-items, gap.', color: '' },
      { name: '', description: '', color: '' },

      // -- Match Status values --
      { name: '--- MATCH STATUS ---', description: '', color: '' },
      { name: 'Matched', description: 'Element exists on BOTH sites with identical value and URL. No action needed.', color: 'Green' },
      { name: 'Mismatched', description: 'Element exists on BOTH sites but values differ (e.g., different text, different URL). Needs review.', color: 'Red' },
      { name: 'Partial Match', description: 'Element exists on both sites with similar but not identical content.', color: 'Yellow' },
      { name: 'Missing', description: 'Element exists on the PRIMARY site but is NOT found on the secondary site. May need to be added.', color: 'Red' },
      { name: 'Extra', description: 'Element exists on the SECONDARY site but is NOT found on the primary site. May be intentional or needs removal.', color: 'Blue' },
      { name: '', description: '', color: '' },

      // -- Technical Status values --
      { name: '--- TECHNICAL STATUS ---', description: '', color: '' },
      { name: 'Working', description: 'The link/button/element was tested and responds correctly (HTTP status < 400).', color: 'Green' },
      { name: 'Broken', description: 'The link/button/element was tested and is broken (HTTP error, timeout, or not found).', color: 'Red' },
      { name: 'N/A', description: 'Technical validation was not applicable or not performed for this element type.', color: '' },
      { name: '', description: '', color: '' },

      // -- AI Impact levels --
      { name: '--- AI IMPACT LEVEL ---', description: '', color: '' },
      { name: 'critical', description: 'Major issues that likely affect revenue, SEO, or user experience. Fix immediately.', color: 'Red' },
      { name: 'high', description: 'Significant differences that could confuse users or hurt conversions. Fix soon.', color: 'Red' },
      { name: 'medium', description: 'Noticeable differences that may affect consistency. Plan to address.', color: 'Yellow' },
      { name: 'low', description: 'Minor or cosmetic differences. Low priority.', color: '' },

      // -- Overall Status values --
      { name: '', description: '', color: '' },
      { name: '--- OVERALL STATUS ---', description: '', color: '' },
      { name: 'match', description: 'Parity score is above threshold (default 80%). Sites are considered in sync for this page.', color: 'Green' },
      { name: 'partial', description: 'Parity score is 50-79%. Some content differs — review needed.', color: 'Yellow' },
      { name: 'mismatch', description: 'Parity score is below 50%. Significant differences — urgent review needed.', color: 'Red' },
    ];

    legendData.forEach(item => {
      const row = legendSheet.addRow(item);
      if (item.name.startsWith('---')) {
        row.font = { bold: true };
        row.getCell('name').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
        row.getCell('description').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
        row.getCell('color').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
      }
      if (item.color === 'Green') {
        row.getCell('color').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };
      } else if (item.color === 'Red') {
        row.getCell('color').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
      } else if (item.color === 'Yellow') {
        row.getCell('color').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEB9C' } };
      } else if (item.color === 'Blue') {
        row.getCell('color').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB4C6E7' } };
      }
    });

    // --- 8. Visual Regression Report Sheet ---
    if (visualRegressionReports.length > 0) {
      const vrSheet = workbook.addWorksheet('Visual Regression');
      vrSheet.columns = [
        { header: 'Page URL', key: 'url', width: 30 },
        { header: 'Risk Level', key: 'riskLevel', width: 12 },
        { header: 'Total Pixels', key: 'totalPixels', width: 15 },
        { header: 'Mismatched Pixels', key: 'mismatchedPixels', width: 18 },
        { header: 'Mismatch %', key: 'mismatchPct', width: 12 },
        { header: 'Regions Detected', key: 'regions', width: 16 },
        { header: 'Component', key: 'component', width: 20 },
        { header: 'Component Mismatch Pixels', key: 'compMismatch', width: 24 },
        { header: 'Component Mismatch %', key: 'compMismatchPct', width: 20 },
        { header: 'Issue Type', key: 'issueType', width: 18 },
        { header: 'Severity', key: 'severity', width: 12 },
        { header: 'Description', key: 'description', width: 50 },
        { header: 'Root Cause', key: 'rootCause', width: 25 },
        { header: 'Root Cause Explanation', key: 'rootCauseExplanation', width: 50 },
        { header: 'Confidence', key: 'confidence', width: 12 },
        { header: 'Recommended Action', key: 'action', width: 50 }
      ];

      for (const vr of visualRegressionReports) {
        // Add overall summary row
        const overallRow = vrSheet.addRow({
          url: vr.url,
          riskLevel: vr.riskLevel.toUpperCase(),
          totalPixels: vr.overallDiff.totalPixels,
          mismatchedPixels: vr.overallDiff.mismatchedPixels,
          mismatchPct: `${vr.overallDiff.mismatchPercentage}%`,
          regions: vr.overallDiff.regionsDetected,
          component: '--- OVERALL ---',
          action: vr.recommendedActions.join(' | ')
        });

        // Color code risk level
        const riskCell = overallRow.getCell('riskLevel');
        const riskColors: Record<string, string> = {
          CRITICAL: 'FFFF0000', HIGH: 'FFFFC7CE', MEDIUM: 'FFFFEB9C', LOW: 'FFC6EFCE'
        };
        const riskColor = riskColors[vr.riskLevel.toUpperCase()];
        if (riskColor) {
          riskCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: riskColor } };
        }
        overallRow.font = { bold: true };

        // Add component analysis rows
        for (const comp of vr.componentAnalyses) {
          if (comp.mismatchedPixels === 0) continue;

          const compRow = vrSheet.addRow({
            url: vr.url,
            component: comp.componentName,
            compMismatch: comp.mismatchedPixels,
            compMismatchPct: `${comp.mismatchPercentage}%`,
            issueType: comp.differenceTypes.join(', '),
            description: comp.differenceDescription
          });

          // Color code component mismatch %
          const pctCell = compRow.getCell('compMismatchPct');
          if (comp.mismatchPercentage > 30) {
            pctCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
          } else if (comp.mismatchPercentage > 10) {
            pctCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEB9C' } };
          }
        }

        // Add issue rows
        for (const issue of vr.issues) {
          const issueRow = vrSheet.addRow({
            url: vr.url,
            component: issue.componentName,
            compMismatch: issue.mismatchedPixels,
            compMismatchPct: `${issue.mismatchPercentage}%`,
            issueType: issue.differenceType,
            severity: issue.severity.toUpperCase(),
            description: issue.description
          });

          const sevCell = issueRow.getCell('severity');
          const sevColors: Record<string, string> = {
            CRITICAL: 'FFFF0000', HIGH: 'FFFFC7CE', MEDIUM: 'FFFFEB9C', LOW: 'FFC6EFCE'
          };
          const sevColor = sevColors[issue.severity.toUpperCase()];
          if (sevColor) {
            sevCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: sevColor } };
          }
        }

        // Add root cause rows
        for (const rc of vr.rootCauses) {
          vrSheet.addRow({
            url: vr.url,
            rootCause: rc.cause,
            rootCauseExplanation: rc.explanation,
            confidence: `${(rc.confidence * 100).toFixed(0)}%`,
            component: rc.affectedComponents.join(', ')
          });
        }

        // Blank separator row between pages
        vrSheet.addRow({});
      }

      vrSheet.autoFilter = 'A1:P1';
      vrSheet.getRow(1).font = { bold: true };
    }

    // Enable auto-filter for all sheets
    summarySheet.autoFilter = 'A1:K1';
    detailedSheet.autoFilter = 'A1:K1';
    aiSheet.autoFilter = 'A1:E1';
    cssSheet.autoFilter = 'A1:P1';
    apiSheet.autoFilter = 'A1:I1';
    interSheet.autoFilter = 'A1:G1';

    // Bold headers
    [summarySheet, detailedSheet, aiSheet, cssSheet, apiSheet, interSheet, legendSheet].forEach(sheet => {
      sheet.getRow(1).font = { bold: true };
    });

    await workbook.xlsx.writeFile(outputPath);
  }

  private async generateDeepCSV(comparisons: ComparisonResult[], outputPath: string): Promise<void> {
    const records: any[] = [];

    for (const comp of comparisons) {
      if (!comp.sectionComparisons) continue;
      const primaryUrl = this.getPrimaryUrl(comp.url);
      const secondaryUrl = this.getSecondaryUrl(comp.url);

      for (const section of comp.sectionComparisons) {
        for (const element of section.elementComparisons) {
          records.push({
            pageUrl: comp.url,
            primaryWebsite: primaryUrl,
            secondaryWebsite: secondaryUrl,
            sectionName: section.name,
            elementType: element.type,
            label: element.label,
            sourceValue: element.sourceValue,
            comparedValue: element.targetValue,
            matchStatus: element.status,
            technicalStatus: element.technicalStatus || 'N/A',
            notes: section.notes || ''
          });
        }
      }
    }

    if (records.length === 0) return;

    const csvWriter = createObjectCsvWriter({
      path: outputPath,
      header: [
        { id: 'pageUrl', title: 'Page URL' },
        { id: 'primaryWebsite', title: 'Primary Website' },
        { id: 'secondaryWebsite', title: 'Secondary Website' },
        { id: 'sectionName', title: 'Section' },
        { id: 'elementType', title: 'Element Type' },
        { id: 'label', title: 'Element Label' },
        { id: 'sourceValue', title: 'Primary Value' },
        { id: 'comparedValue', title: 'Secondary Value' },
        { id: 'matchStatus', title: 'Match Status' },
        { id: 'technicalStatus', title: 'Technical Status' },
        { id: 'notes', title: 'Notes' }
      ]
    });

    await csvWriter.writeRecords(records);
  }

  private async generateVisualRegressionCSV(reports: VisualRegressionReport[], outputPath: string): Promise<void> {
    const records: any[] = [];

    for (const vr of reports) {
      // Overall summary row
      records.push({
        url: vr.url,
        riskLevel: vr.riskLevel.toUpperCase(),
        component: '--- OVERALL ---',
        totalPixels: vr.overallDiff.totalPixels,
        mismatchedPixels: vr.overallDiff.mismatchedPixels,
        mismatchPercentage: `${vr.overallDiff.mismatchPercentage}%`,
        regions: vr.overallDiff.regionsDetected,
        issueType: '',
        severity: '',
        description: '',
        rootCause: '',
        recommendedAction: vr.recommendedActions.join(' | ')
      });

      // Component rows
      for (const comp of vr.componentAnalyses) {
        if (comp.mismatchedPixels === 0) continue;
        records.push({
          url: vr.url,
          riskLevel: '',
          component: comp.componentName,
          totalPixels: comp.totalPixels,
          mismatchedPixels: comp.mismatchedPixels,
          mismatchPercentage: `${comp.mismatchPercentage}%`,
          regions: '',
          issueType: comp.differenceTypes.join(', '),
          severity: '',
          description: comp.differenceDescription,
          rootCause: '',
          recommendedAction: ''
        });
      }

      // Issue rows
      for (const issue of vr.issues) {
        records.push({
          url: vr.url,
          riskLevel: '',
          component: issue.componentName,
          totalPixels: '',
          mismatchedPixels: issue.mismatchedPixels,
          mismatchPercentage: `${issue.mismatchPercentage}%`,
          regions: '',
          issueType: issue.differenceType,
          severity: issue.severity.toUpperCase(),
          description: issue.description,
          rootCause: '',
          recommendedAction: ''
        });
      }

      // Root cause rows
      for (const rc of vr.rootCauses) {
        records.push({
          url: vr.url,
          riskLevel: '',
          component: rc.affectedComponents.join(', '),
          totalPixels: '',
          mismatchedPixels: '',
          mismatchPercentage: '',
          regions: '',
          issueType: '',
          severity: '',
          description: rc.explanation,
          rootCause: rc.cause,
          recommendedAction: `Confidence: ${(rc.confidence * 100).toFixed(0)}%`
        });
      }
    }

    if (records.length === 0) return;

    const dir = path.dirname(outputPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const csvWriter = createObjectCsvWriter({
      path: outputPath,
      header: [
        { id: 'url', title: 'Page URL' },
        { id: 'riskLevel', title: 'Risk Level' },
        { id: 'component', title: 'Component' },
        { id: 'totalPixels', title: 'Total Pixels' },
        { id: 'mismatchedPixels', title: 'Mismatched Pixels' },
        { id: 'mismatchPercentage', title: 'Mismatch %' },
        { id: 'regions', title: 'Regions Detected' },
        { id: 'issueType', title: 'Issue Type' },
        { id: 'severity', title: 'Severity' },
        { id: 'description', title: 'Description' },
        { id: 'rootCause', title: 'Root Cause' },
        { id: 'recommendedAction', title: 'Recommended Action' }
      ]
    });

    await csvWriter.writeRecords(records);
  }

  private formatRows(comparisons: ComparisonResult[], aiAnalyses: AIAnalysis[]): ReportRow[] {
    return comparisons.map((comp, idx) => {
      const ai = aiAnalyses[idx];

      // Compute matched, unmatched, and missing fields
      const matchedFieldNames: string[] = [];
      const unmatchedFieldNames: string[] = [];
      const missingFieldNames: string[] = [];

      for (const fc of comp.fieldComparisons) {
        const v1 = fc.value1;
        const v2 = fc.value2;
        const isEmpty1 = v1 === null || v1 === undefined || v1 === '' || (Array.isArray(v1) && v1.length === 0);
        const isEmpty2 = v2 === null || v2 === undefined || v2 === '' || (Array.isArray(v2) && v2.length === 0);

        if (isEmpty1 !== isEmpty2) {
          // One side has value, other doesn't
          missingFieldNames.push(fc.fieldName);
        } else if (fc.match) {
          matchedFieldNames.push(fc.fieldName);
        } else {
          unmatchedFieldNames.push(fc.fieldName);
        }
      }

      return {
        pageUrl: comp.url,
        primaryWebsite: this.getPrimaryUrl(comp.url),
        secondaryWebsite: this.getSecondaryUrl(comp.url),
        titleMatch: this.getFieldMatchStatus(comp, 'title'),
        title1: this.getFieldValue(comp, 'title', 1),
        title2: this.getFieldValue(comp, 'title', 2),
        h1Match: this.getFieldMatchStatus(comp, 'h1'),
        h1_1: this.getFieldValue(comp, 'h1', 1),
        h1_2: this.getFieldValue(comp, 'h1', 2),
        priceMatch: this.getFieldMatchStatus(comp, 'price'),
        price1: this.getFieldValue(comp, 'price', 1),
        price2: this.getFieldValue(comp, 'price', 2),
        descriptionMatch: this.getFieldMatchStatus(comp, 'description'),
        description1: this.getFieldValue(comp, 'description', 1),
        description2: this.getFieldValue(comp, 'description', 2),
        imageMatch: this.getFieldMatchStatus(comp, 'images'),
        images1: this.getFieldValue(comp, 'images', 1),
        images2: this.getFieldValue(comp, 'images', 2),
        metaTitleMatch: this.getFieldMatchStatus(comp, 'metaTitle'),
        metaTitle1: this.getFieldValue(comp, 'metaTitle', 1),
        metaTitle2: this.getFieldValue(comp, 'metaTitle', 2),
        metaDescriptionMatch: this.getFieldMatchStatus(comp, 'metaDescription'),
        metaDescription1: this.getFieldValue(comp, 'metaDescription', 1),
        metaDescription2: this.getFieldValue(comp, 'metaDescription', 2),
        matchedFields: matchedFieldNames.join(', ') || 'None',
        unmatchedFields: unmatchedFieldNames.join(', ') || 'None',
        missingFields: missingFieldNames.join(', ') || 'None',
        parityScore: parseFloat(comp.parityScore.toFixed(2)),
        aiNotes: ai.notes || 'None',
        status: comp.overallStatus,
        criticalIssues: ai.criticalIssues.join('; '),
        suggestions: ai.suggestions.join('; ')
      };
    });
  }

  private getFieldMatchStatus(comp: ComparisonResult, fieldName: string): boolean {
    const field = comp.fieldComparisons.find(f => f.fieldName === fieldName);
    return field ? field.match : false;
  }

  private getFieldValue(comp: ComparisonResult, fieldName: string, domainIndex: 1 | 2): string {
    const field = comp.fieldComparisons.find(f => f.fieldName === fieldName);
    if (!field) return 'N/A';
    const val = domainIndex === 1 ? field.value1 : field.value2;

    if (val === null || val === undefined) return '';
    if (typeof val === 'object') {
      if (Array.isArray(val)) return val.join('; ');
      return JSON.stringify(val);
    }
    return String(val);
  }

  private async generateCSV(rows: ReportRow[], outputPath: string): Promise<void> {
    const dir = path.dirname(outputPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const csvWriter = createObjectCsvWriter({
      path: outputPath,
      header: [
        { id: 'pageUrl', title: 'Page URL' },
        { id: 'primaryWebsite', title: 'Primary Website' },
        { id: 'secondaryWebsite', title: 'Secondary Website' },
        { id: 'status', title: 'Status' },
        { id: 'parityScore', title: 'Parity Score (%)' },
        { id: 'matchedFields', title: 'Matched Fields' },
        { id: 'unmatchedFields', title: 'Unmatched Fields' },
        { id: 'missingFields', title: 'Missing Fields' },
        { id: 'titleMatch', title: 'Title Match' },
        { id: 'title1', title: 'Primary Title' },
        { id: 'title2', title: 'Secondary Title' },
        { id: 'h1Match', title: 'H1 Match' },
        { id: 'h1_1', title: 'Primary H1' },
        { id: 'h1_2', title: 'Secondary H1' },
        { id: 'priceMatch', title: 'Price Match' },
        { id: 'price1', title: 'Primary Price' },
        { id: 'price2', title: 'Secondary Price' },
        { id: 'descriptionMatch', title: 'Description Match' },
        { id: 'description1', title: 'Primary Description' },
        { id: 'description2', title: 'Secondary Description' },
        { id: 'imageMatch', title: 'Images Match' },
        { id: 'images1', title: 'Primary Images' },
        { id: 'images2', title: 'Secondary Images' },
        { id: 'metaTitleMatch', title: 'Meta Title Match' },
        { id: 'metaTitle1', title: 'Primary Meta Title' },
        { id: 'metaTitle2', title: 'Secondary Meta Title' },
        { id: 'metaDescriptionMatch', title: 'Meta Description Match' },
        { id: 'metaDescription1', title: 'Primary Meta Description' },
        { id: 'metaDescription2', title: 'Secondary Meta Description' },
        { id: 'criticalIssues', title: 'Critical Issues' },
        { id: 'suggestions', title: 'Suggestions' },
        { id: 'aiNotes', title: 'AI Notes' }
      ]
    });

    // Write all comparison rows
    await csvWriter.writeRecords(rows);

    // Compute and append Summary Statistics
    const matchCount = rows.filter(r => r.status === 'match').length;
    const partialCount = rows.filter(r => r.status === 'partial').length;
    const mismatchCount = rows.filter(r => r.status === 'mismatch').length;
    const avgScore = rows.length > 0 ? rows.reduce((acc, r) => acc + r.parityScore, 0) / rows.length : 0;

    const summaryRows = [
      { pageUrl: '' }, // empty line
      { pageUrl: 'Total Pages', status: rows.length.toString() },
      { pageUrl: 'Matches (>= 95%)', status: matchCount.toString() },
      { pageUrl: 'Partial (50-94%)', status: partialCount.toString() },
      { pageUrl: 'Mismatches (< 50%)', status: mismatchCount.toString() },
      { pageUrl: 'Average Parity Score', status: `${avgScore.toFixed(2)}%` }
    ];

    const summaryWriter = createObjectCsvWriter({
      path: outputPath,
      header: [
        { id: 'pageUrl', title: '' },
        { id: 'primaryWebsite', title: '' },
        { id: 'secondaryWebsite', title: '' },
        { id: 'status', title: '' },
        { id: 'parityScore', title: '' },
        { id: 'matchedFields', title: '' },
        { id: 'unmatchedFields', title: '' },
        { id: 'missingFields', title: '' },
        { id: 'titleMatch', title: '' },
        { id: 'title1', title: '' },
        { id: 'title2', title: '' },
        { id: 'h1Match', title: '' },
        { id: 'h1_1', title: '' },
        { id: 'h1_2', title: '' },
        { id: 'priceMatch', title: '' },
        { id: 'price1', title: '' },
        { id: 'price2', title: '' },
        { id: 'descriptionMatch', title: '' },
        { id: 'description1', title: '' },
        { id: 'description2', title: '' },
        { id: 'imageMatch', title: '' },
        { id: 'images1', title: '' },
        { id: 'images2', title: '' },
        { id: 'metaTitleMatch', title: '' },
        { id: 'metaTitle1', title: '' },
        { id: 'metaTitle2', title: '' },
        { id: 'metaDescriptionMatch', title: '' },
        { id: 'metaDescription1', title: '' },
        { id: 'metaDescription2', title: '' },
        { id: 'criticalIssues', title: '' },
        { id: 'suggestions', title: '' },
        { id: 'aiNotes', title: '' }
      ],
      append: true
    });

    await summaryWriter.writeRecords(summaryRows as any);
  }

  private async uploadToGoogleSheets(rows: ReportRow[], sheetId: string): Promise<string> {
    // Requires that user has authenticated normally using Google Cloud ADC
    const auth = new google.auth.GoogleAuth({
      scopes: ['https://www.googleapis.com/auth/spreadsheets']
    });

    const sheets = google.sheets({ version: 'v4', auth });

    // We will assume "Parity Results" is the tab name as per configuration spec requirement 9.
    const runTimestamp = new Date().toISOString();
    const sheetData = rows.map(r => [
      runTimestamp,
      r.pageUrl,
      r.primaryWebsite,
      r.secondaryWebsite,
      r.status,
      r.parityScore,
      r.matchedFields,
      r.unmatchedFields,
      r.missingFields,
      r.titleMatch ? '✓' : '✗',
      r.h1Match ? '✓' : '✗',
      r.priceMatch ? '✓' : '✗',
      r.descriptionMatch ? '✓' : '✗',
      r.imageMatch ? '✓' : '✗',
      r.metaTitleMatch ? '✓' : '✗',
      r.metaDescriptionMatch ? '✓' : '✗',
      r.criticalIssues,
      r.suggestions,
      r.aiNotes
    ]);

    try {
      await sheets.spreadsheets.values.append({
        spreadsheetId: sheetId,
        range: 'Parity Results!A:S',
        valueInputOption: 'USER_ENTERED',
        requestBody: {
          values: sheetData
        }
      });
      return `https://docs.google.com/spreadsheets/d/${sheetId}`;
    } catch (e) {
      console.error('Error writing to Google Sheets. Does the "Parity Results" tab exist? Is the Spreadsheet ID correct?', (e as Error).message);
      // Fallback: don't crash, just return fallback URL
      return `https://docs.google.com/spreadsheets/d/${sheetId}`;
    }
  }
}
