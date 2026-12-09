const messagesDiv = document.getElementById('messages');
const messageInput = document.getElementById('messageInput');
const sendButton = document.getElementById('sendButton');
const connectionStatusSpan = document.getElementById('connectionStatus');
const fileInput = document.getElementById('fileInput');
const fileAttachmentsDiv = document.getElementById('fileAttachments');
const intervalSelect = document.getElementById('intervalSelect');
const countdownDisplay = document.getElementById('countdownDisplay');
const pauseResumeBtn = document.getElementById('pauseResumeBtn');
const clearNowBtn = document.getElementById('clearNowBtn');
const dropOverlay = document.getElementById('dropOverlay');
const imageLightbox = document.getElementById('imageLightbox');
const lightboxImage = document.getElementById('lightboxImage');
const lightboxClose = document.getElementById('lightboxClose');
const lightboxDownload = document.getElementById('lightboxDownload');
const qrLightbox = document.getElementById('qrLightbox');
const qrLightboxClose = document.getElementById('qrLightboxClose');
const qrLightboxImage = document.getElementById('qrLightboxImage');
const newRoomBtn = document.getElementById('newRoomBtn');
const copyRoomUrlBtn = document.getElementById('copyRoomUrlBtn');

let ws = null;
const ownMessageIds = new Set();
let selectedFiles = [];
let fileChipIdCounter = 0;
let nextClearTime = null;
let countdownInterval = null;
let connectedCount = 0;
let myName = '';

const pathParts = window.location.pathname.split('/');
const roomPath = pathParts[1] === 'r' && pathParts[2] ? `/r/${pathParts[2]}` : '';
const apiBase = roomPath;

function connect() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}${apiBase}/ws`;

  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    connectionStatusSpan.textContent = 'Connected ✅';
    connectionStatusSpan.className = 'qr-status connected';
    messageInput.disabled = false;
    fileInput.disabled = false;
    updateSendButton();
    messageInput.focus();
  };

  ws.onclose = () => {
    connectionStatusSpan.textContent = 'Disconnected';
    connectionStatusSpan.className = 'qr-status disconnected';
    messageInput.disabled = true;
    sendButton.disabled = true;
    fileInput.disabled = true;
    setTimeout(connect, 2000);
  };

  ws.onerror = error => {
    console.error('WebSocket error:', error);
    connectionStatusSpan.textContent = 'Error';
    connectionStatusSpan.className = 'qr-status disconnected';
  };

  ws.onmessage = event => {
    const data = JSON.parse(event.data);
    if (data.type === 'clear') {
      clearAllMessages();
      return;
    }
    if (data.type === 'welcome') {
      myName = data.senderName || '';
      return;
    }
    if (data.type === 'config') {
      applyConfig(data.config);
      return;
    }
    if (data.type === 'clients') {
      connectedCount = data.count;
      connectionStatusSpan.textContent = `Connected ✅ · ${connectedCount} device${connectedCount !== 1 ? 's' : ''}`;
      return;
    }
    if (data.type === 'history') {
      clearAllMessages();
      if (Array.isArray(data.messages)) {
        for (const msg of data.messages) {
          const fileId = msg.file?.id || msg.id;
          addMessage(msg.text || '', msg.file, false, fileId || msg.id, msg.senderIp || '', msg.senderName || '');
        }
      }
      return;
    }
    if (data.id && ownMessageIds.has(data.id)) {
      ownMessageIds.delete(data.id);
      return;
    }
    const fileId = data.file?.id || data.id;
    addMessage(data.text || '', data.file, false, fileId || data.id, data.senderIp || '', data.senderName || '');
  };
}

function formatFileSize(bytes) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
}

function isImageFile(file) {
  if (!file) return false;
  const imageTypes = [
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
    'image/gif',
    'image/svg+xml',
    'image/bmp',
    'image/avif',
    'image/tiff',
    'image/x-icon'
  ];
  if (file.type && imageTypes.includes(file.type.toLowerCase())) {
    return true;
  }
  const name = (file.name || '').toLowerCase();
  const imageExts = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp', '.avif', '.tiff', '.tif', '.ico'];
  return imageExts.some(ext => name.endsWith(ext));
}

function escapeHTML(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// Match http/https URLs, stopping at whitespace, HTML-ish characters, quotes,
// and CJK/full-width characters so trailing CJK text is not swallowed.
const URL_PATTERN = /https?:\/\/[^\s<>"'`\u2018-\u201d\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uff00-\uffef]+/gi;

