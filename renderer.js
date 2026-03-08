// ──────────────────────────────────────────────
//   DOM References
// ──────────────────────────────────────────────
const sourceLangSelect = document.getElementById('source-lang');
const targetLangSelect = document.getElementById('target-lang');
const searchInput = document.getElementById('search-input');
const resultContainer = document.getElementById('result-container');
const loadingDiv = document.getElementById('loading');

const settingsBtn = document.getElementById('settings-btn');
const settingsModal = document.getElementById('settings-modal');
const csvDirInput = document.getElementById('csv-dir-input');
const selectDirBtn = document.getElementById('select-dir-btn');
const saveSettingsBtn = document.getElementById('save-settings-btn');
const closeSettingsBtn = document.getElementById('close-settings-btn');

const historyPanel = document.getElementById('history-panel');
const historyPinnedSection = document.getElementById('history-pinned');
const historyRecentSection = document.getElementById('history-recent');
const historyPinnedList = document.getElementById('history-pinned-list');
const historyRecentList = document.getElementById('history-recent-list');

// ──────────────────────────────────────────────
//   State
// ──────────────────────────────────────────────
let debounceTimer;
let historyVisible = false;
let historyItems = []; // flat rendered list of { el, data }
let historyIndex = -1; // keyboard cursor in the history list
let lastLookupWord = null;
let lastLookupSourceLang = null;
let lastLookupTargetLang = null;

// ──────────────────────────────────────────────
//   Helpers
// ──────────────────────────────────────────────
function updateWindowSize() {
    setTimeout(() => {
        const height = document.body.scrollHeight;
        window.electronAPI.resizeWindow({ width: 600, height: height });
    }, 50);
}

function hideAll() {
    resultContainer.classList.add('hidden');
    loadingDiv.classList.add('hidden');
    hideHistoryPanel();
}

// ──────────────────────────────────────────────
//   Init
// ──────────────────────────────────────────────
async function init() {
    const settings = await window.electronAPI.getSettings();
    if (settings.sourceLang) sourceLangSelect.value = settings.sourceLang;
    if (settings.targetLang) targetLangSelect.value = settings.targetLang;

    if (settings.csvDir) {
        csvDirInput.value = settings.csvDir;
    }

    updateWindowSize();
}

// ──────────────────────────────────────────────
//   Language Select listeners
// ──────────────────────────────────────────────
[sourceLangSelect, targetLangSelect].forEach(select => {
    select.addEventListener('change', async () => {
        const settings = await window.electronAPI.getSettings();
        settings.sourceLang = sourceLangSelect.value;
        settings.targetLang = targetLangSelect.value;
        await window.electronAPI.saveSettings(settings);
    });
});

// ──────────────────────────────────────────────
//   Settings
// ──────────────────────────────────────────────
settingsBtn.addEventListener('click', () => {
    settingsModal.classList.remove('hidden');
    window.electronAPI.resizeWindow({ width: 600, height: 180 });
});
closeSettingsBtn.addEventListener('click', () => {
    settingsModal.classList.add('hidden');
    updateWindowSize();
});
selectDirBtn.addEventListener('click', async () => {
    const selectedDir = await window.electronAPI.selectDirectory();
    if (selectedDir) csvDirInput.value = selectedDir;
});
saveSettingsBtn.addEventListener('click', async () => {
    const settings = await window.electronAPI.getSettings();
    settings.csvDir = csvDirInput.value || null;
    await window.electronAPI.saveSettings(settings);
    settingsModal.classList.add('hidden');
    updateWindowSize();
});

// ──────────────────────────────────────────────
//   Option+C language swap
// ──────────────────────────────────────────────
window.electronAPI.onLanguageSwap(async () => {
    const currentSource = sourceLangSelect.value;
    const currentTarget = targetLangSelect.value;
    sourceLangSelect.value = currentTarget;
    targetLangSelect.value = currentSource;

    const settings = await window.electronAPI.getSettings();
    settings.sourceLang = sourceLangSelect.value;
    settings.targetLang = targetLangSelect.value;
    await window.electronAPI.saveSettings(settings);
});

// ──────────────────────────────────────────────
//   History Panel
// ──────────────────────────────────────────────
function buildHistoryItems(allHistory) {
    const sourceLang = sourceLangSelect.value;
    const targetLang = targetLangSelect.value;
    return allHistory.filter(h => h.sourceLang === sourceLang && h.targetLang === targetLang);
}

function renderHistoryItem(data) {
    const el = document.createElement('div');
    el.className = 'history-item' + (data.pinned ? ' pinned' : '');

    const words = document.createElement('div');
    words.className = 'history-item-words';

    const orig = document.createElement('div');
    orig.className = 'history-item-orig';
    orig.textContent = data.original;

    const trans = document.createElement('div');
    trans.className = 'history-item-trans';
    trans.textContent = data.translated || '';

    words.appendChild(orig);
    words.appendChild(trans);

    const pin = document.createElement('span');
    pin.className = 'history-pin-icon';
    pin.textContent = '📌';

    el.appendChild(words);
    el.appendChild(pin);

    el.addEventListener('click', () => {
        searchInput.value = data.original;
        hideHistoryPanel();
        performSearch(data.original);
    });

    return el;
}

