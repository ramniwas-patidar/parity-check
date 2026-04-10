import { PageData, ComparisonResult, FieldComparison, Price, CSSStyleData, CSSPropertyDiff } from '../models/types';
import { calculateImageArraySimilarity } from '../utils/image-comparison';

export class DataComparator {
  private fieldWeights: Record<string, number>;
  private parityThreshold: number;

  constructor(options: { fieldWeights?: Record<string, number>, parityThreshold: number }) {
    this.parityThreshold = options.parityThreshold;
    this.fieldWeights = options.fieldWeights || {
      title: 15,
      h1: 15,
      price: 20,
      description: 15,
      images: 10,
      metaTitle: 12.5,
      metaDescription: 12.5
    };
  }

  public compare(domain1: PageData, domain2: PageData): ComparisonResult {
    const fieldComparisons: FieldComparison[] = [
      this.compareStringField('title', domain1.title, domain2.title),
      this.compareArrayField('h1', domain1.h1, domain2.h1),
      this.comparePriceField('price', domain1.price, domain2.price),
      this.compareStringField('description', domain1.description, domain2.description),
      this.compareImageField('images', domain1.images, domain2.images),
      this.compareStringField('metaTitle', domain1.metaTitle, domain2.metaTitle),
      this.compareStringField('metaDescription', domain1.metaDescription, domain2.metaDescription),
    ];

    const parityScore = this.calculateParityScore(fieldComparisons);
    const overallStatus = this.determineStatus(parityScore);

    const result: ComparisonResult = {
      url: domain1.url,
      domain1,
      domain2,
      fieldComparisons,
      parityScore,
      overallStatus,
      comparedAt: new Date()
    };

    if (domain1.sections || domain2.sections) {
      result.sectionComparisons = this.compareSections(domain1.sections || [], domain2.sections || []);
    }

    return result;
  }

  private compareSections(s1: any[], s2: any[]): any[] {
    const comparisons: any[] = [];
    const usedS2 = new Set<number>();

    // Step 1: Try exact name match first
    for (let i = 0; i < s1.length; i++) {
      const exactIdx = s2.findIndex((s, idx) => !usedS2.has(idx) && s.name === s1[i].name);
      if (exactIdx !== -1) {
        usedS2.add(exactIdx);
        const elementComparisons = this.compareElements(s1[i].elements, s2[exactIdx].elements);
        comparisons.push(this.buildSectionComparison(s1[i], s2[exactIdx], elementComparisons));
      }
    }

    // Step 2: For unmatched primary sections, try content-similarity matching
    const unmatchedS1 = s1.filter((_, i) => !comparisons.some(c => c.sourceSection === s1[i]));
    for (const section1 of unmatchedS1) {
      let bestIdx = -1;
      let bestScore = 0;

      for (let j = 0; j < s2.length; j++) {
        if (usedS2.has(j)) continue;
        const score = this.sectionSimilarity(section1, s2[j]);
        if (score > bestScore) {
          bestScore = score;
          bestIdx = j;
        }
      }

      // Accept match if similarity is above threshold (at least some content overlap)
      if (bestIdx !== -1 && bestScore >= 0.1) {
        usedS2.add(bestIdx);
        const elementComparisons = this.compareElements(section1.elements, s2[bestIdx].elements);
        comparisons.push(this.buildSectionComparison(section1, s2[bestIdx], elementComparisons));
      } else {
        comparisons.push({
          name: section1.name,
          status: 'Missing',
          sourceSection: section1,
          elementComparisons: section1.elements.map((e: any) => ({ ...this.mapElementAsPrimary(e), status: 'Missing' }))
        });
      }
    }

    // Step 3: Mark remaining unmatched s2 sections as Extra
    for (let j = 0; j < s2.length; j++) {
      if (!usedS2.has(j)) {
        comparisons.push({
          name: s2[j].name,
          status: 'Extra',
          targetSection: s2[j],
          elementComparisons: s2[j].elements.map((e: any) => ({ ...this.mapElementAsSecondary(e), status: 'Extra' }))
        });
      }
    }

    // Step 4: Add a "Full Page" rollup comparison of ALL elements from both sides
    const allPrimaryElements = s1.flatMap((s: any) => s.elements);
    const allSecondaryElements = s2.flatMap((s: any) => s.elements);
    if (allPrimaryElements.length > 0 || allSecondaryElements.length > 0) {
      const fullPageComparison = this.compareElements(allPrimaryElements, allSecondaryElements);
      const matchCount = fullPageComparison.filter(c => c.status === 'Matched').length;
      const totalCount = fullPageComparison.length;
      const matchRatio = totalCount === 0 ? 1 : matchCount / totalCount;

      let fullStatus = 'Mismatched';
      if (matchRatio >= 0.95) fullStatus = 'Matched';
      else if (matchRatio >= 0.5) fullStatus = 'Partial Match';

      comparisons.unshift({
        name: '(Full Page Comparison)',
        status: fullStatus,
        elementComparisons: fullPageComparison,
        notes: `Cross-page element comparison: ${matchCount}/${totalCount} matched (${(matchRatio * 100).toFixed(1)}%)`
      });
    }

    return comparisons;
  }