function trimUrlTrailing(rawUrl) {
  let url = rawUrl;
  const trailingPunctuation = /[.,;:!?、，。；：！？…]+$/;
  const bracketPairs = { ')': '(', ']': '[', '}': '{' };

  // Strip repeatedly so "https://example.com/a.)" loses both ")" and ".".
  while (url) {
    const withoutPunctuation = url.replace(trailingPunctuation, '');
    if (withoutPunctuation !== url) {
      url = withoutPunctuation;
      continue;
    }

    const lastChar = url[url.length - 1];
    const opening = bracketPairs[lastChar];
    if (!opening) break;

    const opens = url.split(opening).length - 1;
    const closes = url.split(lastChar).length - 1;
    if (closes <= opens) break;

    url = url.slice(0, -1);
  }

  return url;
}

function appendLinkifiedText(container, text) {
  let lastIndex = 0;

  for (const match of text.matchAll(URL_PATTERN)) {
    const url = trimUrlTrailing(match[0]);
    if (!url) continue;

    let parsedUrl;
    try {
      parsedUrl = new URL(url);
    } catch {
      continue;
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') continue;

    if (match.index > lastIndex) {
      container.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    }

    const link = document.createElement('a');
    link.href = parsedUrl.href;
    link.textContent = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    container.appendChild(link);

    lastIndex = match.index + url.length;
  }

  if (lastIndex < text.length) {
    container.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}

function addMessage(text, file, isOwn, messageId, senderIp, senderName) {
  const emptyState = messagesDiv.querySelector('.empty-state');
  if (emptyState) {
    emptyState.remove();
  }

  const messageDiv = document.createElement('div');
  messageDiv.className = `message ${isOwn ? 'own' : 'other'}`;

  const headerDiv = document.createElement('div');
  headerDiv.className = 'message-header';

  const senderSpan = document.createElement('span');
  senderSpan.className = 'message-sender';
  if (senderName && senderIp) {
    senderSpan.textContent = `${senderName}@${senderIp}`;
  } else if (senderName) {
    senderSpan.textContent = senderName;
  } else if (isOwn) {
    senderSpan.textContent = 'You';
  } else {
    senderSpan.textContent = senderIp || 'Unknown';
  }
  headerDiv.appendChild(senderSpan);

  const timeSpan = document.createElement('span');
  timeSpan.className = 'message-time';
  const now = new Date();
  timeSpan.textContent = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  headerDiv.appendChild(timeSpan);

  messageDiv.appendChild(headerDiv);

  if (text) {
    const textDiv = document.createElement('div');
    textDiv.className = 'message-text';
    textDiv.dir = 'auto';
    appendLinkifiedText(textDiv, text);
    messageDiv.appendChild(textDiv);
  }

  if (file) {
    const fileId = file.id || messageId;
    if (isImageFile(file)) {
      const img = document.createElement('img');
      img.className = 'message-image';
      img.src = `${apiBase}/file/${fileId}`;
      img.alt = file.name;
      img.loading = 'lazy';
      img.onclick = () => openImageLightbox(fileId, file.name);
      messageDiv.appendChild(img);
    } else {
      const fileDiv = document.createElement('div');
      fileDiv.className = 'message-file';
      fileDiv.innerHTML = `
        <span class="file-icon">📎</span>
        <span class="file-info">
          <span class="file-name-display">${escapeHTML(file.name)}</span>
          <span class="file-size">${formatFileSize(file.size)}</span>
        </span>
      `;
      messageDiv.appendChild(fileDiv);
    }
  }

  const hasActions = (text && (!isMobile() || window.isSecureContext)) || file;
  if (hasActions) {
    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'message-actions';

    if (text && (!isMobile() || window.isSecureContext)) {
      const copyBtn = document.createElement('button');
      copyBtn.className = 'action-btn copy-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.onclick = () => copyMessage(text, copyBtn);
      actionsDiv.appendChild(copyBtn);
    }

    if (file) {
      const fileId = file.id || messageId;
      const downloadBtn = document.createElement('button');
      downloadBtn.className = 'action-btn download-btn';
      downloadBtn.textContent = 'Download';
      downloadBtn.onclick = () => downloadFile(fileId, file.name);
      actionsDiv.appendChild(downloadBtn);

      const isImg = isImageFile(file);
      const copyUrlBtn = document.createElement('button');
      copyUrlBtn.className = 'action-btn copy-url-btn';
      copyUrlBtn.textContent = isImg ? 'Copy Image' : 'Copy URL';
      copyUrlBtn.onclick = () => {
        if (isImg) {
          copyImageToClipboard(fileId, copyUrlBtn);
        } else {
          copyFileUrl(fileId, copyUrlBtn);
        }
      };
      actionsDiv.appendChild(copyUrlBtn);
    }

    messageDiv.appendChild(actionsDiv);
  }

  messagesDiv.appendChild(messageDiv);
  messagesDiv.scrollTop = messagesDiv.scrollHeight;
}

function clearAllMessages() {
  messagesDiv.innerHTML = '<div class="empty-state">No messages yet. Start typing!</div>';
}

function applyConfig(config) {
  if (!config) return;
  const newVal = String(config.intervalMin || 0);
  if (intervalSelect.value !== newVal) intervalSelect.value = newVal;
  const hasInterval = (config.intervalMin || 0) > 0;
  pauseResumeBtn.style.display = hasInterval ? 'inline-flex' : 'none';
  pauseResumeBtn.textContent = config.paused ? '▶' : '⏸';
  pauseResumeBtn.title = config.paused ? 'Resume timer' : 'Pause timer';
  if (hasInterval && !config.paused && config.nextClearTime) {
    nextClearTime = new Date(config.nextClearTime);
    countdownDisplay.style.display = 'inline';
    startCountdown();
  } else {
    nextClearTime = null;
    countdownDisplay.style.display = 'none';
    stopCountdown();
  }
}

function startCountdown() {
  stopCountdown();
  updateCountdownDisplay();
  countdownInterval = setInterval(updateCountdownDisplay, 1000);
}

function stopCountdown() {
  if (countdownInterval !== null) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
}

function updateCountdownDisplay() {
  if (!nextClearTime) {
    countdownDisplay.style.display = 'none';
    stopCountdown();
    return;
  }
  const diffMs = nextClearTime - Date.now();
  if (diffMs <= 0) {
    countdownDisplay.style.display = 'none';
    stopCountdown();
    return;
  }
  const totalSec = Math.floor(diffMs / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  countdownDisplay.textContent = h > 0 ? `Next: ${h}h ${mm}:${ss}` : `Next: ${mm}:${ss}`;
}

function isMobile() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function copyMessage(text, button) {
  function onSuccess() {
    button.classList.add('copied');
    button.textContent = 'Copied';
    setTimeout(() => {
      button.classList.remove('copied');
      button.textContent = 'Copy';
    }, 2000);
  }

  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard
      .writeText(text)
      .then(onSuccess)
      .catch(() => {
        fallbackCopy(text, onSuccess);
      });
  } else {
    fallbackCopy(text, onSuccess);
  }
}

function fallbackCopy(text, onSuccess) {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    document.execCommand('copy');
    onSuccess();
  } catch (err) {
    console.error('Copy failed:', err);
  }
  document.body.removeChild(textarea);
}

function downloadFile(fileId, fileName) {
  const url = `${apiBase}/file/${fileId}?download=1`;
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function getFileUrl(fileId) {
  return `${window.location.origin}${apiBase}/file/${fileId}?download=1`;
}

function copyFileUrl(fileId, button) {
  const url = getFileUrl(fileId);

  function onSuccess() {
    button.classList.add('copied');
    button.textContent = 'Copied';
    setTimeout(() => {
      button.classList.remove('copied');
      button.textContent = 'Copy URL';
    }, 2000);
  }

  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard
      .writeText(url)
      .then(onSuccess)
      .catch(() => {
        fallbackCopy(url, onSuccess);
      });
  } else {
    fallbackCopy(url, onSuccess);
  }
}

async function copyImageToClipboard(fileId, button) {
  function onSuccess() {
    button.classList.add('copied');
    button.textContent = 'Copied';
    setTimeout(() => {
      button.classList.remove('copied');
      button.textContent = 'Copy Image';
    }, 2000);
  }

  try {
    const url = `${apiBase}/file/${fileId}`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error('Failed to fetch image');
    }
    const blob = await response.blob();
    const type = blob.type || 'image/png';
    const item = new ClipboardItem({ [type]: blob });
    await navigator.clipboard.write([item]);
    onSuccess();
  } catch (err) {
    console.error('Copy image failed:', err);
    // Fallback: try copying the URL as text
    copyFileUrl(fileId, button);
  }
}

