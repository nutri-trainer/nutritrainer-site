import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { startMockApi, MESSAGES } from './mock-api.mjs';

const API = 'https://api.nutritrainer.com.br/api/public/contact';
const WHATSAPP = 'https://wa.me/5541996764530';
const SMART = 'https://smart.nutritrainer.com.br/';
const CONFIG_FILE = new URL('../assets/config.js', import.meta.url);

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

/** Manda as chamadas da API real para a API simulada local, no modo pedido. Guarda os cabeçalhos enviados. */
async function useMockApi(page, mode) {
  const sent = [];
  await page.route(API, async (route) => {
    sent.push(await route.request().allHeaders());
    const response = await route.fetch({ url: `${mock.url}/api/public/contact?mode=${mode}` });
    await route.fulfill({ response });
  });
  return sent;
}

/** Serve o assets/config.js do repositório com PLANO_ONLINE trocado (testa a mesma constante que se edita). */
async function usePlanoOnline(page, on) {
  const original = await readFile(CONFIG_FILE, 'utf8');
  expect(original).toMatch(/^var PLANO_ONLINE = (true|false);$/m);
  const body = original.replace(/^var PLANO_ONLINE = (true|false);$/m, `var PLANO_ONLINE = ${on};`);
  await page.route('**/assets/config.js', (route) =>
    route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body }));
}

const label = (page, text) => page.getByLabel(text, { exact: true });

async function fillValidForm(page, { email = 'maria@example.com', phone = '(41) 99999-0000' } = {}) {
  await label(page, 'Nome').fill('Maria Souza');
  if (email !== null) await label(page, 'E-mail').fill(email);
  if (phone !== null) await label(page, 'Celular com DDD').fill(phone);
  await label(page, 'Mensagem').fill('Quero saber como funciona o plano online.');
}

const status = (page) => page.locator('#cf-status');
const submit = (page) => page.getByRole('button', { name: /Enviar mensagem|Enviando/ });
const whatsappLinkIn = (locator) => locator.getByRole('link', { name: 'WhatsApp', exact: true });

