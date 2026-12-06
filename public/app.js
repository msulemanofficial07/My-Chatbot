const $ = (selector) => document.querySelector(selector);

const loginScreen = $('#loginScreen');
const appShell = $('#appShell');
const loginForm = $('#loginForm');
const registerForm = $('#registerForm');
const loginUsername = $('#loginUsername');
const loginPassword = $('#loginPassword');
const loginError = $('#loginError');
const registerError = $('#registerError');
const conversationList = $('#conversationList');
const messageList = $('#messageList');
const welcomeScreen = $('#welcomeScreen');
const chatScroll = $('#chatScroll');
const messageInput = $('#messageInput');
const sendButton = $('#sendButton');
const memoryModal = $('#memoryModal');
const memoryList = $('#memoryList');
const memoryCount = $('#memoryCount');
const memoryListCount = $('#memoryListCount');
const toast = $('#toast');
const settingsModal = $('#settingsModal');

let currentConversationId = null;
let isSending = false;
let toastTimer = null;
let cachedConversations = [];
let memoryReturnFocus = null;
let settingsReturnFocus = null;
let currentViewRevision = 0;
let authMode = 'login';
let apiKeyConfigured = false;

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || `Request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return payload;
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}

function showLogin() {
  appShell.classList.add('hidden');
  loginScreen.classList.remove('hidden');
  (authMode === 'login' ? loginUsername : $('#registerUsername')).focus();
}

function showApp() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  loginScreen.classList.add('hidden');
  appShell.classList.remove('hidden');
  chatScroll.scrollTop = 0;
}

function formatTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function updateComposerState() {
  sendButton.disabled = isSending || !messageInput.value.trim();
}

function scrollToBottom() {
  chatScroll.scrollTop = chatScroll.scrollHeight;
}

function showWelcome() {
  welcomeScreen.classList.remove('hidden');
  messageList.classList.remove('visible');
  messageList.replaceChildren();
}

function showMessages() {
  welcomeScreen.classList.add('hidden');
  messageList.classList.add('visible');
}

function makeMessageRow(message) {
  const isUser = message.role === 'user';
  const row = document.createElement('article');
  row.className = `message-row ${isUser ? 'user' : 'assistant'}`;

  const avatar = document.createElement('div');
  avatar.className = 'message-avatar';
  avatar.textContent = isUser ? 'Y' : '✳';
  avatar.setAttribute('aria-hidden', 'true');

  const body = document.createElement('div');
  body.className = 'message-body';

  const meta = document.createElement('div');
  meta.className = 'message-meta';
  const name = document.createElement('span');
  name.textContent = isUser ? 'You' : 'Personal AI';
  meta.append(name);
  if (message.created_at) {
    const time = document.createElement('span');
    time.className = 'message-time';
    time.textContent = formatTime(message.created_at);
    meta.append(time);
  }

  const content = document.createElement('div');
  content.className = 'message-content';
  content.textContent = message.content;

  body.append(meta, content);
  row.append(avatar, body);
  return row;
}

function appendMessage(message) {
  showMessages();
  messageList.append(makeMessageRow(message));
  scrollToBottom();
}

function appendPendingMessage() {
  const row = document.createElement('article');
  row.className = 'message-row assistant pending-row';
  row.id = 'pendingMessage';
  const avatar = document.createElement('div');
  avatar.className = 'message-avatar';
  avatar.textContent = '✳';
  const body = document.createElement('div');
  body.className = 'message-body';
  const meta = document.createElement('div');
  meta.className = 'message-meta';
  meta.textContent = 'Personal AI';
  const indicator = document.createElement('div');
  indicator.className = 'typing-indicator';
  indicator.setAttribute('aria-label', 'Assistant is thinking');
  for (let i = 0; i < 3; i += 1) indicator.append(document.createElement('i'));
  body.append(meta, indicator);
  row.append(avatar, body);
  showMessages();
  messageList.append(row);
  scrollToBottom();
  return row;
}

function renderConversations(items = []) {
  cachedConversations = items;
  conversationList.replaceChildren();
  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-history';
    empty.textContent = 'No conversations yet. Select “New conversation” above to begin.';
    conversationList.append(empty);
    return;
  }

  for (const conversation of items) {
    const row = document.createElement('div');
    row.className = `conversation-item${conversation.id === currentConversationId ? ' active' : ''}`;

    const select = document.createElement('button');
    select.className = 'conversation-select';
    select.type = 'button';
    select.textContent = conversation.title || 'New conversation';
    select.title = conversation.title || 'New conversation';
    if (conversation.id === currentConversationId) select.setAttribute('aria-current', 'page');
    select.addEventListener('click', () => openConversation(conversation.id));

    const remove = document.createElement('button');
    remove.className = 'delete-chat-button';
    remove.type = 'button';
    remove.textContent = '×';
    remove.title = 'Delete conversation';
    remove.setAttribute('aria-label', `Delete ${conversation.title || 'conversation'}`);
    remove.addEventListener('click', async (event) => {
      event.stopPropagation();
      const confirmed = window.confirm('Delete this conversation and its messages? This cannot be undone.');
      if (!confirmed) return;
      try {
        await api(`/api/conversations/${encodeURIComponent(conversation.id)}`, { method: 'DELETE' });
        if (currentConversationId === conversation.id) {
          currentViewRevision += 1;
          currentConversationId = null;
          showWelcome();
        }
        await refreshConversations();
        showToast('Conversation deleted.');
      } catch (error) {
        showToast(error.message);
      }
    });

    row.append(select, remove);
    conversationList.append(row);
  }
}

async function refreshConversations() {
  const data = await api('/api/conversations');
  renderConversations(data.conversations || []);
}

async function openConversation(id) {
  const viewRevision = ++currentViewRevision;
  currentConversationId = id;
  renderConversations(cachedConversations);
  try {
    const data = await api(`/api/conversations/${encodeURIComponent(id)}/messages`);
    if (viewRevision !== currentViewRevision) return;
    messageList.replaceChildren();
    if (!data.messages.length) showWelcome();
    else {
      showMessages();
      for (const message of data.messages) messageList.append(makeMessageRow(message));
    }
    scrollToBottom();
    closeSidebarOnMobile();
  } catch (error) {
    if (viewRevision === currentViewRevision) showToast(error.message);
  }
}

function startNewConversation() {
  currentViewRevision += 1;
  currentConversationId = null;
  showWelcome();
  renderConversations(cachedConversations);
  messageInput.focus();
  closeSidebarOnMobile();
}

async function sendMessage(rawMessage = messageInput.value) {
  const message = rawMessage.trim();
  if (!message || isSending) return;

  const viewRevision = currentViewRevision;
  const conversationId = currentConversationId;
  isSending = true;
  messageInput.value = '';
  messageInput.style.height = 'auto';
  sendButton.setAttribute('aria-busy', 'true');
  updateComposerState();

  try {
    appendMessage({ role: 'user', content: message, created_at: new Date().toISOString() });
    const pending = appendPendingMessage();

    try {
      const result = await api('/api/chat', {
        method: 'POST',
        body: JSON.stringify({ conversationId, message })
      });
      pending.remove();
      if (viewRevision === currentViewRevision) {
        currentConversationId = result.conversationId;
        appendMessage({ role: 'assistant', content: result.reply, created_at: new Date().toISOString() });
      }
      renderConversations(result.conversations || []);
      if (typeof result.memoryCount === 'number') memoryCount.textContent = String(result.memoryCount);
      // Refresh the memory total after the selective background memory task has had a moment to finish.
      window.setTimeout(refreshMemoryCount, 1600);
    } catch (error) {
      pending.remove();
      if (viewRevision === currentViewRevision) {
        appendMessage({ role: 'assistant', content: `I couldn't complete that response. ${error.message}`, created_at: new Date().toISOString() });
      }
      await refreshConversations();
    }
  } catch (error) {
    showToast(error.message);
  } finally {
    isSending = false;
    sendButton.removeAttribute('aria-busy');
    updateComposerState();
    messageInput.focus();
  }
}

