import { chromium as chromiumExtra } from "playwright-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Browser, BrowserContext, Page, Route } from "playwright";
import { config } from "../config";

chromiumExtra.use(StealthPlugin());

const LOCALE = "en-US";
const TIMEZONE = "America/Chicago";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const VIEWPORT = { width: 1366, height: 900 };

const BLOCKED_RESOURCE_TYPES = new Set(["image", "media", "font"]);
const BLOCKED_URL_PATTERNS = [/gstatic\.com\/mapfiles/, /khms\d?\.googleapis\.com/, /maps\.googleapis\.com\/maps\/vt/];

async function blockUnneededRequests(route: Route) {
  const request = route.request();
  if (BLOCKED_RESOURCE_TYPES.has(request.resourceType())) {
    return route.abort();
  }
  const url = request.url();
  if (BLOCKED_URL_PATTERNS.some((pattern) => pattern.test(url))) {
    return route.abort();
  }
  return route.continue();
}

export function randomDelay(minMs = config.minDelayMs, maxMs = config.maxDelayMs): Promise<void> {
  const delay = minMs + Math.random() * (maxMs - minMs);
  return new Promise((resolve) => setTimeout(resolve, delay));
}

export function isBlockedUrl(url: string): boolean {
  return /google\.com\/sorry\//.test(url);
}

export class BrowserSession {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private pagesOpenedInContext = 0;

  async launch(): Promise<void> {
    this.browser = await chromiumExtra.launch({ headless: config.headless });
    await this.recycleContext();
  }

  async recycleContext(): Promise<void> {
    if (!this.browser) throw new Error("Browser not launched");
    if (this.context) {
      await this.context.close();
    }
    this.context = await this.browser.newContext({
      locale: LOCALE,
      timezoneId: TIMEZONE,
      userAgent: USER_AGENT,
      viewport: VIEWPORT,
    });
    this.pagesOpenedInContext = 0;
  }

  async newPage(): Promise<Page> {
    if (!this.context) throw new Error("Browser session not launched");
    if (this.pagesOpenedInContext >= config.contextRecycleAfter) {
      await this.recycleContext();
    }
    const page = await this.context.newPage();
    await page.route("**/*", blockUnneededRequests);
    this.pagesOpenedInContext += 1;
    return page;
  }

  async close(): Promise<void> {
    await this.context?.close();
    await this.browser?.close();
    this.context = null;
    this.browser = null;
  }
}
