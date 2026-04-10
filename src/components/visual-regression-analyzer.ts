import {
  ComponentBoundingBox,
  ComponentPixelAnalysis,
  VisualDifferenceType,
  RegressionIssue,
  RegressionSeverity,
  RootCauseHypothesis,
  VisualRegressionReport,
  MismatchRegion
} from '../models/types';
import { VisualComparator, DetailedVisualDiff } from './visual-comparator';

/**
 * Visual Regression Analyzer
 *
 * Performs pixel-level visual regression analysis between DEV and PROD screenshots.
 * Implements the 6-step visual QA process:
 *   1. Pixel-Level Comparison
 *   2. Component Mapping
 *   3. Component-Level Pixel Analysis
 *   4. Visual Regression Classification
 *   5. Root Cause Hypothesis
 *   6. Visual QA Report Generation
 */
export class VisualRegressionAnalyzer {
  private visualComparator: VisualComparator;

  constructor(diffThreshold: number = 5.0) {
    this.visualComparator = new VisualComparator(diffThreshold);
  }

  /**
   * Run full visual regression analysis on two screenshots.
   *
   * @param primaryScreenshot - Screenshot from DEV/primary site
   * @param secondaryScreenshot - Screenshot from PROD/secondary site
   * @param componentBoxes - Bounding boxes extracted from the page DOM
   * @param url - Page URL being analyzed
   */
  public analyze(
    primaryScreenshot: Buffer,
    secondaryScreenshot: Buffer,
    componentBoxes: ComponentBoundingBox[],
    url: string
  ): VisualRegressionReport {
    // Step 1: Pixel-Level Comparison
    const detailedDiff = this.visualComparator.compareDetailed(primaryScreenshot, secondaryScreenshot);

    // Step 2 & 3: Component Mapping + Component-Level Pixel Analysis
    const componentAnalyses = this.analyzeComponents(detailedDiff, componentBoxes);

    // Step 4: Visual Regression Classification
    const issues = this.classifyIssues(componentAnalyses, detailedDiff);

    // Step 5: Root Cause Hypothesis
    const rootCauses = this.generateRootCauses(componentAnalyses, detailedDiff);

    // Determine overall risk level
    const riskLevel = this.determineRiskLevel(issues);

    // Step 6: Generate recommended actions
    const recommendedActions = this.generateRecommendations(issues, rootCauses);

    return {
      url,
      analyzedAt: new Date(),
      overallDiff: {
        totalPixels: detailedDiff.width * detailedDiff.height,
        mismatchedPixels: detailedDiff.diffPixels,
        mismatchPercentage: parseFloat(detailedDiff.diffPercentage.toFixed(2)),
        regionsDetected: detailedDiff.mismatchRegions.length
      },
      mismatchRegions: detailedDiff.mismatchRegions,
      componentAnalyses,
      issues,
      riskLevel,
      rootCauses,
      recommendedActions
    };
  }

  /**
   * Step 2 & 3: Map pixel differences to components and calculate per-component stats.
   */
  private analyzeComponents(
    diff: DetailedVisualDiff,
    componentBoxes: ComponentBoundingBox[]
  ): ComponentPixelAnalysis[] {
    const analyses: ComponentPixelAnalysis[] = [];

    for (const box of componentBoxes) {
      const totalPixels = box.width * box.height;
      if (totalPixels === 0) continue;

      const mismatchedPixels = this.visualComparator.countMismatchInRegion(
        diff.diffPixelData,
        diff.width,
        box.x,
        box.y,
        box.width,
        box.height
      );

      const mismatchPercentage = (mismatchedPixels / totalPixels) * 100;

      const differenceTypes = this.inferDifferenceTypes(
        box,
        mismatchedPixels,
        mismatchPercentage,
        diff.mismatchRegions
      );

      const differenceDescription = this.describeDifference(box.name, differenceTypes, mismatchedPixels, mismatchPercentage);

      analyses.push({
        componentName: box.name,
        selector: box.selector,
        boundingBox: box,
        totalPixels,
        mismatchedPixels,
        mismatchPercentage: parseFloat(mismatchPercentage.toFixed(2)),
        differenceTypes,
        differenceDescription
      });
    }

    // Sort by mismatch percentage descending
    return analyses.sort((a, b) => b.mismatchPercentage - a.mismatchPercentage);
  }