async function showHistoryPanel() {
    const allHistory = await window.electronAPI.getHistoryJson();
    const filtered = buildHistoryItems(allHistory);

    historyPinnedList.innerHTML = '';
    historyRecentList.innerHTML = '';
    historyItems = [];
    historyIndex = -1;

    const pinned = filtered.filter(h => h.pinned);
    const recent = filtered.filter(h => !h.pinned);

    if (pinned.length > 0) {
        pinned.forEach(data => {
            const el = renderHistoryItem(data);
            historyPinnedList.appendChild(el);
            historyItems.push({ el, data });
        });
        historyPinnedSection.classList.remove('hidden');
    } else {
        historyPinnedSection.classList.add('hidden');
    }

    if (recent.length > 0) {
        recent.forEach(data => {
            const el = renderHistoryItem(data);
            historyRecentList.appendChild(el);
            historyItems.push({ el, data });
        });
        historyRecentSection.classList.remove('hidden');
    } else {
        historyRecentSection.classList.add('hidden');
    }

    if (pinned.length === 0 && recent.length === 0) {
        historyPanel.classList.add('hidden');
        historyVisible = false;
        updateWindowSize();
        return;
    }

    historyPanel.classList.remove('hidden');
    historyVisible = true;
    updateWindowSize();
}

function hideHistoryPanel() {
    historyPanel.classList.add('hidden');
    historyVisible = false;
    historyItems = [];
    historyIndex = -1;
    updateWindowSize();
}

function updateHistorySelection(newIndex) {
    if (historyItems.length === 0) return;
    if (historyIndex >= 0 && historyIndex < historyItems.length) {
        historyItems[historyIndex].el.classList.remove('selected');
    }
    historyIndex = Math.max(0, Math.min(newIndex, historyItems.length - 1));
    historyItems[historyIndex].el.classList.add('selected');
    historyItems[historyIndex].el.scrollIntoView({ block: 'nearest' });
}

// ──────────────────────────────────────────────
//   Keyboard Handling
// ──────────────────────────────────────────────
document.addEventListener('keydown', async (e) => {
    if (e.key === 'Escape') {
        if (historyVisible) {
            hideHistoryPanel();
        } else {
            window.electronAPI.hideWindow();
        }
        return;
    }

    if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (!historyVisible) {
            await showHistoryPanel();
        } else {
            updateHistorySelection(historyIndex + 1);
        }
        return;
    }

    if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (historyVisible) {
            if (historyIndex <= 0) {
                hideHistoryPanel();
                searchInput.focus();
            } else {
                updateHistorySelection(historyIndex - 1);
            }
        }
        return;
    }

    if (e.key === 'Enter') {
        if (historyVisible && historyIndex >= 0) {
            e.preventDefault();
            const item = historyItems[historyIndex];
            if (item) {
                searchInput.value = item.data.original;
                hideHistoryPanel();
                performSearch(item.data.original);
            }
            return;
        } else if (e.metaKey) {
            e.preventDefault();
            fireSearchNow();
            return;
        }
    }

    if ((e.metaKey) && e.key === 'f') {
        e.preventDefault();
        searchInput.value = '';
        searchInput.focus();
        hideAll();
        updateWindowSize();
        return;
    }

    if ((e.metaKey) && e.key === 's') {
        e.preventDefault();
        if (historyVisible && historyIndex >= 0) {
            const item = historyItems[historyIndex];
            if (item) {
                await window.electronAPI.pinHistory({
                    original: item.data.original,
                    sourceLang: item.data.sourceLang,
                    targetLang: item.data.targetLang
                });
                await showHistoryPanel();
            }
        } else if (lastLookupWord) {
            await window.electronAPI.pinHistory({
                original: lastLookupWord,
                sourceLang: lastLookupSourceLang,
                targetLang: lastLookupTargetLang
            });
        }
        return;
    }
});

// ──────────────────────────────────────────────
//   Search / Dictionary Lookup
// ──────────────────────────────────────────────
function triggerSearch() {
    clearTimeout(debounceTimer);
    const text = searchInput.value.trim();

    if (!text) {
        hideAll();
        updateWindowSize();
        return;
    }

    if (historyVisible) hideHistoryPanel();

    loadingDiv.classList.remove('hidden');
    resultContainer.classList.add('hidden');
    updateWindowSize();

    debounceTimer = setTimeout(() => {
        performSearch(text);
    }, 500); // 500ms real-time debounce
}

function fireSearchNow() {
    clearTimeout(debounceTimer);
    const text = searchInput.value.trim();
    if (text) {
        performSearch(text);
    }
}