function openImageLightbox(fileId, fileName) {
  if (!imageLightbox || !lightboxImage || !lightboxDownload) return;
  lightboxImage.src = `${apiBase}/file/${fileId}`;
  lightboxImage.alt = fileName || 'Preview';
  lightboxDownload.href = `${apiBase}/file/${fileId}?download=1`;
  lightboxDownload.download = fileName || '';
  imageLightbox.style.display = 'flex';
  document.body.style.overflow = 'hidden';
}

function closeImageLightbox() {
  if (!imageLightbox) return;
  imageLightbox.style.display = 'none';
  if (lightboxImage) {
    lightboxImage.src = '';
  }
  document.body.style.overflow = '';
}

function uploadFile(item) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    item.xhr = xhr;

    const formData = new FormData();
    formData.append('file', item.file);

    xhr.upload.addEventListener('progress', event => {
      if (event.lengthComputable) {
        item.progress = Math.round((event.loaded / event.total) * 100);
        updateFileChipProgress(item);
      }
    });

    xhr.addEventListener('load', () => {
      item.xhr = null;
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const result = JSON.parse(xhr.responseText);
          item.status = 'done';
          item.progress = 100;
          updateFileChipProgress(item);
          resolve(result);
        } catch (err) {
          item.status = 'error';
          updateFileChipProgress(item);
          reject(new Error('Invalid upload response'));
        }
      } else {
        item.status = 'error';
        updateFileChipProgress(item);
        reject(new Error(`Upload failed: ${xhr.statusText || xhr.status}`));
      }
    });

    xhr.addEventListener('error', () => {
      item.xhr = null;
      item.status = 'error';
      updateFileChipProgress(item);
      reject(new Error('Upload failed'));
    });

    xhr.addEventListener('abort', () => {
      item.xhr = null;
      item.status = 'error';
      updateFileChipProgress(item);
      reject(new Error('Upload cancelled'));
    });

    item.status = 'uploading';
    item.progress = 0;
    updateFileChipProgress(item);
    xhr.open('POST', `${apiBase}/upload`);
    xhr.send(formData);
  });
}