  private sectionSimilarity(s1: any, s2: any): number {
    if (!s1.elements?.length || !s2.elements?.length) return 0;

    // Compare element text content overlap using Jaccard similarity
    const getTexts = (section: any) => {
      const texts = new Set<string>();
      for (const el of section.elements) {
        if (el.value && el.value.length > 2) texts.add(el.value.toLowerCase().trim());
      }
      return texts;
    };

    const texts1 = getTexts(s1);
    const texts2 = getTexts(s2);

    if (texts1.size === 0 && texts2.size === 0) return 0;

    let intersection = 0;
    for (const t of texts1) {
      if (texts2.has(t)) intersection++;
    }

    const union = texts1.size + texts2.size - intersection;
    return union === 0 ? 0 : intersection / union;
  }

  private buildSectionComparison(s1: any, s2: any, elementComparisons: any[]) {
    const matchCount = elementComparisons.filter(c => c.status === 'Matched').length;
    const totalCount = elementComparisons.length;
    const matchRatio = totalCount === 0 ? 1 : matchCount / totalCount;

    let status = 'Mismatched';
    if (matchRatio >= 0.95) status = 'Matched';
    else if (matchRatio >= 0.5) status = 'Partial Match';

    return {
      name: s1.name + (s1.name !== s2.name ? ` ↔ ${s2.name}` : ''),
      status,
      sourceSection: s1,
      targetSection: s2,
      elementComparisons,
      notes: s1.name !== s2.name ? `Matched by content similarity (primary: "${s1.name}" ↔ secondary: "${s2.name}")` : undefined
    };
  }

  private compareElements(e1: any[], e2: any[]): any[] {
    const elementComparisons: any[] = [];
    const usedE1Final = new Set<number>();
    const usedE2Final = new Set<number>();
    const e1ToE2 = new Map<number, number>();

    // Multi-pass matching to ensure correct element pairing by content

    // Replay Pass 1: exact text + same page region (prefer same-region matches)
    for (let i = 0; i < e1.length; i++) {
      const el1 = e1[i];
      const val1 = (el1.value || '').toLowerCase().trim();
      if (!val1) continue;

      // First try same-region match
      let index2 = e2.findIndex((el2, idx) => {
        if (usedE2Final.has(idx)) return false;
        if (el2.type !== el1.type) return false;
        if (el1.pageRegion && el2.pageRegion && el1.pageRegion !== el2.pageRegion) return false;
        const val2 = (el2.value || '').toLowerCase().trim();
        return val1 === val2;
      });

      // Fallback to cross-region match only if no same-region match found
      if (index2 === -1) {
        index2 = e2.findIndex((el2, idx) => {
          if (usedE2Final.has(idx)) return false;
          if (el2.type !== el1.type) return false;
          const val2 = (el2.value || '').toLowerCase().trim();
          return val1 === val2;
        });
      }

      if (index2 !== -1) {
        usedE1Final.add(i);
        usedE2Final.add(index2);
        e1ToE2.set(i, index2);
      }
    }

    // Replay Pass 2: similarity >= 0.6, with region-aware scoring
    for (let i = 0; i < e1.length; i++) {
      if (usedE1Final.has(i)) continue;
      const el1 = e1[i];
      const val1 = (el1.value || '').trim();
      if (!val1) continue;

      let bestIdx = -1;
      let bestScore = 0;

      for (let j = 0; j < e2.length; j++) {
        if (usedE2Final.has(j)) continue;
        if (e2[j].type !== el1.type) continue;
        const val2 = (e2[j].value || '').trim();
        if (!val2) continue;

        const sim = this.calculateStringSimilarity(val1.toLowerCase(), val2.toLowerCase());
        // Boost score for same-region matches, penalize cross-region
        const regionBonus = (el1.pageRegion && e2[j].pageRegion && el1.pageRegion === e2[j].pageRegion) ? 0.1 : 0;
        const score = sim + regionBonus;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = j;
        }
      }

      // Use original similarity (without bonus) for threshold check
      if (bestIdx !== -1) {
        const actualSim = this.calculateStringSimilarity(val1.toLowerCase(), (e2[bestIdx].value || '').toLowerCase().trim());
        if (actualSim >= 0.6) {
          usedE1Final.add(i);
          usedE2Final.add(bestIdx);
          e1ToE2.set(i, bestIdx);
        }
      }
    }