test.describe('formulário de contato', () => {
  test('202: mostra sucesso, limpa o formulário e envia o JSON combinado', async ({ page }) => {
    const sent = await useMockApi(page, 'ok');
    await page.goto('/');
    await expect(submit(page)).toBeEnabled();
    const before = mock.requests.length;

    await fillValidForm(page);
    await submit(page).click();

    await expect(status(page)).toHaveText('Mensagem enviada! Vamos responder pelo contato que você deixou.');
    await expect(status(page)).toHaveClass(/status-success/);
    await expect(label(page, 'Nome')).toHaveValue('');
    await expect(submit(page)).toBeEnabled();

    expect(mock.requests.length).toBe(before + 1);
    const { body, headers } = mock.requests.at(-1);
    expect(headers['content-type']).toBe('application/json');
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

    // Só o Content-Type é nosso: o Accept é o padrão do navegador e não vão cookies.
    expect(sent[0]['content-type']).toBe('application/json');
    expect(sent[0].accept).toBe('*/*');
    expect(sent[0]).not.toHaveProperty('cookie');
  });

  test('elapsedMs conta o tempo desde que o formulário apareceu (a API exige 3 s ou mais)', async ({ page }) => {
    await useMockApi(page, 'ok');
    await page.goto('/');
    await page.waitForTimeout(3200);
    await fillValidForm(page);
    await submit(page).click();
    await expect(status(page)).toHaveClass(/status-success/);
    const { body } = mock.requests.at(-1);
    expect(body.elapsedMs).toBeGreaterThanOrEqual(3000);
    expect(body.elapsedMs).toBeLessThan(60000);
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
    expect(body).toHaveProperty('elapsedMs');
  });

  test('400 com fields[]: marca cada campo com aria-invalid e a mensagem da API', async ({ page }) => {
    await useMockApi(page, 'validation');
    await page.goto('/');
    await fillValidForm(page);
    await submit(page).click();

    await expect(status(page)).toHaveText('Confira os campos marcados.');
    await expect(status(page)).toHaveClass(/status-error/);
    const name = label(page, 'Nome');
    const message = label(page, 'Mensagem');
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveAccessibleDescription(MESSAGES.name);
    await expect(name).toBeFocused();
    await expect(message).toHaveAttribute('aria-invalid', 'true');
    await expect(message).toHaveAccessibleDescription(MESSAGES.messageShort);
    await expect(label(page, 'E-mail')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveValue('Maria Souza');

    // Ao mexer no campo (válido aqui), a marcação some.
    await name.fill('Maria S.');
    await expect(name).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#cf-name-error')).toBeHidden();
  });

  test('400 com fields ["email","phone"]: uma mensagem para os dois campos', async ({ page }) => {
    await useMockApi(page, 'validation-contact');
    await page.goto('/');
    await fillValidForm(page);
    await submit(page).click();
    await expect(label(page, 'E-mail')).toHaveAttribute('aria-invalid', 'true');
    await expect(label(page, 'Celular com DDD')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#cf-contact-error')).toHaveText(MESSAGES.contact);
    await expect(label(page, 'Nome')).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('400 sem fields: mostra errors[0]', async ({ page }) => {
    await useMockApi(page, 'unreadable');
    await page.goto('/');
    await fillValidForm(page);
    await submit(page).click();
    await expect(status(page)).toHaveText(MESSAGES.unreadable);
    await expect(status(page)).toHaveClass(/status-error/);
  });

  test('429: mostra errors[0] e a palavra WhatsApp vira link', async ({ page }) => {
    await useMockApi(page, 'ratelimit');
    await page.goto('/');
    await fillValidForm(page);
    await submit(page).click();
    await expect(status(page)).toHaveText(MESSAGES.rateLimited);
    await expect(whatsappLinkIn(status(page))).toHaveAttribute('href', new RegExp(`^${WHATSAPP}\\?text=`));
  });

  test('503 CONTACT_DISABLED: formulário indisponível, fale pelo WhatsApp', async ({ page }) => {
    await useMockApi(page, 'disabled');
    await page.goto('/');
    await fillValidForm(page);
    await submit(page).click();
    await expect(status(page)).toHaveText('Formulário indisponível agora; fale pelo WhatsApp.');
    await expect(whatsappLinkIn(status(page))).toHaveAttribute('href', new RegExp(`^${WHATSAPP}`));
  });

  test('503 SEND_FAILED: mostra errors[0] (que já aponta para o WhatsApp)', async ({ page }) => {
    await useMockApi(page, 'send-failed');
    await page.goto('/');
    await fillValidForm(page);
    await submit(page).click();
    await expect(status(page)).toHaveText(MESSAGES.sendFailed);
    await expect(whatsappLinkIn(status(page))).toHaveAttribute('href', new RegExp(`^${WHATSAPP}`));
    await expect(label(page, 'Nome')).toHaveValue('Maria Souza');
    await expect(submit(page)).toBeEnabled();
  });

  test('erro de rede: sugere o WhatsApp', async ({ page }) => {
    await page.route(API, (route) => route.abort('internetdisconnected'));
    await page.goto('/');
    await fillValidForm(page);
    await submit(page).click();
    await expect(status(page)).toContainText('fale pelo WhatsApp');
    await expect(whatsappLinkIn(status(page))).toHaveAttribute('href', new RegExp(`^${WHATSAPP}`));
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

  test('validação no navegador: mesmas regras e mensagens da API, e nada é enviado', async ({ page }) => {
    let calls = 0;
    await page.route(API, (route) => { calls += 1; return route.abort(); });
    await page.goto('/');
    await submit(page).click();

    const name = label(page, 'Nome');
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toBeFocused();
    await expect(name).toHaveAccessibleDescription(MESSAGES.name);
    await expect(label(page, 'E-mail')).toHaveAttribute('aria-invalid', 'true');
    await expect(label(page, 'Celular com DDD')).toHaveAttribute('aria-invalid', 'true');
    await expect(label(page, 'E-mail')).toHaveAccessibleDescription(new RegExp(MESSAGES.contact));
    await expect(label(page, 'Mensagem')).toHaveAccessibleDescription(MESSAGES.messageShort);

    // Celular curto e e-mail inválido
    await label(page, 'E-mail').fill('maria@');
    await label(page, 'Celular com DDD').fill('4199');
    await submit(page).click();
    await expect(page.locator('#cf-contact-error')).toHaveText(
      'Confira o e-mail: o formato não parece certo. Confira o celular: use DDD e número (de 10 a 13 dígitos).');

    // Corrigindo, a mensagem some
    await name.fill('Maria');
    await expect(name).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#cf-name-error')).toBeHidden();

    // Espaços repetidos não contam: " a " vira "a" (curto demais), como na API
    await name.fill('   a   ');
    await submit(page).click();
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(calls).toBe(0);
  });

  test('e-mail com acento é recusado no navegador, como na API', async ({ page }) => {
    let calls = 0;
    await page.route(API, (route) => { calls += 1; return route.abort(); });
    await page.goto('/');
    await fillValidForm(page, { email: 'joão@example.com', phone: null });
    await submit(page).click();
    await expect(label(page, 'E-mail')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#cf-contact-error')).toHaveText('Confira o e-mail: o formato não parece certo.');
    await expect(label(page, 'E-mail')).toBeFocused();
    expect(calls).toBe(0);

    // Sem acento passa
    await page.unroute(API);
    await useMockApi(page, 'ok');
    await label(page, 'E-mail').fill('joao@example.com');
    await submit(page).click();
    await expect(status(page)).toHaveClass(/status-success/);
  });

  test('e-mail: mesmas regras da API (só A-Z, números e . _ + - antes do @, até 64)', async ({ page }) => {
    let calls = 0;
    await page.route(API, (route) => { calls += 1; return route.abort(); });
    await page.goto('/');
    await label(page, 'Nome').fill('Maria Souza');
    await label(page, 'Mensagem').fill('Quero saber como funciona o plano online.');
    const email = label(page, 'E-mail');
    const error = page.locator('#cf-contact-error');

    // A mesma lista dos testes da API (ContactFormServiceTest.emailBoundsAndFormat, nutri-app-api #72 535fc96).
    const bad = [
      "a'b@x.com", 'a%b@x.com', 'maria', 'maria@', 'maria@example', 'maria @example.com', 'maria@exa mple.com',
      'maria@example.com\nBcc: x@y.com', '<maria@example.com>', 'maria..s@example.com', '.maria@example.com',
      'maria.@example.com', 'maria@-example.com', 'maria@example.c', '"maria"@example.com', "o'brien@example.com",
      'a{b}@example.com', 'a|b@example.com', 'a~b@example.com', 'a%b@example.com', 'a!b@example.com', 'a=b@example.com',
      '{{contact.EMAIL}}@example.com', 'joão@example.com', `${'a'.repeat(65)}@example.com`,
    ];
    for (const value of bad) {
      await email.fill(value);
      await submit(page).click();
      await expect(email, value).toHaveAttribute('aria-invalid', 'true');
      await expect(error, value).toHaveText('Confira o e-mail: o formato não parece certo.');
    }
    expect(calls).toBe(0);
  });

  test('e-mail: os formatos que a API aceita passam e vão sem espaços nas pontas', async ({ page }) => {
    await useMockApi(page, 'ok');
    await page.goto('/');
    const local64 = 'a'.repeat(64);
    const domain55 = `${'b'.repeat(40)}.example.com.br`; // 64 + 1 + 55 = 120, o máximo
    const good = [
      ['  maria.souza+site@sub.example.com.br  ', 'maria.souza+site@sub.example.com.br'],
      ['Joao_Silva-1@exemplo.com.br', 'Joao_Silva-1@exemplo.com.br'],
      [`${local64}@${domain55}`, `${local64}@${domain55}`],
    ];
    for (const [typed, sent] of good) {
      await fillValidForm(page, { email: typed, phone: null });
      await submit(page).click();
      await expect(status(page), typed).toHaveClass(/status-success/);
      expect(mock.requests.at(-1).body.email).toBe(sent);
    }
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
    await expect(label(page, 'Mensagem')).toBeDisabled();
    await expect(submit(page)).toBeDisabled();
    // O motor de texto do Playwright ignora <noscript>; conferimos o elemento direto.
    const notice = page.locator('noscript p');
    await expect(notice).toHaveText('O formulário precisa de JavaScript ativado. Fale com a gente pelo WhatsApp.');
    expect((await notice.boundingBox()).height).toBeGreaterThan(0);
    await expect(page.getByRole('link', { name: 'Quero meu plano pelo WhatsApp' })).toHaveAttribute('href', new RegExp(`^${WHATSAPP}\\?text=`));
    await expect(page.getByText('em breve')).toBeVisible();
    await expect(page.locator(`a[href^="${SMART}"]`)).toHaveCount(0);
    await context.close();
  });
});

test.describe('plano online (PLANO_ONLINE em assets/config.js)', () => {
  test('o arquivo publicado está com o plano online desligado', async () => {
    const config = await readFile(CONFIG_FILE, 'utf8');
    expect(config).toMatch(/^var PLANO_ONLINE = false;$/m);
  });

  test('desligado: WhatsApp é o botão principal e o plano online aparece "em breve", sem link', async ({ page }) => {
    await usePlanoOnline(page, false);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-plano-online', 'off');

    const whatsapp = page.getByRole('link', { name: 'Quero meu plano pelo WhatsApp' });
    await expect(whatsapp).toBeVisible();
    await expect(whatsapp).toHaveAttribute('href', `${WHATSAPP}?text=Ol%C3%A1!%20Vim%20pelo%20site%20da%20Nutritrainer%20e%20quero%20saber%20sobre%20o%20plano%20online%20de%20dieta%20e%20treino.`);
    await expect(page.locator('.ctas > *').first()).toHaveClass(/cta-whatsapp/);

    const plano = page.locator('#cta-plano');
    await expect(plano).toHaveText(/Plano online pelo site\s*em breve/);
    await expect(plano).not.toHaveAttribute('href', /.*/);
    await expect(page.getByRole('link', { name: /plano online/i })).toHaveCount(0);
    await expect(page.locator(`a[href^="${SMART}"]`)).toHaveCount(0);

    // Lojas do app continuam
    await expect(page.getByRole('link', { name: 'App Store' })).toHaveAttribute('href', 'https://apps.apple.com/br/app/id6737426823');
    await expect(page.getByRole('link', { name: 'Google Play' })).toHaveAttribute('href', 'https://play.google.com/store/apps/details?id=br.com.nutritrainer.app.v2');
  });

  test('desligado: o endereço do smart não aparece no HTML, no sitemap, no robots nem na 404', async ({ request }) => {
    for (const path of ['/', '/sitemap.xml', '/robots.txt', '/pagina-que-nao-existe']) {
      const text = await (await request.get(path)).text();
      expect(text, path).not.toContain('smart.nutritrainer');
    }
  });

  test('ligado: o botão principal leva ao smart e o "em breve" some', async ({ page }) => {
    await usePlanoOnline(page, true);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-plano-online', 'on');

    const plano = page.getByRole('link', { name: /Conhecer o plano online/ });
    await expect(plano).toBeVisible();
    await expect(plano).toHaveAttribute('href', SMART);
    await expect(plano).not.toHaveAttribute('target', /.*/);
    await expect(page.getByText('em breve')).toBeHidden();

    const whatsapp = page.getByRole('link', { name: 'Falar no WhatsApp' });
    await expect(whatsapp).toBeVisible();
    await expect(page.getByRole('link', { name: 'Quero meu plano pelo WhatsApp' })).toHaveCount(0);

    // O plano vem primeiro na tela e na ordem do Tab.
    await expect(page.locator('.ctas > *').first()).toHaveAttribute('id', 'cta-plano');
    const a = await plano.boundingBox();
    const b = await whatsapp.boundingBox();
    expect(a.x < b.x || a.y < b.y).toBe(true);
    await plano.focus();
    await page.keyboard.press('Tab');
    await expect(whatsapp).toBeFocused();
  });

  for (const on of [false, true]) {
    test(`celular 360x640 (${on ? 'ligado' : 'desligado'}): título e os dois botões aparecem sem rolar`, async ({ page }) => {
      await usePlanoOnline(page, on);
      await page.setViewportSize({ width: 360, height: 640 });
      await page.goto('/');
      for (const locator of [page.getByRole('heading', { level: 1 }), page.locator('.cta-whatsapp'), page.locator('#cta-plano')]) {
        const box = await locator.boundingBox();
        expect(box.y + box.height).toBeLessThanOrEqual(640);
      }
    });
  }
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
        page.getByRole('link', { name: 'Quero meu plano pelo WhatsApp' }),
        page.locator('#cta-plano'),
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
    expect(description.length).toBeLessThanOrEqual(160);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://nutritrainer.com.br/og.png');

    const jsonld = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
    const types = jsonld['@graph'].map((item) => item['@type']);
    expect(types).toEqual(['Organization', 'WebSite']);
    const org = jsonld['@graph'][0];
    expect(org.sameAs).toEqual([
      'https://apps.apple.com/br/app/id6737426823',
      'https://play.google.com/store/apps/details?id=br.com.nutritrainer.app.v2',
    ]);
    // Sem telefone: ninguém atende ligação no número do WhatsApp.
    expect(org.contactPoint).toEqual([{
      '@type': 'ContactPoint',
      contactType: 'customer service',
      email: 'contato@nutritrainer.com.br',
      url: WHATSAPP,
      areaServed: 'BR',
      availableLanguage: 'Portuguese',
    }]);
    expect(JSON.stringify(jsonld)).not.toContain('telephone');
  });

  test('rodapé com o e-mail de contato e a política', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.site-footer').getByRole('link', { name: 'contato@nutritrainer.com.br' }))
      .toHaveAttribute('href', 'mailto:contato@nutritrainer.com.br');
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
    await expect(page.getByRole('link', { name: 'Falar no WhatsApp' })).toHaveAttribute('href', new RegExp(`^${WHATSAPP}`));
  });
});