function updateFileChipProgress(item) {
  if (!item.element) return;
  const progressBar = item.element.querySelector('.file-chip-progress-bar');
  const progressText = item.element.querySelector('.file-chip-progress-text');
  const sizeSpan = item.element.querySelector('.file-chip-size');
  const removeBtn = item.element.querySelector('.file-chip-remove');
  const retryBtn = item.element.querySelector('.file-chip-retry');

  item.element.classList.remove('uploading', 'error', 'done');

  if (item.status === 'uploading') {
    item.element.classList.add('uploading');
    if (progressBar) progressBar.style.width = `${item.progress}%`;
    if (progressText) {
      progressText.style.display = 'inline';
      progressText.textContent = `${item.progress}%`;
    }
    if (sizeSpan) sizeSpan.style.display = 'none';
    if (removeBtn) removeBtn.style.display = 'flex';
    if (retryBtn) retryBtn.style.display = 'none';
  } else if (item.status === 'error') {
    item.element.classList.add('error');
    if (progressBar) progressBar.style.width = '0%';
    if (progressText) {
      progressText.style.display = 'inline';
      progressText.textContent = 'Failed';
    }
    if (sizeSpan) sizeSpan.style.display = 'none';
    if (removeBtn) removeBtn.style.display = 'flex';
    if (retryBtn) retryBtn.style.display = 'flex';
  } else if (item.status === 'done') {
    item.element.classList.add('done');
    if (progressBar) progressBar.style.width = '100%';
    if (progressText) progressText.style.display = 'none';
    if (sizeSpan) sizeSpan.style.display = 'inline';
    if (removeBtn) removeBtn.style.display = 'flex';
    if (retryBtn) retryBtn.style.display = 'none';
  } else {
    if (progressBar) progressBar.style.width = '0%';
    if (progressText) progressText.style.display = 'none';
    if (sizeSpan) sizeSpan.style.display = 'inline';
    if (removeBtn) removeBtn.style.display = 'flex';
    if (retryBtn) retryBtn.style.display = 'none';
  }
}