async function performSearch(text) {
    const sourceLang = sourceLangSelect.value;
    const targetLang = targetLangSelect.value;

    loadingDiv.classList.remove('hidden');
    resultContainer.classList.add('hidden');
    updateWindowSize();

    const results = await window.electronAPI.lookupDictionary(text);
    loadingDiv.classList.add('hidden');

    if (!results || Object.keys(results).length === 0 || results.error) {
        resultContainer.innerHTML = '<div class="dict-block"><p class="dict-definition">No results found in relevant dictionaries.</p></div>';
        resultContainer.classList.remove('hidden');
        updateWindowSize();
        return;
    }

    resultContainer.innerHTML = '';

    const dictEntries = Object.entries(results);

    // Strict Filtering Rules
    let filteredEntries = [];
    if (sourceLang === 'Japanese' && targetLang === 'English') {
        // JPN -> ENG: Wisdom + Wikipedia
        filteredEntries = dictEntries.filter(([name]) =>
            name.includes('ウィズダム') || name.toUpperCase().includes('WIKIPEDIA')
        );
    } else if (sourceLang === 'English' && targetLang === 'Japanese') {
        // ENG -> JPN: Wisdom + Oxford + Wikipedia
        filteredEntries = dictEntries.filter(([name]) =>
            name.includes('ウィズダム') || name === 'Oxford Dictionary of English' || name.toUpperCase().includes('WIKIPEDIA')
        );
    } else {
        // Other: General keyword filtering
        const langMap = {
            'English': ['English', '英英', '英和', 'Oxford', 'Merriam'],
            'Japanese': ['Japanese', '日本語', '和英', '英和', '国語', '辞書', 'ウィズダム', 'Crown', 'クラウン', 'スーパー大辞林']
        };
        const allowedKeywords = [
            ...(langMap[sourceLang] || [sourceLang]),
            ...(langMap[targetLang] || [targetLang]),
            'WIKIPEDIA'
        ];
        filteredEntries = dictEntries.filter(([name]) => {
            const upperName = name.toUpperCase();
            return allowedKeywords.some(kw => upperName.includes(kw.toUpperCase()));
        });
    }

    if (filteredEntries.length === 0) {
        resultContainer.innerHTML = '<div class="dict-block"><p class="dict-definition">No results found in relevant ' + sourceLang + '/' + targetLang + ' dictionaries.</p></div>';
        resultContainer.classList.remove('hidden');
        updateWindowSize();
        return;
    }

    // Sort: Wikipedia at bottom, others prioritized
    filteredEntries.sort((a, b) => {
        if (a[0].toUpperCase().includes('WIKIPEDIA')) return 1;
        if (b[0].toUpperCase().includes('WIKIPEDIA')) return -1;
        return 0;
    });

    let firstSummary = "";

    filteredEntries.forEach(([name, definition]) => {
        const block = document.createElement('div');
        block.className = 'dict-block';

        const title = document.createElement('div');
        title.className = 'dict-title';
        title.textContent = name;

        // Visual refinement: bolding and line-breaks for better readability
        const def = document.createElement('div');
        def.className = 'dict-definition';

        let formatted = definition
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            // 1. Bold the headword / phonetics at start
            // Oxford style: word | phonetics |
            // Wisdom style: word 【reading】
            .replace(/^([^|\n]+?\|[^|\n]+\|)/, '<strong>$1</strong>')
            .replace(/^([^|\n]+? 【[^】\n]+】)/, '<strong>$1</strong>')

            // 2. Formatting markers
            .replace(/▸/g, '<br>▸')
            .replace(/•/g, '<br>•')

            // 3. Bold numbered items (1, 2, 3...) and add line breaks
            // This catches numbers at start of line, after newlines, or after periods/spaces
            .replace(/(\.|\?|!|\s|^)(\d+)\s/g, (match, p1, p2) => {
                const num = p2;
                // If it's the very first number at the start of the string, or it follows a period/space
                // we want to add a break if it's not the very beginning of the whole definition.
                if (match.trim() === num || (p1 && p1.length > 0 && !p1.trim())) {
                    // Start of line or just space
                    if (!p1 || match.startsWith(num)) return `<strong>${num}</strong> `;
                }
                return `<br><br><strong>${num}</strong> `;
            })

            // 4. Handle remaining newlines
            .replace(/\n/g, '<br>');

        def.innerHTML = formatted;

        block.appendChild(title);
        block.appendChild(def);
        resultContainer.appendChild(block);

        // Get only the first line/brief summary for the CSV/history view
        if (!firstSummary) {
            const lines = definition.split('\n').filter(l => l.trim().length > 0);
            firstSummary = lines[0] ? lines[0].substring(0, 150) : "";
        }
    });

    resultContainer.classList.remove('hidden');
    updateWindowSize();

    // Persist
    lastLookupWord = text;
    lastLookupSourceLang = sourceLang;
    lastLookupTargetLang = targetLang;

    window.electronAPI.saveHistory({
        original: text,
        translated: firstSummary, // Simplified summary without examples
        sourceLang,
        targetLang
    });
    window.electronAPI.saveHistoryJson({
        original: text,
        translated: firstSummary,
        sourceLang,
        targetLang
    });
}

searchInput.addEventListener('input', triggerSearch);

init();
