const labels = {
  name: ['账号名称', '账户名称', '名称', 'name'],
  login: ['登录账号', '登录账户', '账号', '账户', '邮箱', '用户名', '手机号', 'email', 'username', 'login'],
  password: ['密码', 'password'],
  otpInput: ['2FA 验证器密钥', '2FA 密钥', '2FA长码', '2FA', 'TOTP', '验证器密钥', '密钥', 'secret'],
  website: ['网站', '网址', '链接', 'website', 'url'],
  note: ['备注', '说明', 'notes', 'note'],
  group: ['所属分组', '分组', 'group'],
  client: ['启动客户端', '客户端', '平台', 'client', 'platform']
};
const labelFields = new Map(Object.entries(labels).flatMap(([field, names]) =>
  names.map(name => [normalize(name), field])));
const labelPattern = [...labelFields.keys()].sort((a, b) => b.length - a.length)
  .map(label => label.replace(/ /g, '\\s*')).join('|');
const fieldPattern = new RegExp(`(?:^|[\\s，,；;、。])(${labelPattern})[ \\t]*(?:[:：=]|为|是)[ \\t]*`, 'giu');
const clientNames = {
  'chatgpt-desktop': ['chatgpt', 'chatgpt 桌面版', 'gpt', 'codex 桌面版'],
  'chatgpt-web': ['chatgpt 网页', 'chatgpt 网页版', 'chatgpt 网页窗口'],
  'codex-cli': ['codex', 'codex cli'],
  'claude-code': ['claude', 'claude code'],
  'claude-web': ['claude 网页', 'claude 网页版', 'claude 网页窗口'],
  'antigravity-app': ['antigravity', 'antigravity 桌面版'],
  'antigravity-ide': ['antigravity ide']
};
const clientAliases = Object.entries(clientNames).flatMap(([id, aliases]) =>
  [id, ...aliases].map(alias => ({id, alias}))).sort((a, b) => b.alias.length - a.alias.length);
const emailPattern = /[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
const groupPhrase = /(?:放(?:进|入|到)|加(?:入|进|到)|归(?:到|入|类到))\s*[「“"]?([^，,；;。\r\n」”"]+)/u;

export function parseAccountRows(text) {
  const lines = text.split(/\r?\n/).map((line, index) => ({line, number: index + 1})).filter(row => row.line.trim());
  const email = new RegExp(`^${emailPattern.source}$`, 'i');
  if (!lines.some(({line}) => email.test(line.split('---')[0].trim()) && line.includes('---'))) return null;
  const seen = new Set();
  return lines.map(({line, number}) => {
    const parts = line.split('---');
    const [login, password, otpInput] = parts.map(value => value.trim());
    if (parts.length !== 3 || !email.test(login) || !password || !otpInput)
      throw new Error(`第 ${number} 行：请使用「邮箱---密码---2FA 密钥」。`);
    if (login.length > 250 || password.length > 1024 || otpInput.length > 4096)
      throw new Error(`第 ${number} 行：邮箱、密码或 2FA 密钥超过长度限制。`);
    const key = login.toLowerCase();
    if (seen.has(key)) throw new Error(`第 ${number} 行：邮箱在这批数据中重复。`);
    seen.add(key);
    return {number, login, password, otpInput};
  });
}
let discoveredModels;
let selectedModel;

export function importAssistantChannel(value, address) {
  const input = value.trim();
  if (!input.startsWith('{')) {
    if (!address.trim()) throw new Error('单独填写密钥时，请同时填写 API 地址。');
    return {baseUrl: address.trim(), key: input};
  }
  let options;
  try { options = JSON.parse(input).provider?.openai?.options; }
  catch { throw new Error('API 配置 JSON 格式不正确。'); }
  if (typeof options?.baseURL !== 'string' || typeof options.apiKey !== 'string')
    throw new Error('请粘贴包含 baseURL 和 apiKey 的 OpenAI 配置。');
  return {baseUrl: options.baseURL.trim(), key: options.apiKey.trim()};
}

export function showAssistantModels(ids, discovered = false) {
  if (discovered) discoveredModels = ids;
  const choices = discoveredModels ?? ids;
  const select = document.getElementById('assistant-model');
  select.replaceChildren(...choices.map(id => new Option(id, id)));
  if (choices.includes(selectedModel)) select.value = selectedModel;
  select.disabled = !choices.length;
  select.onchange = () => { selectedModel = select.value; };
}

