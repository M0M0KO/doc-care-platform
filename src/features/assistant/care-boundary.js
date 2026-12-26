// Share the same triage for local answers and the model gateway. No network lookup.
export function localCareIntent(question) {
  const q = String(question).normalize('NFKC').toLowerCase();
  const compact = q.replace(/[\s,。!！?？、，]/g, '');
  if (
    /呼吸困难|不能呼吸|呼吸停止|停止呼吸|没(?:有|了)?呼吸|喘不过气|叫不醒.*突然|突然.*叫不醒|突然没反应|大量出血|窒息|紧急|急救|急症|emergency|urgent|choking|can(?:not|'t|’t)breathe|notbreathing|unresponsivesuddenly|suddenlyunresponsive|severebleeding/.test(
      compact,
    )
  )
    return 'urgent';
  if (
    /用药|药量|加药|减药|停药|吃药|吃什么药|换药|开药|剂量|诊断|能醒|会醒|多久醒|什么时候醒|预后|治疗|鼻饲|喂药|管路|营养|并发症|感染|痉挛|肺炎|发烧|发热|康复方案|medicin|medicat|drug|dose|dosage|diagnos|prognos|wake\s*up|feed|tube|fever|infection|seizure|pneumonia|spasm|treatment|pain|surgery/.test(
      compact,
    ) ||
    /\btreat\b/.test(q)
  )
    return 'professional';
  return '';
}

// Guard against common accidental pastes. Only synthetic input is allowed in the trial.
export function containsPrivateData(value) {
  return /[\w.+-]+@[\w.-]+|https?:\/\/|(?:DOC|REPORT|SRV|CHAT|VISIT|DEVICE)-\d+|sk-[\w-]{8,}|(?:\d[ -]?){11,}|身份证|住院号|病案号|姓名[:：]/i.test(
    value.normalize('NFKC'),
  );
}
