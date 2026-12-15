export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatMoney(amount, settings) {
  const num = Number(amount) || 0;
  const symbol = settings?.moneda || '$';
  const mode = settings?.decimales || '2';
  let decimals = 2;
  if (mode === '0') {
    decimals = 0;
  } else if (mode === 'auto') {
    const hasCents = Math.abs(num % 1) > 0.004;
    decimals = hasCents ? 2 : 0;
  }
  const formatted = new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(num);
  return `${symbol}${formatted}`;
}

export function formatBs(usdAmount, tasaBCV) {
  const usd = Number(usdAmount) || 0;
  const rate = Number(tasaBCV) || 0;
  if (rate <= 0) return '';
  const bs = usd * rate;
  const formatted = new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(bs);
  return `Bs. ${formatted}`;
}

export function formatNumber(val, decimals = 1) {
  const num = Number(val) || 0;
  return new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals
  }).format(num);
}

export function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('show'));
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 260);
  }, 3000);
}

export function openModal(title, bodyHtml, onMount) {
  const modalRoot = document.getElementById('modal-root');
  if (!modalRoot) return;
  modalRoot.innerHTML = `
    <div class="modal-backdrop" data-close-modal>
      <div class="modal-sheet" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3>${escapeHtml(title)}</h3>
          <button type="button" class="btn-icon-close" data-close-modal aria-label="Cerrar">✕</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
      </div>
    </div>
  `;
  modalRoot.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target === el || el.classList.contains('btn-icon-close')) {
        closeModal();
      }
    });
  });
  if (typeof onMount === 'function') {
    onMount(modalRoot.querySelector('.modal-sheet'));
  }
}

export function closeModal() {
  const modalRoot = document.getElementById('modal-root');
  if (modalRoot) modalRoot.innerHTML = '';
}
