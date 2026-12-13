const {simpleSitemapAndIndex} = require('sitemap');
const path = require('path');
const fs = require('fs');
const {basePath, canonicalOrigin} = require('../base-path.json');

const baseDir = path.resolve(__dirname, '..');

const withBase = relPath => basePath + relPath.replace(/^\/+/, '');

// The UI language is chosen client-side (?lang=) on the same page, so there are no per-language URLs to list as hreflang alternates.
const lastmod = new Date();
const sourceData = ['/', '/about/contribute/', '/legal/licenses/', '/legal/terms/', '/legal/privacy/'].map(url => ({
  url: withBase(url),
  lastmod,
}));

async function main() {
  const buildDir = `${baseDir}${path.sep}dist${path.sep}sign-translate${path.sep}browser${path.sep}`;

  // writes sitemaps and index out to the destination you provide.
  await simpleSitemapAndIndex({
    hostname: canonicalOrigin,
    publicBasePath: basePath,
    destinationDir: buildDir,
    sourceData,
    gzip: false,
  });

  // Append the docs sitemap to the sitemap index.
  const sitemapIndex = `${buildDir}sitemap-index.xml`;
  const sitemapIndexContent = String(fs.readFileSync(sitemapIndex, 'utf8'));
  const tagIndex = sitemapIndexContent.indexOf('</sitemapindex>');
  const preText = sitemapIndexContent.slice(0, tagIndex);
  const postText = sitemapIndexContent.slice(tagIndex);
  const docsSitemap = `${canonicalOrigin}${withBase('/docs/sitemap.xml')}`;

  const newSitemap = `${preText}<sitemap><loc>${docsSitemap}</loc></sitemap>${postText}`;
  fs.writeFileSync(sitemapIndex, newSitemap, 'utf8');
}

main()
  .then(() => process.exit(0))
  .catch(error => {
    console.error(error);
    process.exit(1);
  });