function runWithConcurrency(tasks, limit) {
  const results = new Array(tasks.length);
  let index = 0;

  async function worker() {
    while (index < tasks.length) {
      const currentIndex = index++;
      results[currentIndex] = await tasks[currentIndex]();
    }
  }

  const workers = Array(Math.min(limit, tasks.length))
    .fill(null)
    .map(worker);
  return Promise.all(workers).then(() => results);
}

function sendOwnMessage(text, fileData) {
  const messageId = fileData?.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const message = {
    id: messageId,
    text: text,
    file: fileData || null
  };
  ownMessageIds.add(messageId);
  ws.send(JSON.stringify(message));
  addMessage(text, fileData || null, true, messageId, '', myName);
}

async function sendMessage() {
  const text = messageInput.value.trim();
  const filesToSend = selectedFiles.slice();
  const hasFiles = filesToSend.length > 0;

  if ((!text && !hasFiles) || !ws || ws.readyState !== WebSocket.OPEN) {
    return;
  }

  sendButton.disabled = true;
  sendButton.textContent = '⌛';

  try {
    if (hasFiles) {
      for (const item of filesToSend) {
        item.status = 'pending';
        item.progress = 0;
      }
      renderAttachments();

      const uploadTasks = filesToSend.map(
        item => () =>
          uploadFile(item)
            .then(result => ({ item, result, success: true }))
            .catch(error => {
              console.error(`Upload failed for ${item.file.name}:`, error);
              return { item, error, success: false };
            })
      );
      const results = await runWithConcurrency(uploadTasks, 3);

      let textSent = false;
      for (const result of results) {
        if (result.success) {
          const fileData = {
            id: result.result.id,
            name: result.result.name,
            size: result.result.size,
            type: result.result.type
          };
          // Attach the text to the first successful file message
          const attachText = !textSent ? text : '';
          sendOwnMessage(attachText, fileData);
          textSent = true;
        }
      }

      const failedItems = results.filter(r => !r.success).map(r => r.item);
      selectedFiles = failedItems;
      renderAttachments();

      // If we had text but every upload failed, still send the text alone
      if (!textSent && text) {
        sendOwnMessage(text, null);
        textSent = true;
      }

      if (textSent || !hasFiles) {
        messageInput.value = '';
        messageInput.style.height = 'auto';
      }
    } else {
      sendOwnMessage(text, null);
      messageInput.value = '';
      messageInput.style.height = 'auto';
    }
  } finally {
    sendButton.textContent = '➤';
    messageInput.focus();
    updateSendButton();
  }
}

async function retryUpload(item) {
  if (item.status === 'uploading' || !ws || ws.readyState !== WebSocket.OPEN) {
    return;
  }

  sendButton.disabled = true;
  sendButton.textContent = '⌛';

  try {
    const result = await uploadFile(item);
    const fileData = {
      id: result.id,
      name: result.name,
      size: result.size,
      type: result.type
    };
    sendOwnMessage('', fileData);
    selectedFiles = selectedFiles.filter(f => f.id !== item.id);
    renderAttachments();
  } catch (error) {
    console.error(`Retry failed for ${item.file.name}:`, error);
    alert(`Failed to upload ${item.file.name}.`);
  } finally {
    sendButton.textContent = '➤';
    messageInput.focus();
    updateSendButton();
  }
}

function updateSendButton() {
  const hasText = messageInput.value.trim().length > 0;
  const hasFiles = selectedFiles.length > 0;
  sendButton.disabled = !hasText && !hasFiles;
}

