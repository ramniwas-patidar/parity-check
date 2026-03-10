# Website Parity Checker

An automated system that compares web pages between two domains to detect content inconsistencies. The system crawls pages using a headless browser, extracts structured data (title, H1, price, description, images, meta tags), compares the data between domains, and generates detailed reports with AI-powered analysis.

## Features

- **Automated Crawling**: Uses Playwright for headless browser automation
- **Structured Data Extraction**: Extracts title, H1, price, description, images, and meta tags
- **Intelligent Comparison**: Calculates parity scores with configurable field weights
- **AI-Powered Analysis**: Uses Claude API for intelligent difference analysis with batching
- **Visual Comparison**: Pixel-by-pixel screenshot comparison
- **Flexible Reporting**: Outputs to CSV or Google Sheets with conditional formatting
- **Alert System**: Slack and email notifications for detected mismatches
- **Scheduled Execution**: Run parity checks on a cron schedule
- **Authentication Support**: Handles pages behind login walls (cookies, headers, login flow)

## Installation

```bash
npm install
```

## Configuration

1. Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

2. Edit `.env` and configure your settings:
   - Set your Claude API key
   - Configure primary and secondary domains
   - Set URL source (sitemap or manual list)
   - Configure report format and output path
   - Enable alerts if needed

## Usage

### Build the project

```bash
npm run build
```

### Run a parity check

```bash
npm start
```

### Development mode

```bash
npm run dev
```

### Run tests

```bash
npm test
```

### Run tests with coverage

```bash
npm run test:coverage
```

### Lint code

```bash
npm run lint
```

### Format code

```bash
npm run format
```

## Project Structure

```
website-parity-checker/
├── src/
│   ├── components/       # Core components (Crawler, Extractor, Comparator, etc.)
│   ├── models/          # TypeScript interfaces and data models
│   ├── utils/           # Utility functions
│   ├── parity-checker.ts # Main orchestrator
│   └── cli.ts           # CLI entry point
├── tests/               # Test files
├── reports/             # Generated reports (gitignored)
├── .env                 # Environment variables (gitignored)
└── .env.example         # Example environment configuration
```

## Requirements

- Node.js >= 18.0.0
- Claude API key
- Google Sheets API credentials (optional, for Google Sheets output)

## License

MIT