    // Replay Pass 3: non-text elements by type+label
    for (let i = 0; i < e1.length; i++) {
      if (usedE1Final.has(i)) continue;
      const el1 = e1[i];
      if (el1.value && el1.value.trim()) continue;

      const index2 = e2.findIndex((el2, idx) => {
        if (usedE2Final.has(idx)) return false;
        if (el2.type !== el1.type) return false;
        return el1.label === el2.label;
      });

      if (index2 !== -1) {
        usedE1Final.add(i);
        usedE2Final.add(index2);
        e1ToE2.set(i, index2);
      }
    }

    // --- Build element comparisons from match results ---
    const typeCounters: Record<string, number> = {};

    for (let i = 0; i < e1.length; i++) {
      const el1 = e1[i];
      const typeKey = `${el1.type}:${el1.label}`;
      typeCounters[typeKey] = (typeCounters[typeKey] || 0) + 1;
      const elementIndex = typeCounters[typeKey];

      if (!e1ToE2.has(i)) {
        elementComparisons.push({
          ...this.mapElementAsPrimary(el1),
          status: 'Missing',
          primarySelector: el1.cssStyles?.selector || '',
          primaryRegion: el1.pageRegion,
          elementIndex
        });
        continue;
      }

      const index2 = e1ToE2.get(i)!;
      const el2 = e2[index2];
      const isValueMatch = el1.value === el2.value;
      // Domain-aware URL comparison: strip domain so same-path URLs on different domains match
      const isSubValueMatch = this.compareUrls(el1.subValue, el2.subValue);
      const isCrossRegion = !!(el1.pageRegion && el2.pageRegion && el1.pageRegion !== el2.pageRegion);
      const status = (isValueMatch && isSubValueMatch) ? 'Matched' : 'Mismatched';

      const cssResult = this.compareCSSStyles(el1.cssStyles, el2.cssStyles);

      elementComparisons.push({
        type: el1.type,
        label: el1.label,
        sourceValue: el1.value + (el1.subValue ? ` (${el1.subValue})` : ''),
        targetValue: el2.value + (el2.subValue ? ` (${el2.subValue})` : ''),
        status,
        technicalStatus: el2.technicalStatus || el1.technicalStatus,
        cssDiffs: cssResult.diffs,
        cssMatchPercentage: cssResult.matchPercentage,
        primarySelector: el1.cssStyles?.selector || '',
        secondarySelector: el2.cssStyles?.selector || '',
        primaryRegion: el1.pageRegion,
        secondaryRegion: el2.pageRegion,
        crossRegionMatch: isCrossRegion,
        elementIndex
      });
    }

    // Mark unmatched e2 elements as Extra
    e2.forEach((el2, idx) => {
      if (!usedE2Final.has(idx)) {
        elementComparisons.push({
          ...this.mapElementAsSecondary(el2),
          status: 'Extra',
          secondarySelector: el2.cssStyles?.selector || ''
        });
      }
    });