function renderAttachments() {
  fileAttachmentsDiv.innerHTML = '';
  if (selectedFiles.length === 0) {
    fileAttachmentsDiv.style.display = 'none';
    return;
  }
  fileAttachmentsDiv.style.display = 'flex';
  for (const item of selectedFiles) {
    const chip = document.createElement('div');
    chip.className = 'file-chip';
    item.element = chip;

    const iconSpan = document.createElement('span');
    iconSpan.className = 'file-chip-icon';
    iconSpan.textContent = '📎';
    chip.appendChild(iconSpan);

    const nameSpan = document.createElement('span');
    nameSpan.className = 'file-chip-name';
    nameSpan.textContent = item.file.name;
    nameSpan.title = item.file.name;
    chip.appendChild(nameSpan);

    const sizeSpan = document.createElement('span');
    sizeSpan.className = 'file-chip-size';
    sizeSpan.textContent = formatFileSize(item.file.size);
    chip.appendChild(sizeSpan);

    const progressText = document.createElement('span');
    progressText.className = 'file-chip-progress-text';
    progressText.style.display = 'none';
    chip.appendChild(progressText);

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'file-chip-retry';
    retryBtn.title = 'Retry upload';
    retryBtn.textContent = '↻';
    retryBtn.addEventListener('click', () => retryUpload(item));
    chip.appendChild(retryBtn);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'file-chip-remove';
    removeBtn.title = 'Remove file';
    removeBtn.textContent = '✕';
    removeBtn.addEventListener('click', () => removeFileChip(item.id, chip));
    chip.appendChild(removeBtn);

    const progressWrap = document.createElement('div');
    progressWrap.className = 'file-chip-progress';
    const progressBar = document.createElement('div');
    progressBar.className = 'file-chip-progress-bar';
    progressWrap.appendChild(progressBar);
    chip.appendChild(progressWrap);

    fileAttachmentsDiv.appendChild(chip);
    updateFileChipProgress(item);
  }
}

function removeFileChip(id, chipEl) {
  const item = selectedFiles.find(f => f.id === id);
  if (item && item.xhr) {
    item.xhr.abort();
  }
  chipEl.classList.add('removing');
  setTimeout(() => {
    selectedFiles = selectedFiles.filter(f => f.id !== id);
    renderAttachments();
    if (selectedFiles.length === 0) fileInput.value = '';
    updateSendButton();
  }, 200);
}

function clearFiles(animated = true) {
  for (const item of selectedFiles) {
    if (item.xhr) {
      item.xhr.abort();
    }
  }
  if (animated && selectedFiles.length > 0) {
    const chips = fileAttachmentsDiv.querySelectorAll('.file-chip');
    chips.forEach(c => c.classList.add('removing'));
    setTimeout(() => {
      selectedFiles = [];
      renderAttachments();
      fileInput.value = '';
      updateSendButton();
    }, 200);
  } else {
    selectedFiles = [];
    renderAttachments();
    fileInput.value = '';
    updateSendButton();
  }
}

function addFilesFromFileList(fileList) {
  if (!fileList || fileList.length === 0) return;
  for (const file of fileList) {
    selectedFiles.push({
      id: ++fileChipIdCounter,
      file,
      status: 'pending',
      progress: 0,
      xhr: null,
      element: null
    });
  }
  renderAttachments();
  updateSendButton();
  messageInput.focus();
}

function handlePaste(e) {
  const data = e.clipboardData || window.clipboardData;
  if (!data) return;

  const pastedFiles = [];
  if (data.items) {
    for (const item of data.items) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) pastedFiles.push(file);
      }
    }
  }
  if (pastedFiles.length === 0 && data.files && data.files.length > 0) {
    for (const file of data.files) {
      pastedFiles.push(file);
    }
  }

  if (pastedFiles.length === 0) return;

  e.preventDefault();
  addFilesFromFileList(pastedFiles);
}

fileInput.addEventListener('change', e => {
  addFilesFromFileList(e.target.files);
  // Reset input so selecting the same file again still fires change
  fileInput.value = '';
});

window.addEventListener('paste', handlePaste);

sendButton.addEventListener('click', sendMessage);

messageInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

messageInput.addEventListener('input', function () {
  this.style.height = 'auto';
  this.style.height = this.scrollHeight + 'px';
  updateSendButton();
});

// Update checker functionality
let currentVersion = null;
let latestReleaseUrl = null;