function normalize(value) {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function parseAccountText(text, groups, suggestion = {}) {
  const matches = [...text.matchAll(fieldPattern)];
  const fields = {};
  const notices = [];
  const prefix = text.slice(0, matches[0]?.index ?? text.length).trim();
  for (const [index, match] of matches.entries()) {
    const label = normalize(match[1]);
    const field = labelFields.get(label) || labelFields.get(label.replace(/ /g, ''));
    const end = matches[index + 1]?.index ?? text.length;
    let raw = text.slice(match.index + match[0].length, end).trim();
    const nextClause = /[，,；;。]\s*(?=(?:放(?:进|入|到)|加(?:入|进|到)|归(?:到|入|类到)))/u.exec(raw);
    if (nextClause && field !== 'password' && field !== 'otpInput') raw = raw.slice(0, nextClause.index);
    // Preserve punctuation in secrets. Use newlines to delimit values that contain other field labels.
    const value = field === 'password' || field === 'otpInput' ? raw : raw.replace(/[,，;；、。]+$/u, '').trimEnd();
    if (!value) continue;
    if (fields[field] !== undefined && fields[field] !== value) {
      throw new Error('检测到同一字段有多个值。请每次只填写一个账号，每项保留一个值。');
    }
    fields[field] = value;
  }
  const emails = [...new Set((fields.login || prefix).match(emailPattern) || [])];
  if (fields.login && emails.length === 1) fields.login = emails[0];
  if (!fields.login && emails.length === 1) fields.login = emails[0];
  if (!fields.login && emails.length > 1) notices.push('发现多个邮箱，请用「登录账号：」指定要添加的账号。');
  const otpLink = prefix.match(/otpauth:\/\/totp\/[^\s，；、]+/i)?.[0];
  if (!fields.otpInput && otpLink) fields.otpInput = otpLink;
  const explicitClient = fields.client || suggestion.client;
  let clientText = normalize(explicitClient || prefix.replace(emailPattern, ' ').replaceAll(otpLink || '\u0000', ''));
  const clients = new Set();
  for (const {id, alias} of clientAliases) {
    if (explicitClient) {
      if (alias === clientText) clients.add(id);
      continue;
    }
    const pattern = new RegExp(`(^|[^a-z0-9@.])${alias}(?=$|[^a-z0-9@.-])`);
    if (!pattern.test(clientText)) continue;
    clients.add(id);
    clientText = clientText.replace(pattern, '$1 ');
  }
  const chosenClient = clients.size === 1 ? [...clients][0] : null;
  if (!explicitClient && clients.size > 1) notices.push('发现多个客户端，请用「客户端：」指定一个。');
  if (explicitClient && !chosenClient) notices.push('未识别客户端，请填写完整的客户端名称。');
  if (!matches.length && !fields.login && !fields.otpInput && !chosenClient && !suggestion.name)
    throw new Error('未识别到账号信息。请按示例填写，或提供完整邮箱。');
  const groupName = fields.group || suggestion.group || text.match(groupPhrase)?.[1]?.trim();
  const group = groupName && (groups.find(item => normalize(item.name) === normalize(groupName))
    || groups.find(item => normalize(item.name) === normalize(groupName).replace(/(?:分组|组)$/u, '')));
  if (groupName && !group && normalize(groupName) !== '未分组')
    notices.push('找不到指定分组，请填写已有分组名称，或填「未分组」。');
  const draft = {
    name: fields.name || suggestion.name || (chosenClient ? clientNames[chosenClient][0] : ''),
    login: fields.login || '',
    password: fields.password || '',
    otpInput: fields.otpInput || '',
    website: fields.website || '',
    note: fields.note || ''
  };
  if (chosenClient) draft.agentClient = chosenClient;
  if (groupName) draft.groupId = group?.id || null;
  const limits = {name: 100, login: 250, password: 1024, otpInput: 4096, website: 2048, note: 4000};
  for (const [field, limit] of Object.entries(limits)) {
    if (draft[field].length <= limit) continue;
    throw new Error(`${labels[field][0]}超过 ${limit} 个字符，请缩短后重试。`);
  }
  return {draft, notices};
}