  /**
   * Infer the type of visual difference based on mismatch patterns.
   */
  private inferDifferenceTypes(
    box: ComponentBoundingBox,
    mismatchedPixels: number,
    mismatchPercentage: number,
    regions: MismatchRegion[]
  ): VisualDifferenceType[] {
    const types: VisualDifferenceType[] = [];

    if (mismatchedPixels === 0) return types;

    // Find regions that overlap with this component
    const overlappingRegions = regions.filter(r =>
      r.x < box.x + box.width &&
      r.x + r.width > box.x &&
      r.y < box.y + box.height &&
      r.y + r.height > box.y
    );

    if (mismatchPercentage > 80) {
      // Almost entirely different - likely missing or extra element
      types.push('missing_element');
    } else if (mismatchPercentage > 50) {
      // Major difference - likely layout shift or size change
      types.push('layout_shift');
    } else if (overlappingRegions.length > 0) {
      // Check if the mismatch is along edges (spacing) vs fill (color)
      const edgeMismatch = overlappingRegions.some(r => {
        const isAtEdge =
          Math.abs(r.x - box.x) < 10 ||
          Math.abs(r.y - box.y) < 10 ||
          Math.abs((r.x + r.width) - (box.x + box.width)) < 10 ||
          Math.abs((r.y + r.height) - (box.y + box.height)) < 10;
        return isAtEdge && r.mismatchedPixels < box.width * 5; // thin strip
      });

      if (edgeMismatch) {
        types.push('spacing_change');
      }

      // Large uniform areas suggest color change
      const hasLargeUniformRegion = overlappingRegions.some(r =>
        r.width > box.width * 0.3 && r.height > box.height * 0.3
      );
      if (hasLargeUniformRegion && mismatchPercentage > 10) {
        types.push('color_change');
      }

      // Scattered small regions suggest font rendering
      if (overlappingRegions.length > 3 && mismatchPercentage < 15) {
        types.push('font_change');
      }
    }

    if (mismatchPercentage > 0 && mismatchPercentage <= 2) {
      types.push('unknown'); // Anti-aliasing or sub-pixel rendering
    }

    if (types.length === 0 && mismatchedPixels > 0) {
      types.push('unknown');
    }

    return [...new Set(types)];
  }

  /**
   * Generate a human-readable description of the difference.
   */
  private describeDifference(
    componentName: string,
    types: VisualDifferenceType[],
    mismatchedPixels: number,
    mismatchPercentage: number
  ): string {
    if (mismatchedPixels === 0) {
      return `${componentName}: No visual differences detected`;
    }

    const typeDescriptions: Record<VisualDifferenceType, string> = {
      layout_shift: 'layout shift detected',
      spacing_change: 'spacing/margin change',
      color_change: 'color or background change',
      font_change: 'font rendering difference',
      missing_element: 'element may be missing or completely changed',
      extra_element: 'extra element detected',
      size_change: 'size change detected',
      unknown: 'minor pixel difference'
    };

    const descriptions = types.map(t => typeDescriptions[t]);
    return `${componentName}: ${descriptions.join(', ')} (${mismatchedPixels} pixels, ${mismatchPercentage.toFixed(1)}%)`;
  }

