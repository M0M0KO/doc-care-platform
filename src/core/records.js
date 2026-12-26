function newCareId(prefix, records) {
  return `${prefix}-${String(records.length + 1).padStart(4, '0')}`;
}
function companionNow() {
  return new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
}

export { newCareId, companionNow };
