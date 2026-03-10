const { chromium } = require('playwright');

const PROD_URL = 'https://www.plixkids.com/';
const DEV_URL = 'https://store.plixkids.com/';

async function extractHeadings(page, url) {
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
  // Allow dynamic content to render
  await page.waitForTimeout(3000);

  const headings = await page.evaluate(() => {
    const results = [];
    const els = document.querySelectorAll('h1, h2, h3, h4');

    els.forEach((el, index) => {
      // Find nearest parent with a class
      let nearestClassParent = el.parentElement;
      while (nearestClassParent && (!nearestClassParent.className || typeof nearestClassParent.className !== 'string' || nearestClassParent.className.trim() === '')) {
        nearestClassParent = nearestClassParent.parentElement;
      }

      // Find the section/container (look for section, article, div with class)
      let section = el.closest('section') || el.closest('article');
      if (!section) {
        section = nearestClassParent;
      }

      const rect = el.getBoundingClientRect();

      results.push({
        index,
        tag: el.tagName.toLowerCase(),
        text: el.textContent.trim().substring(0, 120),
        parentClass: el.parentElement ? (el.parentElement.className || '').toString().substring(0, 100) : '',
        parentId: el.parentElement ? (el.parentElement.id || '') : '',
        parentTag: el.parentElement ? el.parentElement.tagName.toLowerCase() : '',
        sectionClass: nearestClassParent ? (nearestClassParent.className || '').toString().substring(0, 100) : '',
        sectionTag: section ? section.tagName.toLowerCase() : '',
        sectionId: section ? (section.id || '') : '',
        top: Math.round(rect.top + window.scrollY),
        visible: rect.width > 0 && rect.height > 0,
        computedFontSize: getComputedStyle(el).fontSize,
        computedColor: getComputedStyle(el).color,
      });
    });

    return results;
  });

  return headings;
}

function printHeadings(label, headings) {
  console.log(`\n${'='.repeat(100)}`);
  console.log(`  ${label} — ${headings.length} headings found`);
  console.log('='.repeat(100));

  headings.forEach((h) => {
    const vis = h.visible ? '' : ' [HIDDEN]';
    console.log(`\n  [${h.index}] <${h.tag}>${vis}  (top: ${h.top}px, font: ${h.computedFontSize}, color: ${h.computedColor})`);
    console.log(`      Text:    "${h.text}"`);
    console.log(`      Parent:  <${h.parentTag}> class="${h.parentClass}" id="${h.parentId}"`);
    console.log(`      Section: <${h.sectionTag}> class="${h.sectionClass}" id="${h.sectionId}"`);
  });
}

function printComparison(prodHeadings, devHeadings) {
  console.log(`\n\n${'#'.repeat(100)}`);
  console.log('  SIDE-BY-SIDE COMPARISON');
  console.log('#'.repeat(100));

  // Group by tag
  const tags = ['h1', 'h2', 'h3', 'h4'];
  for (const tag of tags) {
    const prodOfTag = prodHeadings.filter(h => h.tag === tag);
    const devOfTag = devHeadings.filter(h => h.tag === tag);

    if (prodOfTag.length === 0 && devOfTag.length === 0) continue;

    console.log(`\n  --- <${tag}> tags: PROD=${prodOfTag.length}, DEV=${devOfTag.length} ---`);

    const maxLen = Math.max(prodOfTag.length, devOfTag.length);
    for (let i = 0; i < maxLen; i++) {
      const p = prodOfTag[i];
      const d = devOfTag[i];
      const pText = p ? `"${p.text.substring(0, 50)}"` : '(none)';
      const dText = d ? `"${d.text.substring(0, 50)}"` : '(none)';
      const pInfo = p ? `[top:${p.top}px] sec="${(p.sectionClass || '').substring(0, 30)}"` : '';
      const dInfo = d ? `[top:${d.top}px] sec="${(d.sectionClass || '').substring(0, 30)}"` : '';

      const match = p && d && p.text === d.text ? ' ✓ MATCH' : p && d ? ' ✗ DIFF' : ' ✗ MISSING';

      console.log(`    ${String(i).padStart(2)}  PROD: ${pText.padEnd(55)} ${pInfo}`);
      console.log(`        DEV:  ${dText.padEnd(55)} ${dInfo}${match}`);
    }
  }

  // Text-based matching
  console.log(`\n\n  --- TEXT MATCH ANALYSIS ---`);
  const prodTexts = new Set(prodHeadings.map(h => `${h.tag}::${h.text}`));
  const devTexts = new Set(devHeadings.map(h => `${h.tag}::${h.text}`));

  const onlyProd = [...prodTexts].filter(t => !devTexts.has(t));
  const onlyDev = [...devTexts].filter(t => !prodTexts.has(t));
  const both = [...prodTexts].filter(t => devTexts.has(t));

  console.log(`\n  Headings on BOTH sites (${both.length}):`);
  both.forEach(t => console.log(`    ${t}`));

  console.log(`\n  Headings ONLY on PROD (${onlyProd.length}):`);
  onlyProd.forEach(t => console.log(`    ${t}`));

  console.log(`\n  Headings ONLY on DEV (${onlyDev.length}):`);
  onlyDev.forEach(t => console.log(`    ${t}`));
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });

  try {
    console.log('Crawling PROD:', PROD_URL);
    const prodPage = await context.newPage();
    const prodHeadings = await extractHeadings(prodPage, PROD_URL);
    printHeadings(`PROD — ${PROD_URL}`, prodHeadings);

    console.log('\nCrawling DEV:', DEV_URL);
    const devPage = await context.newPage();
    const devHeadings = await extractHeadings(devPage, DEV_URL);
    printHeadings(`DEV — ${DEV_URL}`, devHeadings);

    printComparison(prodHeadings, devHeadings);
  } catch (err) {
    console.error('Error:', err);
  } finally {
    await browser.close();
  }
})();