async function refreshMemoryCount() {
  try {
    const data = await api('/api/memories');
    memoryCount.textContent = String((data.memories || []).length);
  } catch {
    // The count is a convenience; a later page load can refresh it.
  }
}

function categoryLabel(category) {
  return String(category || 'other').replaceAll('_', ' ');
}

function renderMemories(items = []) {
  memoryList.replaceChildren();
  memoryCount.textContent = String(items.length);
  memoryListCount.textContent = `${items.length} ${items.length === 1 ? 'item' : 'items'}`;

  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'memory-empty';
    empty.textContent = 'No saved memories yet. Add a preference, goal, or project above. The assistant may also save selected non-sensitive details from your messages.';
    memoryList.append(empty);
    return;
  }

  for (const memory of items) {
    const row = document.createElement('div');
    row.className = 'memory-item';
    const category = document.createElement('span');
    category.className = 'memory-category';
    category.textContent = categoryLabel(memory.category);
    const content = document.createElement('div');
    content.className = 'memory-item-text';
    content.textContent = memory.content;
    const remove = document.createElement('button');
    remove.className = 'memory-delete';
    remove.type = 'button';
    remove.textContent = '×';
    remove.title = 'Delete this memory';
    remove.setAttribute('aria-label', 'Delete memory');
    remove.addEventListener('click', async () => {
      if (!window.confirm('Delete this saved memory?')) return;
      try {
        await api(`/api/memories/${memory.id}`, { method: 'DELETE' });
        await loadMemories();
        showToast('Memory deleted.');
      } catch (error) {
        showToast(error.message);
      }
    });
    row.append(category, content, remove);
    memoryList.append(row);
  }
}

