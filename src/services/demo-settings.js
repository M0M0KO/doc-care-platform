// Only these reusable defaults cross the workspace boundary. Never copy form
// data wholesale: it can include a provider key, a grant, or custom prompts.
const record = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
const inRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined);

export function cleanApiDefaults(value) {
  if (!record(value)) return null;
  const provider = own(value, 'provider'),
    model = own(value, 'model'),
    limit = own(value, 'limit'),
    maxTokens = own(value, 'maxTokens'),
    effort = own(value, 'effort');
  if (
    !['openai', 'deepseek'].includes(provider) ||
    typeof model !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(model) ||
    /^sk-/i.test(model) ||
    !inRange(limit, 1, 100) ||
    !inRange(maxTokens, 128, 4096) ||
    !['auto', 'none', 'low', 'medium', 'high'].includes(effort)
  )
    return null;
  return { provider, model, limit, maxTokens, effort };
}

function cleanRules(value) {
  if (!record(value)) return null;
  const rules = {};
  for (const field of ['missingMinutes', 'removedMinutes', 'callMinutes', 'careIntervalMinutes']) {
    const minutes = own(value, field);
    if (!inRange(minutes, 1, 10080)) return null;
    rules[field] = minutes;
  }
  return rules.callMinutes >= Math.max(rules.missingMinutes, rules.removedMinutes) ? rules : null;
}

function cleanPreferences(value) {
  if (!record(value)) return null;
  const result = {};
  const time = own(value, 'callback');
  if (typeof time === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time)) result.callback = time;
  if (typeof own(value, 'shortcuts') === 'boolean') result.shortcuts = value.shortcuts;
  const wait = own(value, 'waitHours');
  if (record(wait)) {
    const hours = {};
    for (const key of ['reply', 'review', 'handover']) {
      const duration = own(wait, key);
      if (inRange(duration, 1, 720)) hours[key] = duration;
    }
    if (Object.keys(hours).length) result.waitHours = hours;
  }
  return Object.keys(result).length ? result : null;
}

// The in-memory workspace and the sharedSettings block use the same names.
// Apply this whitelist when restoring a remote snapshot as well as when saving.
export function cleanSharedSettings(value) {
  if (!record(value)) return {};
  const result = {};
  const careRules = cleanRules(own(value, 'careRules'));
  const preferences = cleanPreferences(own(value, 'preferences'));
  const apiDefaults = cleanApiDefaults(own(value, 'apiDefaults'));
  if (careRules) result.careRules = careRules;
  if (preferences) result.preferences = preferences;
  if (apiDefaults) result.apiDefaults = apiDefaults;
  return result;
}
