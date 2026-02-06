# Firecrawl Coupon Finder

A Chrome extension that uses [Firecrawl's](https://firecrawl.dev) AI Agent to automatically find coupon and promo codes for any website. Right-click a coupon input field on any checkout page and let Firecrawl scour the web for working discount codes.

## Features

- Right-click any coupon input field and select **"Search for coupons with Firecrawl"**
- AI agent searches coupon aggregators, deal forums, and retailer promotions
- Each coupon shows a reliability score, discount amount, and description
- One-click to apply a coupon directly into the input field
- Results are cached per website so repeat visits are instant
- Light and dark mode (follows your system preference)

---

## Prerequisites

### 1. Install Node.js and npm

Node.js includes npm (the package manager) automatically.

**macOS:**

```bash
# Option A: Download the installer from https://nodejs.org (pick the LTS version)

# Option B: Using Homebrew
brew install node
```

**Windows:**

Download and run the installer from [https://nodejs.org](https://nodejs.org) (pick the LTS version). Make sure "Add to PATH" is checked during installation.

**Linux (Ubuntu/Debian):**

```bash
curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
sudo apt-get install -y nodejs
```

Verify the installation by opening a terminal and running:

```bash
node --version   # should print something like v20.x.x
npm --version    # should print something like 10.x.x
```

### 2. Get a Firecrawl API Key

1. Go to [https://www.firecrawl.dev](https://www.firecrawl.dev) and create an account
2. Navigate to [https://www.firecrawl.dev/app/api-keys](https://www.firecrawl.dev/app/api-keys)
3. Create a new API key and copy it (it starts with `fc-`)

---

## Build the Extension

Open a terminal, navigate to the project folder, and run:

```bash
# 1. Install dependencies
npm install

# 2. Build the production extension
npx plasmo build
```

This creates the extension in `build/chrome-mv3-prod/`.

---

## Install in Chrome

1. Open Chrome and go to `chrome://extensions` (type it in the address bar)

2. Turn on **Developer mode** using the toggle in the top-right corner

3. Click **"Load unpacked"** in the top-left

4. In the file picker, navigate to this project folder and select:
   ```
   build/chrome-mv3-prod
   ```

5. The extension should now appear in your extensions list with the Firecrawl icon

6. **(Recommended)** Click the puzzle piece icon in Chrome's toolbar and pin the **Firecrawl Coupon Finder** extension for easy access

---

## Setup

1. Click the Firecrawl extension icon in your Chrome toolbar — this opens the side panel
2. Click the **gear icon** in the top-right of the side panel
3. Paste your Firecrawl API key (the `fc-...` key from earlier) and click **Save**

---

## Usage

1. Go to any website's checkout or cart page that has a coupon/promo code input field

2. **Right-click** on the coupon input field

3. Select **"Search for coupons with Firecrawl"** from the context menu

4. The side panel opens and the Firecrawl AI agent searches the web for valid codes

5. When results appear, you can:
   - Click **"Add Coupon"** to paste the code directly into the input field
   - Click the **code itself** to copy it to your clipboard
   - Click the **trash icon** to remove a coupon you don't want
   - Click **"Search Again"** to find fresh results (clears the cache for that site)

Results are cached per website, so the next time you visit the same site the coupons load instantly.

---

## Development

To run with hot-reload during development:

```bash
npm run dev
```

Then load `build/chrome-mv3-dev` as an unpacked extension. The extension will auto-reload when you edit source files.

> **Note:** The dev build injects hot-reload scripts into pages which may show console errors. This is normal and does not happen in the production build.

---

## Project Structure

```
src/
├── sidepanel.tsx              # Side panel entry point
├── background.ts              # Context menu + side panel + script injection
├── style.css                  # Tailwind CSS + Firecrawl theme variables
├── components/
│   └── SidePanel.tsx          # Main UI (search, results, settings)
└── lib/
    ├── firecrawl.ts           # Firecrawl /agent API client
    ├── storage.ts             # Chrome storage utilities
    └── utils.ts               # Tailwind class merge helper
```

## License

ISC
