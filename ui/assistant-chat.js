import {byId, escape, icon} from './components.js';
import {native} from './bridge.js';

const conversation = [];
let pending = false;
let failure = '';

export function paintAssistantChat() {
  const log = byId('assistant-chat-log');
  if (!log) return;
  log.innerHTML = conversation.length ? conversation.map(message => `
    <article class="assistant-message ${message.role}"><small>${message.role === 'user' ? '你' : '助手'}</small>
    <div>${escape(message.content)}</div></article>`).join('') :
    '<div class="assistant-empty"><h3>今天想聊点什么？</h3><p>可以问问题、整理思路，或者打开账号管理处理本机账号。</p></div>';
  if (pending) log.insertAdjacentHTML('beforeend', '<p class="field-hint">助手正在回复…</p>');
  log.scrollTop = log.scrollHeight;
  byId('assistant-chat-error').textContent = failure;
  byId('assistant-chat-send').disabled = pending;
  byId('assistant-chat-new').disabled = pending;
}

export function resetAssistantChat() {
  if (pending) return;
  conversation.length = 0;
  failure = '';
  byId('assistant-chat-input').value = '';
  paintAssistantChat();
  byId('assistant-chat-input').focus();
}

export async function sendAssistantChat() {
  const input = byId('assistant-chat-input');
  const content = input.value.trim();
  if (!content || pending) return;
  conversation.push({role: 'user', content});
  pending = true;
  failure = '';
  input.value = '';
  paintAssistantChat();
  try {
    const reply = await native('assistantChat', {model: byId('assistant-model').value, messages: conversation.slice(-21)});
    conversation.push({role: 'assistant', content: reply});
  } catch (error) {
    conversation.pop();
    failure = error.message;
    const live = byId('assistant-chat-input');
    if (live && !live.value) live.value = content;
  } finally {
    pending = false;
    paintAssistantChat();
  }
}

export function showAssistantAccounts(accounts, term = '') {
  const query = term.trim().toLowerCase();
  const results = accounts.filter(account => !query || [account.name, account.login].some(text => text.toLowerCase().includes(query)));
  byId('assistant-accounts').innerHTML = results.length ? results.map(account =>
    `<button type="button" class="secondary assistant-account" data-action="detail" data-id="${escape(account.id)}">
      <span>${escape(account.name)} · ${escape(account.login)}</span>${icon('chevron-right')}</button>`).join('') :
    '<p class="field-hint">没有匹配的账号。</p>';
}
