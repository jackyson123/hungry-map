/* Hungry Map「長者友善本地標籤」
 * 用戶自己為食肆加標籤，只存 localStorage，唔加新數據來源、唔上傳。
 * 純邏輯模組：瀏覽器掛 window.ElderTags，Node test 用 module.exports。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ElderTags = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const STORAGE_KEY = 'hm-elder-tags.v1';

  const TAG_DEFS = [
    { id: 'soft', zh: '軟餐', en: 'Soft food', emoji: '🍲' },
    { id: 'lowsalt', zh: '少鹽', en: 'Low salt', emoji: '🧂' },
    { id: 'wheelchair', zh: '輪椅友善', en: 'Wheelchair friendly', emoji: '♿' },
    { id: 'quiet', zh: '靜啲', en: 'Quieter', emoji: '🤫' }
  ];
  const TAG_IDS = TAG_DEFS.map(t => t.id);

  function tagLabel(id, lang) {
    const def = TAG_DEFS.find(t => t.id === id);
    if (!def) return id;
    return def.emoji + ' ' + (lang === 'en' ? def.en : def.zh);
  }

  function sanitizeTags(tags) {
    if (!Array.isArray(tags)) return [];
    return TAG_IDS.filter(id => tags.includes(id));
  }

  function emptyData() { return { version: 1, places: {} }; }

  function loadData(storage) {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) return emptyData();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.places || typeof parsed.places !== 'object') {
        return emptyData();
      }
      const places = {};
      Object.keys(parsed.places).forEach(id => {
        const entry = parsed.places[id] || {};
        const tags = sanitizeTags(entry.tags);
        if (!tags.length) return;
        places[String(id)] = {
          name: typeof entry.name === 'string' ? entry.name : '',
          address: typeof entry.address === 'string' ? entry.address : '',
          lat: typeof entry.lat === 'number' ? entry.lat : null,
          lng: typeof entry.lng === 'number' ? entry.lng : null,
          tags
        };
      });
      return { version: 1, places };
    } catch (e) {
      return emptyData();
    }
  }

  function saveData(storage, data) {
    storage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  /* storage: localStorage 或任何有 getItem/setItem/removeItem 嘅物件 */
  function createStore(storage) {
    let data = loadData(storage);
    let clearArmedAt = 0;

    function persist() { saveData(storage, data); }

    return {
      getTags(id) {
        const entry = data.places[String(id)];
        return entry ? entry.tags.slice() : [];
      },
      hasTag(id, tagId) {
        return this.getTags(id).includes(tagId);
      },
      /* 撳一次加、再撳取消；place 快照畀分享卡跨區都用到 */
      toggleTag(place, tagId) {
        if (!TAG_IDS.includes(tagId)) return this.getTags(place && place.id);
        const id = String(place.id);
        const current = this.getTags(id);
        const next = current.includes(tagId)
          ? current.filter(t => t !== tagId)
          : sanitizeTags(current.concat(tagId));
        if (!next.length) {
          delete data.places[id];
        } else {
          data.places[id] = {
            name: place.name || '',
            address: place.address || '',
            lat: typeof place.lat === 'number' ? place.lat : null,
            lng: typeof place.lng === 'number' ? place.lng : null,
            tags: next
          };
        }
        persist();
        return next.slice();
      },
      clearPlace(id) {
        delete data.places[String(id)];
        persist();
      },
      /* 清除全部要雙重確認：5 秒內撳第二次先真清 */
      clearAll(now) {
        const ts = typeof now === 'number' ? now : Date.now();
        if (clearArmedAt && ts - clearArmedAt <= 5000) {
          data = emptyData();
          clearArmedAt = 0;
          storage.removeItem(STORAGE_KEY);
          return 'cleared';
        }
        clearArmedAt = ts;
        return 'armed';
      },
      entries() {
        return Object.keys(data.places).map(id => Object.assign({ id }, data.places[id]));
      },
      count() { return Object.keys(data.places).length; },
      reload() { data = loadData(storage); }
    };
  }

  /* 篩選：揀咗嘅標籤要全部有齊（AND），冇揀就全部通過 */
  function matchesFilter(tags, selected) {
    if (!selected || !selected.length) return true;
    const have = sanitizeTags(tags);
    return selected.every(id => have.includes(id));
  }

  function navUrl(entry) {
    if (typeof entry.lat !== 'number' || typeof entry.lng !== 'number') return '';
    return 'https://www.google.com/maps/dir/?api=1&destination=' + entry.lat + ',' + entry.lng + '&travelmode=walking';
  }

  /* WhatsApp 分享卡文字：畀屋企人揀餐廳 */
  function buildShareText(entries, lang) {
    const en = lang === 'en';
    const list = (entries || []).filter(e => sanitizeTags(e.tags).length);
    if (!list.length) {
      return en
        ? '👵 Elder-friendly picks\n(No places tagged yet — add tags in Hungry Map first.)'
        : '👵 長者友善食肆推介\n（未有標籤住，先喺 Hungry Map 為食肆加標籤啦。）';
    }
    const lines = [en ? '👵 Elder-friendly picks — which one shall we go to?' : '👵 長者友善食肆推介，揀邊間好？'];
    list.forEach((e, i) => {
      lines.push('');
      lines.push((i + 1) + '. ' + (e.name || (en ? 'Unnamed place' : '未命名食肆')));
      lines.push('   ' + sanitizeTags(e.tags).map(id => tagLabel(id, lang)).join(' · '));
      if (e.address) lines.push('   📍 ' + e.address);
      const url = navUrl(e);
      if (url) lines.push('   🧭 ' + url);
    });
    lines.push('');
    lines.push(en
      ? 'Tags are our own notes in Hungry Map, for family reference only.'
      : '標籤係我哋自己喺 Hungry Map 記低嘅，畀屋企人參考。');
    return lines.join('\n');
  }

  function whatsAppUrl(text) {
    return 'https://wa.me/?text=' + encodeURIComponent(text);
  }

  return {
    STORAGE_KEY, TAG_DEFS, TAG_IDS, tagLabel, sanitizeTags,
    loadData, createStore, matchesFilter, buildShareText, whatsAppUrl
  };
});
