import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { startMockApi, MESSAGES } from './mock-api.mjs';

const API = 'https://api.nutritrainer.com.br/api/public/contact';
const WHATSAPP = 'https://wa.me/5541996764530';
const SMART = 'https://smart.nutritrainer.com.br/';

let mock;

test.beforeAll(async () => {
  mock = await startMockApi();
});

test.afterAll(async () => {
  await mock.close();
});

test.beforeEach(async ({ context }) => {
  // Nada sai para a internet: qualquer pedido externo sem rota própria é bloqueado.
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort('blockedbyclient'));
});

/** Manda as chamadas da API real para a API simulada local, no modo pedido. */
async function useMockApi(page, mode) {
  await page.route(API, async (route) => {
    const response = await route.fetch({ url: `${mock.url}/api/public/contact?mode=${mode}` });
    await route.fulfill({ response });
  });
}

async function fillValidForm(page, { email = 'maria@example.com', phone = '(41) 99999-0000' } = {}) {
  await page.getByLabel('Nome', { exact: true }).fill('Maria Souza');
  if (email !== null) await page.getByLabel('E-mail', { exact: true }).fill(email);
  if (phone !== null) await page.getByLabel('Celular com DDD', { exact: true }).fill(phone);
  await page.getByLabel('Mensagem', { exact: true }).fill('Quero saber como funciona o plano online.');
}

const status = (page) => page.locator('#cf-status');
const submit = (page) => page.getByRole('button', { name: /Enviar mensagem|Enviando/ });

