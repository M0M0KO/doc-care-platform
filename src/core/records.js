function newCareId(prefix, records) {
  return `${prefix}-${String(records.length + 1).padStart(4, '0')}`;
}
function companionNow() {
  return new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
}

// Record references must also work at older HTTP bookmarks without crypto.randomUUID.
function recordRef() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export { newCareId, companionNow, recordRef };