async function loadMemories() {
  const data = await api('/api/memories');
  renderMemories(data.memories || []);
}

async function openMemoryModal() {
  memoryReturnFocus = document.activeElement;
  memoryModal.classList.remove('hidden');
  memoryModal.querySelector('.modal-card').focus();
  try {
    await loadMemories();
  } catch (error) {
    showToast(error.message);
  }
}

function closeMemoryModal() {
  if (memoryModal.classList.contains('hidden')) return;
  memoryModal.classList.add('hidden');
  if (memoryReturnFocus instanceof HTMLElement) memoryReturnFocus.focus();
}

function closeSidebarOnMobile() {
  if (window.matchMedia('(max-width: 760px)').matches) {
    $('#sidebar').classList.remove('open');
    $('#openSidebar').setAttribute('aria-expanded', 'false');
  }
}

function setAuthMode(mode) {
  authMode = mode;
  const registering = mode === 'register';
  loginForm.classList.toggle('hidden', registering);
  registerForm.classList.toggle('hidden', !registering);
  $('#loginTitle').textContent = registering ? 'Create your account.' : 'Welcome back.';
  $('.login-copy').textContent = registering
    ? 'Choose a username and password. Your chats will be private to your account.'
    : 'Sign in to open your private conversations.';
  $('#authModeToggle').textContent = registering ? 'Already have an account? Sign in' : 'New here? Create an account';
  loginError.textContent = '';
  registerError.textContent = '';
  loginPassword.value = '';
  $('#registerPassword').value = '';
  $('#registerPasswordConfirm').value = '';
  if (!loginScreen.classList.contains('hidden')) {
    (registering ? $('#registerUsername') : loginUsername).focus();
  }
}

$('#authModeToggle').addEventListener('click', () => {
  setAuthMode(authMode === 'login' ? 'register' : 'login');
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  loginError.textContent = '';
  const submitButton = loginForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  submitButton.setAttribute('aria-busy', 'true');
  submitButton.firstChild.textContent = 'Signing in ';
  try {
    await api('/api/login', {
      method: 'POST',
      body: JSON.stringify({ username: loginUsername.value, password: loginPassword.value })
    });
    loginPassword.value = '';
    await enterApp();
  } catch (error) {
    loginError.textContent = error.message;
    loginPassword.select();
  } finally {
    submitButton.disabled = false;
    submitButton.removeAttribute('aria-busy');
    submitButton.firstChild.textContent = 'Sign in ';
  }
});

registerForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  registerError.textContent = '';
  const password = $('#registerPassword').value;
  if (password !== $('#registerPasswordConfirm').value) {
    registerError.textContent = 'The passwords do not match.';
    return;
  }
  const submitButton = registerForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  submitButton.setAttribute('aria-busy', 'true');
  submitButton.firstChild.textContent = 'Creating account ';
  try {
    await api('/api/register', {
      method: 'POST',
      body: JSON.stringify({ username: $('#registerUsername').value, password })
    });
    registerForm.reset();
    await enterApp();
  } catch (error) {
    registerError.textContent = error.message;
  } finally {
    submitButton.disabled = false;
    submitButton.removeAttribute('aria-busy');
    submitButton.firstChild.textContent = 'Create account ';
  }
});

async function enterApp() {
  try {
    const me = await api('/api/me');
    apiKeyConfigured = me.apiConfigured === true;
    $('#accountLabel').textContent = me.username;
    $('#accountUsername').textContent = me.username;
    $('#modelLabel').textContent = `Model: ${me.model || 'AI assistant'}`;
    $('#settingsModel').textContent = me.model || 'AI assistant';
    updateApiKeyStatus(apiKeyConfigured);
    memoryCount.textContent = String(me.memoryCount || 0);
    await refreshConversations();
    showApp();
    if (!apiKeyConfigured) showToast('Add your OpenAI API key in Settings before chatting.');
  } catch (error) {
    if (error.status === 401) showLogin();
    else {
      showLogin();
      showToast(error.message);
    }
  }
}

function updateApiKeyStatus(configured) {
  apiKeyConfigured = configured;
  const status = $('#settingsApiStatus');
  status.textContent = configured ? 'Key saved' : 'Key needed';
  status.classList.toggle('configured', configured);
  $('#apiKeyStatus').textContent = configured ? 'Saved securely' : 'Not set';
  $('#apiKeyStatus').classList.toggle('configured', configured);
  $('#removeApiKeyButton').disabled = !configured;
  $('#assistantStatusText').textContent = configured ? 'Your API key is ready' : 'Add your API key';
  $('#assistantStatusDot').classList.toggle('needs-setup', !configured);
}

// Chat controls
$('#newChatButton').addEventListener('click', startNewConversation);
$('#chatForm').addEventListener('submit', (event) => {
  event.preventDefault();
  sendMessage();
});
messageInput.addEventListener('input', () => {
  messageInput.style.height = 'auto';
  messageInput.style.height = `${Math.min(messageInput.scrollHeight, 180)}px`;
  updateComposerState();
});
messageInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    sendMessage();
  }
});
document.querySelectorAll('.prompt-card').forEach((button) => {
  button.addEventListener('click', () => sendMessage(button.dataset.prompt || ''));
});

