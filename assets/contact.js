/*
 * Formulário de contato da página inicial.
 * Envia JSON para a API (POST /api/public/contact). Sem JavaScript o formulário fica desativado
 * e o WhatsApp continua funcionando.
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
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

  var sending = false;
  var shownAt = now();

  function now() {
    return window.performance && performance.now ? performance.now() : Date.now();
  }

  function digits(value) {
    return value.replace(/\D+/g, '');
  }

  function readValues() {
    return {
      name: inputs.name.value.trim(),
      email: inputs.email.value.trim(),
      phone: inputs.phone.value.trim(),
      message: inputs.message.value.trim(),
      website: inputs.website.value
    };
  }

  // Mesmas regras da API: nome 2..80, e-mail <= 120, celular 10..13 dígitos, mensagem 10..2000,
  // e e-mail ou celular obrigatório.
  function validate(v) {
    var errors = { name: '', contact: '', message: '' };
    var invalid = { name: false, email: false, phone: false, message: false };
    var contact = [];

    if (v.name.length < 2) {
      errors.name = 'Informe seu nome.';
      invalid.name = true;
    } else if (v.name.length > 80) {
      errors.name = 'O nome pode ter até 80 caracteres.';
      invalid.name = true;
    }

    if (!v.email && !v.phone) {
      contact.push('Informe um e-mail ou um celular para a resposta.');
      invalid.email = true;
      invalid.phone = true;
    }
    if (v.email) {
      if (v.email.length > 120) {
        contact.push('O e-mail pode ter até 120 caracteres.');
        invalid.email = true;
      } else if (!EMAIL_RE.test(v.email)) {
        contact.push('Confira o e-mail (exemplo: nome@email.com).');
        invalid.email = true;
      }
    }
    if (v.phone) {
      var n = digits(v.phone).length;
      if (n < 10 || n > 13) {
        contact.push('Confira o celular: use o DDD e o número (10 a 13 números).');
        invalid.phone = true;
      }
    }
    errors.contact = contact.join(' ');

    if (v.message.length < 10) {
      errors.message = 'Escreva sua mensagem (pelo menos 10 caracteres).';
      invalid.message = true;
    } else if (v.message.length > 2000) {
      errors.message = 'A mensagem pode ter até 2.000 caracteres.';
      invalid.message = true;
    }

    return { errors: errors, invalid: invalid };
  }

  function showError(key, text) {
    var box = errorBoxes[key];
    box.textContent = text;
    box.hidden = !text;
  }

  function markInvalid(key, on) {
    if (on) inputs[key].setAttribute('aria-invalid', 'true');
    else inputs[key].removeAttribute('aria-invalid');
  }

  function applyValidation(result) {
    showError('name', result.errors.name);
    showError('contact', result.errors.contact);
    showError('message', result.errors.message);
    markInvalid('name', result.invalid.name);
    markInvalid('email', result.invalid.email);
    markInvalid('phone', result.invalid.phone);
    markInvalid('message', result.invalid.message);
  }

  function firstInvalid(result) {
    var order = ['name', 'email', 'phone', 'message'];
    for (var i = 0; i < order.length; i++) {
      if (result.invalid[order[i]]) return inputs[order[i]];
    }
    return null;
  }

  function clearValidation() {
    applyValidation({
      errors: { name: '', contact: '', message: '' },
      invalid: { name: false, email: false, phone: false, message: false }
    });
  }

  // parts: [texto antes, texto do link do WhatsApp, texto depois]
  function showStatus(kind, before, linkText, after) {
    statusEl.textContent = '';
    statusEl.className = 'status status-' + kind;
    statusEl.appendChild(document.createTextNode(before));
    if (linkText) {
      var a = document.createElement('a');
      a.href = whatsappUrl;
      a.textContent = linkText;
      statusEl.appendChild(a);
      statusEl.appendChild(document.createTextNode(after || ''));
    }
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
    if (data && data.errors && data.errors.length && typeof data.errors[0] === 'string') {
      return data.errors[0];
    }
    return '';
  }

  function withPeriod(text) {
    return /[.!?]$/.test(text) ? text : text + '.';
  }

  function handleResponse(status, data) {
    if (status >= 200 && status < 300) {
      form.reset();
      clearValidation();
      shownAt = now();
      showStatus('success', 'Mensagem enviada! Vamos responder pelo contato que você deixou.');
      return;
    }
    if (status === 400) {
      showStatus('error', withPeriod(firstApiError(data) || 'Confira os dados e tente de novo'));
      return;
    }
    if (status === 429) {
      showStatus('error', withPeriod(firstApiError(data) || 'Muitas mensagens em pouco tempo. Tente de novo mais tarde') + ' Se preferir, fale pelo ', 'WhatsApp', '.');
      return;
    }
    if (status === 503) {
      showStatus('error', 'Formulário indisponível agora; fale pelo ', 'WhatsApp', '.');
      return;
    }
    showStatus('error', 'Não foi possível enviar agora. Tente de novo em instantes ou fale pelo ', 'WhatsApp', '.');
  }

  function handleNetworkError() {
    showStatus('error', 'Não conseguimos falar com o servidor. Confira sua internet ou fale pelo ', 'WhatsApp', '.');
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (sending) return;
    clearStatus();

    var values = readValues();
    var result = validate(values);
    applyValidation(result);
    var bad = firstInvalid(result);
    if (bad) {
      bad.focus();
      return;
    }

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

    fetch(endpoint, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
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
    var result = validate(readValues());
    if (target === inputs.name) {
      showError('name', result.errors.name);
      markInvalid('name', result.invalid.name);
    } else if (target === inputs.email || target === inputs.phone) {
      showError('contact', result.errors.contact);
      markInvalid('email', result.invalid.email);
      markInvalid('phone', result.invalid.phone);
    } else if (target === inputs.message) {
      showError('message', result.errors.message);
      markInvalid('message', result.invalid.message);
    }
  });

  // Com JavaScript, o formulário é liberado; a contagem do tempo começa aqui.
  fields.disabled = false;
  shownAt = now();
})();