async function checkForUpdates() {
  try {
    // Fetch current version from server
    const versionResponse = await fetch('/api/version');
    const version = await versionResponse.text();
    currentVersion = version.trim();

    // Update version display
    const versionSpan = document.querySelector('.version');
    if (versionSpan) {
      versionSpan.textContent = `v${currentVersion}`;
    }

    // Check GitHub for latest release
    const githubResponse = await fetch(
      'https://api.github.com/repos/chucongqing/local-clipboard/releases/latest',
      { cache: 'no-cache' }
    );

    if (!githubResponse.ok) {
      console.log('Unable to check for updates');
      return;
    }

    const release = await githubResponse.json();
    const latestVersion = release.tag_name.replace(/^v/, ''); // Remove 'v' prefix if present

    // Compare versions
    if (compareVersions(latestVersion, currentVersion) > 0) {
      // Detect user's platform and find matching asset
      const platformInfo = detectPlatform();
      const matchingAsset = release.assets.find(asset => {
        const name = asset.name.toLowerCase();
        return name.includes(platformInfo.os) && name.includes(platformInfo.arch);
      });

      if (matchingAsset) {
        latestReleaseUrl = matchingAsset.browser_download_url;
      } else {
        // Fallback to release page if no matching asset found
        latestReleaseUrl = release.html_url;
      }

      showUpdateBanner(latestVersion);
    }
  } catch (error) {
    // Silently fail - app works offline
    console.log('Update check skipped (offline or error):', error.message);
  }
}

function detectPlatform() {
  const userAgent = navigator.userAgent.toLowerCase();
  const platform = navigator.platform.toLowerCase();

  // Detect OS
  let os = 'linux';
  if (platform.includes('win') || userAgent.includes('windows')) {
    os = 'windows';
  } else if (platform.includes('mac') || userAgent.includes('mac')) {
    os = 'darwin';
  }

  // Detect architecture
  let arch = 'amd64';
  if (platform.includes('arm') || userAgent.includes('arm64') || userAgent.includes('aarch64')) {
    arch = 'arm64';
  }

  return { os, arch };
}

function compareVersions(v1, v2) {
  const parts1 = v1.split('.').map(Number);
  const parts2 = v2.split('.').map(Number);

  for (let i = 0; i < Math.max(parts1.length, parts2.length); i++) {
    const num1 = parts1[i] || 0;
    const num2 = parts2[i] || 0;

    if (num1 > num2) return 1;
    if (num1 < num2) return -1;
  }

  return 0;
}

function showUpdateBanner(version) {
  const banner = document.getElementById('updateBanner');
  const versionSpan = document.getElementById('latestVersion');

  if (banner && versionSpan) {
    versionSpan.textContent = `v${version}`;
    banner.style.display = 'block';
  }
}

async function downloadUpdate() {
  if (!latestReleaseUrl) {
    alert('Unable to download update. Please visit the GitHub releases page.');
    return;
  }

  // For binary downloads, simply open the download URL in a new tab
  // The browser will handle the download automatically
  window.open(latestReleaseUrl, '_blank');

  // Update button to show success
  const downloadBtn = document.getElementById('downloadUpdate');
  const originalText = downloadBtn.textContent;
  downloadBtn.textContent = '✓ Started!';
  downloadBtn.disabled = true;

  setTimeout(() => {
    downloadBtn.textContent = originalText;
    downloadBtn.disabled = false;
  }, 2000);
}

function dismissUpdateBanner() {
  const banner = document.getElementById('updateBanner');
  if (banner) {
    banner.classList.add('hiding');
    setTimeout(() => {
      banner.style.display = 'none';
      banner.classList.remove('hiding');
    }, 300); // Match animation duration
  }
}

// Set up event listeners for update banner
document.getElementById('downloadUpdate')?.addEventListener('click', downloadUpdate);
document.getElementById('dismissUpdate')?.addEventListener('click', dismissUpdateBanner);

// QR code toggle functionality
const qrToggle = document.getElementById('qrToggle');
const qrSection = document.getElementById('qrSection');

function openQRLightbox() {
  if (!qrLightbox || !qrLightboxImage) return;
  qrLightboxImage.src = `${apiBase}/qr`;
  qrLightbox.style.display = 'flex';
  document.body.style.overflow = 'hidden';
}

function closeQRLightbox() {
  if (!qrLightbox) return;
  qrLightbox.style.display = 'none';
  document.body.style.overflow = '';
}

// Hide QR section on mobile devices
if (isMobile()) {
  qrSection.style.display = 'none';
} else {
  qrToggle.addEventListener('click', openQRLightbox);
}

