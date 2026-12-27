/*
 * Formulário de contato da página inicial.
 * Envia JSON para a API (POST /api/public/contact, nutri-app-api). As regras e as mensagens de validação
 * são as mesmas da API (ContactFormService), para o aviso aparecer antes do envio.
 * Sem JavaScript o formulário fica desativado e o WhatsApp continua funcionando.
 */
(function () {
  'use strict';

  var form = document.getElementById('contact-form');
  if (!form || !window.fetch || !window.JSON) return;

  var fields = document.getElementById('contact-fields');
  var statusEl = document.getElementById('cf-status');
  var submitBtn = form.querySelector('button[type="submit"]');
  var endpoint = form.getAttribute('data-endpoint');
  var whatsappUrl = form.getAttribute('data-whatsapp');
  var submitLabel = submitBtn.textContent;
  var TIMEOUT_MS = 15000;

  // Mensagens iguais às da API.
  var MSG = {
    name: 'Informe seu nome (de 2 a 80 caracteres).',
    emailLong: 'O e-mail pode ter até 120 caracteres.',
    email: 'Confira o e-mail: o formato não parece certo.',
    phone: 'Confira o celular: use DDD e número (de 10 a 13 dígitos).',
    contact: 'Informe seu e-mail ou celular para a gente responder.',
    messageShort: 'Escreva sua mensagem (pelo menos 10 caracteres).',
    messageLong: 'A mensagem pode ter até 2000 caracteres.'
  };

  // Mesmo padrão da API (ContactFormService.EMAIL, nutri-app-api #72): antes do @, até 64 caracteres, só letras
  // sem acento, números e . _ + - (o ponto só entre trechos); o domínio precisa de ponto e terminação.
  var EMAIL_RE = /^(?=[^@]{1,64}@)[A-Za-z0-9_+-]+(?:\.[A-Za-z0-9_+-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z][A-Za-z0-9-]{0,61}[A-Za-z0-9]$/;
  var BIDI_RE = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/g;
  var EDGE_SPACE_RE = /^[\u0000-\u0020]+|[\u0000-\u0020]+$/g; // como o String.trim() do Java

  var inputs = {
    name: form.elements.namedItem('name'),
    email: form.elements.namedItem('email'),
    phone: form.elements.namedItem('phone'),
    message: form.elements.namedItem('message'),
    website: form.elements.namedItem('website')
  };

  // Onde cada erro aparece. E-mail e celular dividem a mesma mensagem.
  var errorBoxes = {
    name: document.getElementById('cf-name-error'),
    contact: document.getElementById('cf-contact-error'),
    message: document.getElementById('cf-message-error')
  };
  var GROUP = { name: 'name', email: 'contact', phone: 'contact', message: 'message' };
  var ORDER = ['name', 'email', 'phone', 'message'];

  var sending = false;
  var shownAt = now();

  function now() {
    return window.performance && performance.now ? performance.now() : Date.now();
  }

  function javaTrim(value) {
    return value.replace(EDGE_SPACE_RE, '');
  }

  // Igual ao ContactText.singleLine da API (nome).
  function singleLine(value) {
    var s = value.replace(/[\r\n\t\u2028\u2029\u0085]/g, ' ');
    s = s.replace(/[\u0000-\u001F\u007F-\u009F]/g, '').replace(BIDI_RE, '');
    s = s.replace(/[ \u00A0]{2,}/g, ' ');
    return javaTrim(s);
  }

  // Igual ao ContactText.multiLine da API (mensagem).
  function multiLine(value) {
    var s = value.replace(/\r\n/g, '\n').replace(/[\r\u2028\u2029\u0085]/g, '\n').replace(/\t/g, ' ');
    s = s.replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g, '').replace(BIDI_RE, '');
    return javaTrim(s);
  }

  function digits(value) {
    return value.replace(/\D+/g, '');
  }

  function readValues() {
    return {
      name: singleLine(inputs.name.value),
      email: javaTrim(inputs.email.value),
      phone: javaTrim(inputs.phone.value),
      message: multiLine(inputs.message.value),
      website: inputs.website.value
    };
  }

  function emptyResult() {
    return {
      errors: { name: [], contact: [], message: [] },
      invalid: { name: false, email: false, phone: false, message: false }
    };
  }

  // Mesmas regras da API, na mesma ordem.
  function validate(v) {
    var r = emptyResult();
    var contactError = false;

    if (v.name.length < 2 || v.name.length > 80) {
      r.errors.name.push(MSG.name);
      r.invalid.name = true;
    }
    if (v.email) {
      if (v.email.length > 120) {
        r.errors.contact.push(MSG.emailLong);
        r.invalid.email = contactError = true;
      } else if (!EMAIL_RE.test(v.email)) {
        r.errors.contact.push(MSG.email);
        r.invalid.email = contactError = true;
      }
    }
    if (v.phone) {
      var n = digits(v.phone).length;
      if (n < 10 || n > 13) {
        r.errors.contact.push(MSG.phone);
        r.invalid.phone = contactError = true;
      }
    }
    if (!contactError && !v.email && !v.phone) {
      r.errors.contact.push(MSG.contact);
      r.invalid.email = r.invalid.phone = true;
    }
    if (v.message.length < 10) {
      r.errors.message.push(MSG.messageShort);
      r.invalid.message = true;
    } else if (v.message.length > 2000) {
      r.errors.message.push(MSG.messageLong);
      r.invalid.message = true;
    }
    return r;
  }

  /*
   * 400 da API: errors[] (mensagens) e fields[] (campos). Cada mensagem vale para um campo, menos
   * "Informe seu e-mail ou celular", que vale para os dois (fields traz "email" e "phone" seguidos).
   * Devolve null se não der para ligar as mensagens aos campos.
   */
  function resultFromApi(data) {
    if (!data || !isArray(data.errors) || !isArray(data.fields) || !data.fields.length) return null;
    var errors = data.errors;
    var list = data.fields;
    var shared = list.length - errors.length; // quantas mensagens valem para dois campos (0 ou 1)
    var r = emptyResult();
    var j = 0;
    var any = false;
    for (var i = 0; i < list.length; i++) {
      var field = list[i];
      var text = typeof errors[j] === 'string' ? errors[j] : (typeof errors[0] === 'string' ? errors[0] : '');
      if (!GROUP[field]) { j++; continue; }
      any = true;
      if (shared > 0 && field === 'email' && list[i + 1] === 'phone') {
        r.invalid.email = r.invalid.phone = true;
        addUnique(r.errors.contact, text);
        i++;
        shared--;
      } else {
        r.invalid[field] = true;
        addUnique(r.errors[GROUP[field]], text);
      }
      j++;
    }
    return any ? r : null;
  }

  function isArray(value) {
    return Object.prototype.toString.call(value) === '[object Array]';
  }

  function addUnique(list, text) {
    if (text && list.indexOf(text) === -1) list.push(text);
  }

  function showGroupError(group, messages) {
    var box = errorBoxes[group];
    box.textContent = messages.join(' ');
    box.hidden = !messages.length;
  }

  function markInvalid(key, on) {
    if (on) inputs[key].setAttribute('aria-invalid', 'true');
    else inputs[key].removeAttribute('aria-invalid');
  }

  function applyResult(r) {
    showGroupError('name', r.errors.name);
    showGroupError('contact', r.errors.contact);
    showGroupError('message', r.errors.message);
    for (var i = 0; i < ORDER.length; i++) markInvalid(ORDER[i], r.invalid[ORDER[i]]);
  }

  function firstInvalid(r) {
    for (var i = 0; i < ORDER.length; i++) {
      if (r.invalid[ORDER[i]]) return inputs[ORDER[i]];
    }
    return null;
  }

  // Mostra o texto; a palavra "WhatsApp" (a última) vira link para o WhatsApp.
  function showStatus(kind, text) {
    statusEl.textContent = '';
    statusEl.className = 'status status-' + kind;
    var at = text.lastIndexOf('WhatsApp');
    if (at === -1) {
      statusEl.appendChild(document.createTextNode(text));
      return;
    }
    var a = document.createElement('a');
    a.href = whatsappUrl;
    a.textContent = 'WhatsApp';
    statusEl.appendChild(document.createTextNode(text.slice(0, at)));
    statusEl.appendChild(a);
    statusEl.appendChild(document.createTextNode(text.slice(at + 'WhatsApp'.length)));
  }

  function clearStatus() {
    statusEl.textContent = '';
    statusEl.className = 'status';
  }

  function setSending(on) {
    sending = on;
    submitBtn.disabled = on;
    submitBtn.textContent = on ? 'Enviando…' : submitLabel;
    if (on) form.setAttribute('aria-busy', 'true');
    else form.removeAttribute('aria-busy');
  }

  function firstApiError(data) {
    if (data && isArray(data.errors) && typeof data.errors[0] === 'string') return data.errors[0];
    return '';
  }

  function withWhatsApp(text) {
    return text.indexOf('WhatsApp') === -1 ? text + ' Se preferir, fale pelo WhatsApp.' : text;
  }

  function handleResponse(status, data) {
    if (status >= 200 && status < 300) {
      form.reset();
      applyResult(emptyResult());
      shownAt = now();
      showStatus('success', 'Mensagem enviada! Vamos responder pelo contato que você deixou.');
      return;
    }
    if (status === 400) {
      var r = resultFromApi(data);
      if (r) {
        applyResult(r);
        showStatus('error', 'Confira os campos marcados.');
        var bad = firstInvalid(r);
        if (bad) bad.focus();
      } else {
        showStatus('error', firstApiError(data) || 'Confira os dados e tente de novo.');
      }
      return;
    }
    if (status === 429) {
      showStatus('error', withWhatsApp(firstApiError(data) || 'Muitas mensagens. Tente mais tarde ou fale pelo WhatsApp.'));
      return;
    }
    if (status === 503 && data && data.code === 'SEND_FAILED') {
      showStatus('error', withWhatsApp(firstApiError(data) || 'Não conseguimos enviar agora. Tente de novo em alguns minutos ou fale pelo WhatsApp.'));
      return;
    }
    if (status === 503) {
      showStatus('error', 'Formulário indisponível agora; fale pelo WhatsApp.');
      return;
    }
    showStatus('error', 'Não foi possível enviar agora. Tente de novo em instantes ou fale pelo WhatsApp.');
  }

  function handleNetworkError() {
    showStatus('error', 'Não conseguimos falar com o servidor. Confira sua internet ou fale pelo WhatsApp.');
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (sending) return;
    clearStatus();

    var values = readValues();
    var result = validate(values);
    applyResult(result);
    var bad = firstInvalid(result);
    if (bad) {
      bad.focus();
      return;
    }

    // elapsedMs vai sempre: sem ele (ou abaixo de 3 s) a API descarta a mensagem em silêncio.
    var payload = {
      name: values.name,
      message: values.message,
      website: values.website,
      elapsedMs: Math.max(0, Math.round(now() - shownAt))
    };
    if (values.email) payload.email = values.email;
    if (values.phone) payload.phone = digits(values.phone);

    setSending(true);
    var controller = window.AbortController ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, TIMEOUT_MS) : null;

    // Só o cabeçalho Content-Type (é o único que o CORS da API aceita) e nunca com cookies.
    fetch(endpoint, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller ? controller.signal : undefined
    })
      .then(function (res) {
        return res.text().then(function (text) {
          var data = null;
          try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
          handleResponse(res.status, data);
        });
      })
      .catch(handleNetworkError)
      .then(function () {
        if (timer) clearTimeout(timer);
        setSending(false);
      });
  });

  // Ao corrigir um campo com erro, a mensagem some assim que o valor fica válido.
  form.addEventListener('input', function (event) {
    var target = event.target;
    if (!target || target.getAttribute('aria-invalid') !== 'true') return;
    var r = validate(readValues());
    if (target === inputs.name) {
      showGroupError('name', r.errors.name);
      markInvalid('name', r.invalid.name);
    } else if (target === inputs.email || target === inputs.phone) {
      showGroupError('contact', r.errors.contact);
      markInvalid('email', r.invalid.email);
      markInvalid('phone', r.invalid.phone);
    } else if (target === inputs.message) {
      showGroupError('message', r.errors.message);
      markInvalid('message', r.invalid.message);
    }
  });

  // Com JavaScript, o formulário é liberado; a contagem do tempo começa aqui.
  fields.disabled = false;
  shownAt = now();
})();