test.describe('formulário de contato', () => {
  test('202: mostra sucesso, limpa o formulário e envia o JSON combinado', async ({ page }) => {
    await useMockApi(page, 'ok');
    await page.goto('/');
    await expect(submit(page)).toBeEnabled();
    const before = mock.requests.length;

    await fillValidForm(page);
    await submit(page).click();

    await expect(status(page)).toHaveText('Mensagem enviada! Vamos responder pelo contato que você deixou.');
    await expect(status(page)).toHaveClass(/status-success/);
    await expect(page.getByLabel('Nome', { exact: true })).toHaveValue('');
    await expect(submit(page)).toBeEnabled();

    expect(mock.requests.length).toBe(before + 1);
    const { body, headers } = mock.requests.at(-1);
    expect(headers['content-type']).toContain('application/json');
    expect(Object.keys(body).sort()).toEqual(['elapsedMs', 'email', 'message', 'name', 'phone', 'website']);
    expect(body).toMatchObject({
      name: 'Maria Souza',
      email: 'maria@example.com',
      phone: '41999990000',
      message: 'Quero saber como funciona o plano online.',
      website: '',
    });
    expect(Number.isInteger(body.elapsedMs)).toBe(true);
    expect(body.elapsedMs).toBeGreaterThan(0);
  });

  test('202 só com celular: não manda o campo de e-mail', async ({ page }) => {
    await useMockApi(page, 'ok');
    await page.goto('/');
    await fillValidForm(page, { email: null, phone: '+55 41 99999-0000' });
    await submit(page).click();
    await expect(status(page)).toHaveClass(/status-success/);
    const { body } = mock.requests.at(-1);
    expect(body).not.toHaveProperty('email');
    expect(body.phone).toBe('5541999990000');
  });

  test('400: mostra a primeira mensagem de erro da API', async ({ page }) => {
    await useMockApi(page, 'validation');
    await page.goto('/');
    await fillValidForm(page);
    await submit(page).click();
    await expect(status(page)).toHaveText(MESSAGES.validation);
    await expect(status(page)).toHaveClass(/status-error/);
    await expect(page.getByLabel('Nome', { exact: true })).toHaveValue('Maria Souza');
  });

  test('429: mostra a mensagem da API e sugere o WhatsApp', async ({ page }) => {
    await useMockApi(page, 'ratelimit');
    await page.goto('/');
    await fillValidForm(page);
    await submit(page).click();
    await expect(status(page)).toContainText(MESSAGES.ratelimit);
    await expect(status(page).getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', new RegExp(`^${WHATSAPP}`));
  });

  test('503 CONTACT_DISABLED: formulário indisponível, fale pelo WhatsApp', async ({ page }) => {
    await useMockApi(page, 'disabled');
    await page.goto('/');
    await fillValidForm(page);
    await submit(page).click();
    await expect(status(page)).toHaveText('Formulário indisponível agora; fale pelo WhatsApp.');
    await expect(status(page).getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', new RegExp(`^${WHATSAPP}`));
  });

  test('erro de rede: sugere o WhatsApp', async ({ page }) => {
    await page.route(API, (route) => route.abort('internetdisconnected'));
    await page.goto('/');
    await fillValidForm(page);
    await submit(page).click();
    await expect(status(page)).toContainText('fale pelo WhatsApp');
    await expect(status(page).getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', new RegExp(`^${WHATSAPP}`));
    await expect(submit(page)).toBeEnabled();
  });

  test('o botão fica desativado durante o envio', async ({ page }) => {
    await useMockApi(page, 'slow');
    await page.goto('/');
    await fillValidForm(page);
    const before = mock.requests.length;
    await submit(page).click();
    await expect(submit(page)).toBeDisabled();
    await expect(submit(page)).toHaveText('Enviando…');
    await expect(page.locator('#contact-form')).toHaveAttribute('aria-busy', 'true');
    await expect(status(page)).toHaveClass(/status-success/);
    await expect(submit(page)).toBeEnabled();
    await expect(submit(page)).toHaveText('Enviar mensagem');
    expect(mock.requests.length).toBe(before + 1);
  });

  test('validação no navegador: erros ligados aos campos e nada é enviado', async ({ page }) => {
    let calls = 0;
    await page.route(API, (route) => { calls += 1; return route.abort(); });
    await page.goto('/');
    await submit(page).click();

    const name = page.getByLabel('Nome', { exact: true });
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toBeFocused();
    await expect(name).toHaveAccessibleDescription('Informe seu nome.');
    await expect(page.getByLabel('E-mail', { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Celular com DDD', { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('E-mail', { exact: true })).toHaveAccessibleDescription(/Informe um e-mail ou um celular/);
    await expect(page.getByLabel('Mensagem', { exact: true })).toHaveAccessibleDescription(/pelo menos 10 caracteres/);

    // Celular curto e e-mail inválido
    await page.getByLabel('E-mail', { exact: true }).fill('maria@');
    await page.getByLabel('Celular com DDD', { exact: true }).fill('4199');
    await submit(page).click();
    await expect(page.locator('#cf-contact-error')).toContainText('Confira o e-mail');
    await expect(page.locator('#cf-contact-error')).toContainText('Confira o celular');

    // Corrigindo, a mensagem some
    await name.fill('Maria');
    await expect(name).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#cf-name-error')).toBeHidden();
    expect(calls).toBe(0);
  });

  test('campo-isca fica fora da tela e fora da ordem do Tab', async ({ page }) => {
    await page.goto('/');
    const hp = page.locator('#cf-website');
    await expect(hp).toHaveAttribute('tabindex', '-1');
    const box = await hp.boundingBox();
    expect(box === null || box.x + box.width < 0).toBe(true);
  });

  test('sem JavaScript: formulário desativado, aviso visível e WhatsApp funcionando', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort('blockedbyclient'));
    const page = await context.newPage();
    await page.goto('http://127.0.0.1:4173/');
    await expect(page.locator('#contact-fields')).toHaveAttribute('disabled', '');
    await expect(page.getByLabel('Mensagem', { exact: true })).toBeDisabled();
    await expect(submit(page)).toBeDisabled();
    // O motor de texto do Playwright ignora <noscript>; conferimos o elemento direto.
    const notice = page.locator('noscript p');
    await expect(notice).toHaveText('O formulário precisa de JavaScript ativado. Fale com a gente pelo WhatsApp.');
    expect((await notice.boundingBox()).height).toBeGreaterThan(0);
    await expect(page.getByRole('link', { name: 'Falar no WhatsApp' })).toHaveAttribute('href', new RegExp(`^${WHATSAPP}\\?text=`));
    await expect(page.getByRole('link', { name: /Conhecer o plano online/ })).toHaveAttribute('href', SMART);
    await context.close();
  });
});

test.describe('layout', () => {
  // 1366x657: área útil de um notebook 1366x768 com as barras do navegador.
  for (const size of [{ width: 1366, height: 768 }, { width: 1366, height: 657 }, { width: 1920, height: 1080 }, { width: 1280, height: 720 }]) {
    test(`desktop ${size.width}x${size.height}: cabe na tela sem rolar`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      const m = await page.evaluate(() => ({
        sh: document.documentElement.scrollHeight,
        sw: document.documentElement.scrollWidth,
        h: innerHeight,
        w: innerWidth,
      }));
      expect(m.sh).toBeLessThanOrEqual(m.h);
      expect(m.sw).toBeLessThanOrEqual(m.w);
    });
  }

  for (const size of [{ width: 1366, height: 768 }, { width: 1366, height: 657 }]) {
    test(`desktop ${size.width}x${size.height} com os erros do formulário abertos: continua sem rolar`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await submit(page).click();
      await expect(page.locator('#cf-message-error')).toBeVisible();
      const sh = await page.evaluate(() => document.documentElement.scrollHeight);
      expect(sh).toBeLessThanOrEqual(size.height);
    });
  }

  for (const size of [{ width: 390, height: 664 }, { width: 360, height: 640 }, { width: 412, height: 823 }]) {
    test(`celular ${size.width}x${size.height}: o essencial aparece sem rolar`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      for (const locator of [
        page.getByRole('heading', { level: 1 }),
        page.getByRole('link', { name: /Conhecer o plano online/ }),
        page.getByRole('link', { name: 'Falar no WhatsApp' }),
      ]) {
        const box = await locator.boundingBox();
        expect(box.y + box.height).toBeLessThanOrEqual(size.height);
      }
      const sw = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(sw).toBeLessThanOrEqual(size.width);
    });
  }
});

test.describe('SEO e arquivos do site', () => {
  test('título, descrição, canonical, um h1 e JSON-LD', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Nutritrainer: nutricionista online, dieta e treino personalizados');
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://nutritrainer.com.br/');
    const description = await page.locator('meta[name="description"]').getAttribute('content');
    expect(description.length).toBeGreaterThan(100);
    expect(description.length).toBeLessThanOrEqual(165);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://nutritrainer.com.br/og.png');

    const jsonld = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
    const types = jsonld['@graph'].map((item) => item['@type']);
    expect(types).toEqual(['Organization', 'WebSite']);
    const org = jsonld['@graph'][0];
    expect(org.sameAs).toHaveLength(2);
    expect(org.contactPoint[0].url).toBe(WHATSAPP);
  });

  test('aviso de privacidade aponta para a seção do formulário na política', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.privacy a')).toHaveAttribute('href', 'https://nutri-trainer.github.io/nutri-term/#formulario-de-contato');
  });

  test('robots.txt, sitemap.xml, og.png, ícones e CNAME', async ({ request }) => {
    expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap: https://nutritrainer.com.br/sitemap.xml');
    expect(await (await request.get('/sitemap.xml')).text()).toContain('<loc>https://nutritrainer.com.br/</loc>');
    for (const path of ['/og.png', '/favicon.ico', '/apple-touch-icon.png', '/assets/icon-192.png', '/assets/logo-320.webp', '/assets/logo-400.webp']) {
      expect((await request.get(path)).status(), path).toBe(200);
    }
    const cname = await readFile(new URL('../CNAME', import.meta.url), 'utf8');
    expect(cname.trim()).toBe('nutritrainer.com.br');
  });

  test('404.html: página de erro com links e noindex', async ({ page }) => {
    const response = await page.goto('/pagina-que-nao-existe');
    expect(response.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Página não encontrada');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    await expect(page.getByRole('link', { name: 'Ir para a página inicial' })).toHaveAttribute('href', '/');
  });
});
