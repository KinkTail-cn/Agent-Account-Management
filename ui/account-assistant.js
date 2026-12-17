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
const fieldPattern = new RegExp(`(?:^|[\\s，,；;、])(${labelPattern})\\s*[:：=是]\\s*`, 'giu');
const clientNames = {
  'chatgpt-desktop': ['chatgpt', 'chatgpt 桌面版', 'gpt', 'codex 桌面版'],
  'chatgpt-web': ['chatgpt 网页', 'chatgpt 网页版', 'chatgpt 网页窗口'],
  'codex-cli': ['codex', 'codex cli'],
  'claude-code': ['claude', 'claude code'],
  'claude-web': ['claude 网页', 'claude 网页版', 'claude 网页窗口'],
  'antigravity-app': ['antigravity', 'antigravity 桌面版'],
  'antigravity-ide': ['antigravity ide']
};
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
    const raw = text.slice(match.index + match[0].length, end).trim();
    // Preserve punctuation in secrets. Use newlines to delimit values that contain other field labels.
    const value = field === 'password' || field === 'otpInput' ? raw : raw.replace(/[,，;；、]+$/u, '').trimEnd();
    if (!value) continue;
    if (fields[field] !== undefined && fields[field] !== value) {
      throw new Error('检测到同一字段有多个值。请每次只填写一个账号，每项保留一个值。');
    }
    fields[field] = value;
  }
  const emails = [...new Set(prefix.match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi) || [])];
  if (!fields.login && emails.length === 1) fields.login = emails[0];
  if (!fields.login && emails.length > 1) notices.push('发现多个邮箱，请用「登录账号：」指定要添加的账号。');
  const otpLink = prefix.match(/otpauth:\/\/totp\/[^\s，；、]+/i)?.[0];
  if (!fields.otpInput && otpLink) fields.otpInput = otpLink;
  const explicitClient = fields.client || suggestion.client;
  const clientText = normalize(explicitClient || prefix.replaceAll(otpLink || '\u0000', ''));
  const clients = Object.entries(clientNames).filter(([id, aliases]) =>
    explicitClient ? id === clientText || aliases.includes(clientText)
      : aliases.some(alias => new RegExp(`(^|[^a-z0-9@.])${alias}(?=$|[^a-z0-9@.])`).test(clientText)));
  const choices = clients.filter(([, aliases]) => aliases.includes(clientText));
  const chosenClient = choices.length === 1 ? choices[0][0] : clients.length === 1 ? clients[0][0] : null;
  if (explicitClient && !chosenClient) notices.push('未识别客户端，请填写完整的客户端名称。');
  if (!matches.length && !fields.login && !fields.otpInput && !chosenClient && !suggestion.name)
    throw new Error('未识别到账号信息。请按示例填写，或提供完整邮箱。');
  const groupName = fields.group || suggestion.group;
  const group = groupName && groups.find(item => normalize(item.name) === normalize(groupName));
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
