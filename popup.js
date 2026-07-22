const findInput = document.getElementById('find');
const replaceInput = document.getElementById('replace');
const caseSensitiveInput = document.getElementById('caseSensitive');
const wholeWordInput = document.getElementById('wholeWord');
const findBtn = document.getElementById('findBtn');
const replaceBtn = document.getElementById('replaceBtn');
const statusEl = document.getElementById('status');

const STORAGE_KEY = 'findReplacePrefs';

function setStatus(message, type = '') {
  statusEl.textContent = message;
  statusEl.className = `status${type ? ` ${type}` : ''}`;
}

function getOptions() {
  return {
    find: findInput.value,
    replace: replaceInput.value,
    caseSensitive: caseSensitiveInput.checked,
    wholeWord: wholeWordInput.checked,
  };
}

async function savePrefs() {
  const { find, replace, caseSensitive, wholeWord } = getOptions();
  await chrome.storage.local.set({
    [STORAGE_KEY]: { find, replace, caseSensitive, wholeWord },
  });
}

async function loadPrefs() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  const prefs = data[STORAGE_KEY];
  if (!prefs) return;

  findInput.value = prefs.find ?? '';
  replaceInput.value = prefs.replace ?? '';
  caseSensitiveInput.checked = Boolean(prefs.caseSensitive);
  wholeWordInput.checked = Boolean(prefs.wholeWord);
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function canInject(tab) {
  if (!tab?.id || !tab.url) return false;
  return /^(https?:|file:)/i.test(tab.url);
}

async function runOnPage(mode) {
  const options = getOptions();

  if (!options.find) {
    setStatus('Digite o texto a procurar.', 'error');
    findInput.focus();
    return;
  }

  const tab = await getActiveTab();
  if (!canInject(tab)) {
    setStatus('Abra uma página http/https para usar.', 'error');
    return;
  }

  findBtn.disabled = true;
  replaceBtn.disabled = true;
  setStatus(mode === 'count' ? 'Contando...' : 'Substituindo...');

  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: findAndReplaceInPage,
      args: [{ ...options, mode }],
    });

    if (!result) {
      setStatus('Não foi possível acessar a página.', 'error');
      return;
    }

    if (result.error) {
      setStatus(result.error, 'error');
      return;
    }

    if (mode === 'count') {
      setStatus(
        result.count === 0
          ? 'Nenhuma ocorrência encontrada.'
          : `${result.count} ocorrência${result.count === 1 ? '' : 's'} encontrada${result.count === 1 ? '' : 's'}.`,
        result.count > 0 ? 'success' : '',
      );
    } else {
      setStatus(
        result.count === 0
          ? 'Nada para substituir.'
          : `${result.count} substituição${result.count === 1 ? '' : 'ões'} feita${result.count === 1 ? '' : 's'}.`,
        result.count > 0 ? 'success' : '',
      );
    }

    await savePrefs();
  } catch (error) {
    setStatus(error.message || 'Erro ao executar na página.', 'error');
  } finally {
    findBtn.disabled = false;
    replaceBtn.disabled = false;
  }
}

/**
 * Executed in the page context.
 */
function findAndReplaceInPage({ find, replace, caseSensitive, wholeWord, mode }) {
  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function buildPattern(text) {
    const source = escapeRegExp(text);
    const body = wholeWord ? `\\b${source}\\b` : source;
    return new RegExp(body, caseSensitive ? 'g' : 'gi');
  }

  function isEditable(node) {
    if (!(node instanceof HTMLElement)) return false;
    if (node.isContentEditable) return true;
    const tag = node.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA';
  }

  function shouldSkip(node) {
    if (!(node instanceof HTMLElement)) return true;
    if (node.closest('script, style, noscript, template, svg, iframe')) return true;
    return false;
  }

  function replaceInEditable(el, pattern, replacement) {
    let count = 0;

    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const next = el.value.replace(pattern, () => {
        count += 1;
        return replacement;
      });
      if (count > 0 && mode === 'replace') {
        el.value = next;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return count;
    }

    if (el.isContentEditable) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const texts = [];
      let current = walker.nextNode();
      while (current) {
        texts.push(current);
        current = walker.nextNode();
      }

      for (const textNode of texts) {
        const original = textNode.nodeValue ?? '';
        pattern.lastIndex = 0;
        const matches = original.match(pattern);
        if (!matches) continue;
        count += matches.length;
        if (mode === 'replace') {
          pattern.lastIndex = 0;
          textNode.nodeValue = original.replace(pattern, replacement);
        }
      }
    }

    return count;
  }

  try {
    const pattern = buildPattern(find);
    let count = 0;
    const active = document.activeElement;

    if (active && isEditable(active) && !shouldSkip(active)) {
      count += replaceInEditable(active, pattern, replace);
    }

    const editables = document.querySelectorAll(
      "input:not([type=hidden]):not([type=password]):not([type=file]), textarea, [contenteditable='true'], [contenteditable='']",
    );

    for (const el of editables) {
      if (el === active || shouldSkip(el)) continue;
      pattern.lastIndex = 0;
      count += replaceInEditable(el, pattern, replace);
    }

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) {
          return NodeFilter.FILTER_REJECT;
        }
        const parent = node.parentElement;
        if (!parent || shouldSkip(parent) || isEditable(parent) || parent.closest('[contenteditable]')) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    const textNodes = [];
    let node = walker.nextNode();
    while (node) {
      textNodes.push(node);
      node = walker.nextNode();
    }

    for (const textNode of textNodes) {
      const original = textNode.nodeValue ?? '';
      pattern.lastIndex = 0;
      const matches = original.match(pattern);
      if (!matches) continue;
      count += matches.length;
      if (mode === 'replace') {
        pattern.lastIndex = 0;
        textNode.nodeValue = original.replace(pattern, replace);
      }
    }

    return { count };
  } catch (error) {
    return { error: error.message || 'Falha ao processar o texto.' };
  }
}

findBtn.addEventListener('click', () => runOnPage('count'));
replaceBtn.addEventListener('click', () => runOnPage('replace'));

[findInput, replaceInput, caseSensitiveInput, wholeWordInput].forEach((el) => {
  el.addEventListener('change', savePrefs);
  el.addEventListener('input', savePrefs);
});

findInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    runOnPage('replace');
  }
});

replaceInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    runOnPage('replace');
  }
});

loadPrefs().then(() => {
  findInput.focus();
  findInput.select();
});