    return elementComparisons;
  }

  private mapElementAsPrimary(el: any) {
    return {
      type: el.type,
      label: el.label,
      sourceValue: el.value + (el.subValue ? ` (${el.subValue})` : ''),
      targetValue: '',
      technicalStatus: el.technicalStatus
    };
  }

  private mapElementAsSecondary(el: any) {
    return {
      type: el.type,
      label: el.label,
      sourceValue: '',
      targetValue: el.value + (el.subValue ? ` (${el.subValue})` : ''),
      technicalStatus: el.technicalStatus
    };
  }

  private compareCSSStyles(
    css1?: CSSStyleData,
    css2?: CSSStyleData
  ): { diffs: CSSPropertyDiff[]; matchPercentage: number } {
    if (!css1 && !css2) return { diffs: [], matchPercentage: 100 };
    if (!css1 || !css2) return { diffs: [], matchPercentage: 0 };

    const propertyMap: { key: keyof CSSStyleData; category: CSSPropertyDiff['category'] }[] = [
      // Layout
      { key: 'display', category: 'layout' },
      { key: 'position', category: 'layout' },
      { key: 'width', category: 'layout' },
      { key: 'height', category: 'layout' },
      { key: 'margin', category: 'layout' },
      { key: 'padding', category: 'layout' },
      // Typography
      { key: 'fontFamily', category: 'typography' },
      { key: 'fontSize', category: 'typography' },
      { key: 'fontWeight', category: 'typography' },
      { key: 'color', category: 'typography' },
      { key: 'lineHeight', category: 'typography' },
      { key: 'textAlign', category: 'typography' },
      { key: 'textDecoration', category: 'typography' },
      { key: 'textTransform', category: 'typography' },
      { key: 'letterSpacing', category: 'typography' },
      // Visual
      { key: 'backgroundColor', category: 'visual' },
      { key: 'backgroundImage', category: 'visual' },
      { key: 'border', category: 'visual' },
      { key: 'borderRadius', category: 'visual' },
      { key: 'boxShadow', category: 'visual' },
      { key: 'opacity', category: 'visual' },
      // Flexbox
      { key: 'flexDirection', category: 'flexbox' },
      { key: 'justifyContent', category: 'flexbox' },
      { key: 'alignItems', category: 'flexbox' },
      { key: 'gap', category: 'flexbox' },
    ];

    const diffs: CSSPropertyDiff[] = [];
    let matchCount = 0;
    let totalCount = 0;

    for (const { key, category } of propertyMap) {
      const v1 = this.normalizeCSSValue(String(css1[key] || ''));
      const v2 = this.normalizeCSSValue(String(css2[key] || ''));

      // Skip if both are empty
      if (!v1 && !v2) continue;

      // Skip width/height when one is 'auto' — computed values differ by rendering context, not a real CSS issue
      if ((key === 'width' || key === 'height') && (v1 === 'auto' || v2 === 'auto')) continue;

      // Skip lineHeight comparison when it just mirrors fontSize (browser default behavior)
      if (key === 'lineHeight') {
        const fs1 = this.normalizeCSSValue(String(css1.fontSize || ''));
        const fs2 = this.normalizeCSSValue(String(css2.fontSize || ''));
        if (v1 === fs1 && v2 === fs2) continue;
      }

      totalCount++;
      const match = v1 === v2;
      if (match) matchCount++;

      diffs.push({
        property: key,
        category,
        primaryValue: String(css1[key] || ''),
        secondaryValue: String(css2[key] || ''),
        match
      });
    }

    const matchPercentage = totalCount === 0 ? 100 : Math.round((matchCount / totalCount) * 100);
    return { diffs, matchPercentage };
  }

  private normalizeCSSValue(value: string): string {
    if (!value) return '';
    // Normalize whitespace
    let v = value.trim().replace(/\s+/g, ' ');
    // Normalize rgb/rgba color formats (ignore minor rounding)
    v = v.replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(,\s*[\d.]+\s*)?\)/g,
      (_, r, g, b, a) => a ? `rgba(${r},${g},${b}${a.trim()})` : `rgb(${r},${g},${b})`);
    // Normalize 'none' variants
    if (v === '0px' || v === '0' || v === 'none 0px' || v === '0px none') v = 'none';
    // Normalize Next.js/Webpack font-family hashes (e.g., __Figtree_689e3f -> Figtree)
    v = v.replace(/__([A-Za-z]+)_[a-f0-9]+/g, '$1');
    // Normalize font-family fallback lists: strip fallback fonts after first, compare base font only
    if (v.includes(',')) {
      const fonts = v.split(',').map(f => f.trim().replace(/["']/g, ''));
      v = fonts[0]; // Use primary font only for comparison
    }
    // Normalize zero borders: "0px solid rgb(...)" and "0px none rgb(...)" are visually identical
    if (v.match(/^0px\s+(none|solid|dotted|dashed)\s+/)) {
      v = v.replace(/^0px\s+(none|solid|dotted|dashed)\s+/, '0px none ');
    }
    return v.toLowerCase();
  }

  /**
   * Compare two URLs by stripping the domain, so same-path links on different domains match.
   * Non-URL strings are compared directly.
   */
  private compareUrls(url1?: string, url2?: string): boolean {
    if (url1 === url2) return true;
    if (!url1 || !url2) return !url1 && !url2;
    try {
      const u1 = new URL(url1);
      const u2 = new URL(url2);
      // Compare pathname + search + hash only (ignore domain)
      return u1.pathname === u2.pathname && u1.search === u2.search && u1.hash === u2.hash;
    } catch {
      // Not valid URLs, compare as strings
      return url1 === url2;
    }
  }

  private compareStringField(fieldName: string, val1: string, val2: string): FieldComparison {
    const v1 = val1 || '';
    const v2 = val2 || '';
    
    if (v1 === v2) {
      return { fieldName, match: true, value1: v1, value2: v2, similarity: 1.0 };
    }

    const similarity = this.calculateStringSimilarity(v1, v2);
    return {
      fieldName,
      match: false,
      value1: v1,
      value2: v2,
      similarity,
      difference: `Strings differ (Similarity: ${(similarity * 100).toFixed(1)}%)`
    };
  }

  private compareArrayField(fieldName: string, arr1: string[], arr2: string[]): FieldComparison {
    if (arr1.length === 0 && arr2.length === 0) {
      return { fieldName, match: true, value1: arr1, value2: arr2, similarity: 1.0 };
    }

    if (JSON.stringify(arr1) === JSON.stringify(arr2)) {
      return { fieldName, match: true, value1: arr1, value2: arr2, similarity: 1.0 };
    }

    const set1 = new Set(arr1);
    const set2 = new Set(arr2);
    
    let intersection = 0;
    for (const item of set1) {
      if (set2.has(item)) intersection++;
    }

    const union = set1.size + set2.size - intersection;
    const similarity = union === 0 ? 0 : intersection / union;

    return {
      fieldName,
      match: false,
      value1: arr1,
      value2: arr2,
      similarity,
      difference: `Arrays differ. Domain 1 has ${arr1.length} items, Domain 2 has ${arr2.length} items.`
    };
  }

  private comparePriceField(fieldName: string, p1: Price | null, p2: Price | null): FieldComparison {
    if (!p1 && !p2) {
      return { fieldName, match: true, value1: null, value2: null, similarity: 1.0 };
    }

    if (!p1 || !p2) {
      return {
        fieldName,
        match: false,
        value1: p1,
        value2: p2,
        similarity: 0.0,
        difference: `Price missing on one domain. Domain 1: ${p1?.rawText || 'None'}, Domain 2: ${p2?.rawText || 'None'}`
      };
    }

    if (p1.value === p2.value && p1.currency === p2.currency) {
      return { fieldName, match: true, value1: p1, value2: p2, similarity: 1.0 };
    }

    return {
      fieldName,
      match: false,
      value1: p1,
      value2: p2,
      similarity: 0.0,
      difference: `Price mismatch: ${p1.rawText} vs ${p2.rawText}`
    };
  }

  private compareImageField(fieldName: string, img1: string[], img2: string[]): FieldComparison {
    const similarity = calculateImageArraySimilarity(img1, img2);
    const match = similarity === 1.0;
    
    return {
      fieldName,
      match,
      value1: img1,
      value2: img2,
      similarity,
      difference: match ? undefined : `Image arrays differ. Similarity: ${(similarity * 100).toFixed(1)}%`
    };
  }

  private calculateStringSimilarity(s1: string, s2: string): number {
    if (s1 === s2) return 1.0;
    if (!s1 || !s2) return 0.0;

    // Simple Levenshtein distance based similarity
    const len1 = s1.length;
    const len2 = s2.length;
    const matrix: number[][] = Array(len1 + 1).fill(null).map(() => Array(len2 + 1).fill(0));

    for (let i = 0; i <= len1; i++) matrix[i][0] = i;
    for (let j = 0; j <= len2; j++) matrix[0][j] = j;

    for (let i = 1; i <= len1; i++) {
      for (let j = 1; j <= len2; j++) {
        const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
        matrix[i][j] = Math.min(
          matrix[i - 1][j] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j - 1] + cost
        );
      }
    }

    const distance = matrix[len1][len2];
    const maxLength = Math.max(len1, len2);
    return Math.max(0, 1 - distance / maxLength);
  }

  private calculateParityScore(fieldComparisons: FieldComparison[]): number {
    let totalScore = 0;
    let totalWeight = 0;

    for (const comp of fieldComparisons) {
      const weight = this.fieldWeights[comp.fieldName] || 0;
      if (weight > 0) {
        totalWeight += weight;
        const sim = comp.similarity !== undefined ? comp.similarity : (comp.match ? 1.0 : 0.0);
        totalScore += sim * weight;
      }
    }

    if (totalWeight === 0) return 100;
    return (totalScore / totalWeight) * 100;
  }

  private determineStatus(score: number): 'match' | 'partial' | 'mismatch' {
    if (score >= this.parityThreshold) return 'match';
    if (score >= 50) return 'partial';
    return 'mismatch';
  }
}