  /**
   * Step 4: Classify visual regression issues by severity.
   */
  private classifyIssues(
    analyses: ComponentPixelAnalysis[],
    diff: DetailedVisualDiff
  ): RegressionIssue[] {
    const issues: RegressionIssue[] = [];

    for (const analysis of analyses) {
      if (analysis.mismatchedPixels === 0) continue;

      for (const diffType of analysis.differenceTypes) {
        const severity = this.classifySeverity(diffType, analysis.mismatchPercentage, diff);

        issues.push({
          severity,
          componentName: analysis.componentName,
          description: analysis.differenceDescription,
          differenceType: diffType,
          mismatchedPixels: analysis.mismatchedPixels,
          mismatchPercentage: analysis.mismatchPercentage
        });
      }
    }

    // Sort by severity: critical > high > medium > low
    const severityOrder: Record<RegressionSeverity, number> = {
      critical: 0, high: 1, medium: 2, low: 3
    };
    return issues.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);
  }

  /**
   * Classify severity based on difference type and magnitude.
   */
  private classifySeverity(
    diffType: VisualDifferenceType,
    mismatchPercentage: number,
    diff: DetailedVisualDiff
  ): RegressionSeverity {
    // Critical: missing components, broken layout
    if (diffType === 'missing_element') return 'critical';
    if (diffType === 'layout_shift' && mismatchPercentage > 50) return 'critical';

    // High: major layout shift, large pixel mismatch
    if (diffType === 'layout_shift' && mismatchPercentage > 20) return 'high';
    if (mismatchPercentage > 30) return 'high';

    // Medium: styling differences, spacing changes
    if (diffType === 'color_change') return 'medium';
    if (diffType === 'spacing_change') return 'medium';
    if (diffType === 'size_change') return 'medium';
    if (mismatchPercentage > 5) return 'medium';

    // Low: minor pixel drift, anti-aliasing
    if (diffType === 'font_change' && mismatchPercentage < 5) return 'low';
    if (diffType === 'unknown') return 'low';

    return diff.diffPercentage > 10 ? 'medium' : 'low';
  }

  /**
   * Step 5: Generate root cause hypotheses.
   */
  private generateRootCauses(
    analyses: ComponentPixelAnalysis[],
    diff: DetailedVisualDiff
  ): RootCauseHypothesis[] {
    const hypotheses: RootCauseHypothesis[] = [];
    const affectedComponents = analyses.filter(a => a.mismatchedPixels > 0);

    if (affectedComponents.length === 0) return hypotheses;

    // Check for CSS change signals
    const hasColorChanges = affectedComponents.some(a => a.differenceTypes.includes('color_change'));
    const hasSpacingChanges = affectedComponents.some(a => a.differenceTypes.includes('spacing_change'));
    const hasLayoutShifts = affectedComponents.some(a => a.differenceTypes.includes('layout_shift'));

    if (hasColorChanges || hasSpacingChanges) {
      hypotheses.push({
        cause: 'css_change',
        explanation: 'CSS styles may have been modified, causing color, spacing, or layout differences between the environments.',
        confidence: hasColorChanges && hasSpacingChanges ? 0.9 : 0.7,
        affectedComponents: affectedComponents
          .filter(a => a.differenceTypes.includes('color_change') || a.differenceTypes.includes('spacing_change'))
          .map(a => a.componentName)
      });
    }

    // Check for font rendering differences
    const hasFontChanges = affectedComponents.some(a => a.differenceTypes.includes('font_change'));
    if (hasFontChanges) {
      hypotheses.push({
        cause: 'font_rendering',
        explanation: 'Font rendering differences detected. This may be due to different font files, anti-aliasing settings, or OS-level rendering between environments.',
        confidence: 0.6,
        affectedComponents: affectedComponents
          .filter(a => a.differenceTypes.includes('font_change'))
          .map(a => a.componentName)
      });
    }

    // Check for layout shift (responsive issues)
    if (hasLayoutShifts) {
      hypotheses.push({
        cause: 'responsive_layout_change',
        explanation: 'Significant layout shifts detected. This could indicate responsive breakpoint changes, viewport differences, or structural CSS modifications.',
        confidence: 0.75,
        affectedComponents: affectedComponents
          .filter(a => a.differenceTypes.includes('layout_shift'))
          .map(a => a.componentName)
      });
    }

    // Check for missing elements (content/data change)
    const hasMissingElements = affectedComponents.some(a => a.differenceTypes.includes('missing_element'));
    if (hasMissingElements) {
      hypotheses.push({
        cause: 'backend_data_variation',
        explanation: 'Components appear to be missing or completely different, suggesting backend data or content differences between environments.',
        confidence: 0.65,
        affectedComponents: affectedComponents
          .filter(a => a.differenceTypes.includes('missing_element'))
          .map(a => a.componentName)
      });
    }

    // If many components are affected, possibly a build difference
    if (affectedComponents.length > 3 && diff.diffPercentage > 15) {
      hypotheses.push({
        cause: 'frontend_build_difference',
        explanation: 'Multiple components affected with significant overall difference. This may indicate a different frontend build version or deployment between environments.',
        confidence: 0.5,
        affectedComponents: affectedComponents.map(a => a.componentName)
      });
    }

    // Sort by confidence descending
    return hypotheses.sort((a, b) => b.confidence - a.confidence);
  }

  /**
   * Determine overall risk level from issues.
   */
  private determineRiskLevel(issues: RegressionIssue[]): RegressionSeverity {
    if (issues.length === 0) return 'low';
    if (issues.some(i => i.severity === 'critical')) return 'critical';
    if (issues.some(i => i.severity === 'high')) return 'high';
    if (issues.some(i => i.severity === 'medium')) return 'medium';
    return 'low';
  }

  /**
   * Generate actionable recommendations.
   */
  private generateRecommendations(
    issues: RegressionIssue[],
    rootCauses: RootCauseHypothesis[]
  ): string[] {
    const actions: string[] = [];

    if (issues.length === 0) {
      actions.push('No visual regressions detected. No action needed.');
      return actions;
    }

    const criticalIssues = issues.filter(i => i.severity === 'critical');
    const highIssues = issues.filter(i => i.severity === 'high');

    if (criticalIssues.length > 0) {
      actions.push(`URGENT: ${criticalIssues.length} critical issue(s) found. Verify the following components immediately: ${criticalIssues.map(i => i.componentName).join(', ')}`);
    }

    if (highIssues.length > 0) {
      actions.push(`Review ${highIssues.length} high-severity issue(s) in: ${highIssues.map(i => i.componentName).join(', ')}`);
    }

    // Add root-cause-specific actions
    for (const rc of rootCauses) {
      switch (rc.cause) {
        case 'css_change':
          actions.push(`Check recent CSS changes affecting: ${rc.affectedComponents.join(', ')}. Compare stylesheets between environments.`);
          break;
        case 'font_rendering':
          actions.push(`Verify font files are consistent between environments. Check @font-face declarations and font loading.`);
          break;
        case 'responsive_layout_change':
          actions.push(`Test responsive breakpoints for: ${rc.affectedComponents.join(', ')}. Verify media queries are consistent.`);
          break;
        case 'backend_data_variation':
          actions.push(`Check backend data/API responses for differences. Verify content is synced between environments.`);
          break;
        case 'frontend_build_difference':
          actions.push(`Compare frontend build versions between environments. Ensure the same commit/tag is deployed.`);
          break;
      }
    }

    return [...new Set(actions)];
  }
}