// QR lightbox close events
if (qrLightboxClose) {
  qrLightboxClose.addEventListener('click', closeQRLightbox);
}
if (qrLightbox) {
  qrLightbox.addEventListener('click', e => {
    if (e.target === qrLightbox) {
      closeQRLightbox();
    }
  });
}

// Close QR lightbox on Escape (handle together with image lightbox)
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (qrLightbox && qrLightbox.style.display === 'flex') {
      closeQRLightbox();
      return;
    }
    if (imageLightbox && imageLightbox.style.display === 'flex') {
      closeImageLightbox();
      return;
    }
  }
});

intervalSelect.addEventListener('change', () => {
  fetch(`${apiBase}/set-interval`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ interval: parseInt(intervalSelect.value, 10) })
  }).catch(err => console.error('Failed to set interval:', err));
});

pauseResumeBtn.addEventListener('click', () => {
  fetch(`${apiBase}/toggle-pause`, { method: 'POST' }).catch(err =>
    console.error('Failed to toggle pause:', err)
  );
});

clearNowBtn.addEventListener('click', () => {
  fetch(`${apiBase}/clear`, { method: 'POST' }).catch(err => console.error('Failed to clear:', err));
});

function showButtonCopied(button, label) {
  const originalText = button.textContent;
  button.classList.add('copied');
  button.textContent = '✓ ' + label;
  setTimeout(() => {
    button.classList.remove('copied');
    button.textContent = originalText;
  }, 2000);
}

async function copyRoomUrl(button) {
  const url = window.location.href;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(url);
    } else {
      fallbackCopy(url, () => {});
    }
    showButtonCopied(button, 'Copied');
  } catch (err) {
    console.error('Copy room URL failed:', err);
    fallbackCopy(url, () => showButtonCopied(button, 'Copied'));
  }
}

async function createPrivateRoom(button) {
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = '⌛ Creating...';
  try {
    const response = await fetch('/new-room', { method: 'POST' });
    if (!response.ok) {
      throw new Error('Failed to create room');
    }
    const data = await response.json();
    if (data.roomUrl) {
      window.location.href = data.roomUrl;
    } else {
      throw new Error('Invalid response');
    }
  } catch (err) {
    console.error('Create private room failed:', err);
    alert('Failed to create private room. Please try again.');
    button.disabled = false;
    button.textContent = originalText;
  }
}

if (copyRoomUrlBtn) {
  copyRoomUrlBtn.addEventListener('click', () => copyRoomUrl(copyRoomUrlBtn));
}

if (newRoomBtn) {
  newRoomBtn.addEventListener('click', () => createPrivateRoom(newRoomBtn));
}

// Image lightbox events
if (lightboxClose) {
  lightboxClose.addEventListener('click', closeImageLightbox);
}
if (imageLightbox) {
  imageLightbox.addEventListener('click', e => {
    if (e.target === imageLightbox || e.target === lightboxImage) {
      closeImageLightbox();
    }
  });
}

// Drag and drop file upload
let dragCounter = 0;

function showDropOverlay() {
  if (dropOverlay) {
    dropOverlay.style.display = 'flex';
  }
}

function hideDropOverlay() {
  if (dropOverlay) {
    dropOverlay.style.display = 'none';
  }
}

window.addEventListener('dragenter', e => {
  e.preventDefault();
  dragCounter++;
  if (e.dataTransfer && e.dataTransfer.types.includes('Files')) {
    showDropOverlay();
  }
});

window.addEventListener('dragover', e => {
  e.preventDefault();
});

window.addEventListener('dragleave', e => {
  e.preventDefault();
  dragCounter--;
  if (dragCounter <= 0) {
    dragCounter = 0;
    hideDropOverlay();
  }
});

window.addEventListener('drop', e => {
  e.preventDefault();
  dragCounter = 0;
  hideDropOverlay();

  if (e.dataTransfer) {
    addFilesFromFileList(e.dataTransfer.files);
  }
});

// Display room name if in a room
if (roomPath) {
  const roomNameDiv = document.getElementById('roomName');
  if (roomNameDiv) {
    roomNameDiv.textContent = `Room: ${pathParts[2]}`;
    roomNameDiv.style.display = 'block';
  }
}

// Check for updates on page load
checkForUpdates();

connect();