// Memory controls
$('#memoryButton').addEventListener('click', openMemoryModal);
$('#topMemoryButton').addEventListener('click', openMemoryModal);
$('#closeMemoryModal').addEventListener('click', closeMemoryModal);
memoryModal.addEventListener('click', (event) => {
  if (event.target === memoryModal) closeMemoryModal();
});
function toggleTheme() {
  document.body.classList.toggle('light-theme');
  const light = document.body.classList.contains('light-theme');
  const label = light ? 'Use dark theme' : 'Use light theme';
  $('#themeLabel').textContent = label;
  $('#settingsThemeButton').textContent = label;
  try { localStorage.setItem('personal-ai-theme', light ? 'light' : 'dark'); } catch { /* Ignore unavailable storage. */ }
}
function closeSettingsModal() {
  if (settingsModal.classList.contains('hidden')) return;
  settingsModal.classList.add('hidden');
  if (settingsReturnFocus instanceof HTMLElement) settingsReturnFocus.focus();
}
$('#homeButton').addEventListener('click', () => {
  currentViewRevision += 1;
  currentConversationId = null;
  showWelcome();
  renderConversations(cachedConversations);
  closeSidebarOnMobile();
  messageInput.focus();
});
function openSettingsModal() {
  settingsReturnFocus = document.activeElement;
  settingsModal.classList.remove('hidden');
  settingsModal.querySelector('.modal-card').focus();
}
$('#settingsButton').addEventListener('click', openSettingsModal);
$('#closeSettingsModal').addEventListener('click', closeSettingsModal);
settingsModal.addEventListener('click', (event) => {
  if (event.target === settingsModal) closeSettingsModal();
});
$('#settingsThemeButton').addEventListener('click', toggleTheme);
$('#apiKeyForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('#apiKeyInput');
  const errorBox = $('#apiKeyError');
  errorBox.textContent = '';
  try {
    const data = await api('/api/account/api-key', {
      method: 'PUT',
      body: JSON.stringify({ apiKey: input.value })
    });
    input.value = '';
    updateApiKeyStatus(data.configured === true);
    showToast('Your API key was saved securely.');
  } catch (error) {
    errorBox.textContent = error.message;
  }
});
$('#removeApiKeyButton').addEventListener('click', async () => {
  if (!apiKeyConfigured || !window.confirm('Remove your saved OpenAI API key? Chat will stop working until you add another.')) return;
  $('#apiKeyError').textContent = '';
  try {
    const data = await api('/api/account/api-key', { method: 'DELETE' });
    updateApiKeyStatus(data.configured === true);
    showToast('Your saved API key was removed.');
  } catch (error) {
    $('#apiKeyError').textContent = error.message;
  }
});
$('#deleteAccountForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const passwordInput = $('#deleteAccountPassword');
  const errorBox = $('#deleteAccountError');
  errorBox.textContent = '';
  if (!window.confirm('Permanently delete your account, chats, memories, and saved API key? This cannot be undone.')) return;
  try {
    await api('/api/account', {
      method: 'DELETE',
      body: JSON.stringify({ password: passwordInput.value })
    });
    settingsModal.classList.add('hidden');
    $('#loginForm').reset();
    $('#registerForm').reset();
    passwordInput.value = '';
    setAuthMode('login');
    showLogin();
    showToast('Your account and its data were deleted.');
  } catch (error) {
    errorBox.textContent = error.message;
    passwordInput.select();
  }
});
$('#memoryForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('#memoryInput');
  const errorBox = $('#memoryError');
  errorBox.textContent = '';
  try {
    await api('/api/memories', {
      method: 'POST',
      body: JSON.stringify({ content: input.value, category: $('#memoryCategory').value })
    });
    input.value = '';
    await loadMemories();
    showToast('Memory saved.');
  } catch (error) {
    errorBox.textContent = error.message;
  }
});

// Appearance and app lock
$('#themeButton').addEventListener('click', () => {
  toggleTheme();
});
$('#logoutButton').addEventListener('click', async () => {
  try {
    await api('/api/logout', { method: 'POST', body: '{}' });
    currentConversationId = null;
    loginForm.reset();
    registerForm.reset();
    setAuthMode('login');
    showLogin();
  } catch (error) {
    showToast(`Could not lock the app. ${error.message}`);
  }
});
$('#openSidebar').addEventListener('click', () => {
  $('#sidebar').classList.add('open');
  $('#openSidebar').setAttribute('aria-expanded', 'true');
});
$('#closeSidebar').addEventListener('click', closeSidebarOnMobile);
$('#sidebarOverlay').addEventListener('click', closeSidebarOnMobile);
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  closeMemoryModal();
  closeSettingsModal();
  closeSidebarOnMobile();
});

// Restore the selected appearance and check whether a valid session exists.
try {
  if (localStorage.getItem('personal-ai-theme') === 'light') document.body.classList.add('light-theme');
} catch { /* Ignore unavailable storage. */ }
const initialLightTheme = document.body.classList.contains('light-theme');
$('#themeLabel').textContent = initialLightTheme ? 'Use dark theme' : 'Use light theme';
$('#settingsThemeButton').textContent = initialLightTheme ? 'Use dark theme' : 'Use light theme';

(async function initialize() {
  try {
    await enterApp();
  } catch {
    showLogin();
  }
})();
