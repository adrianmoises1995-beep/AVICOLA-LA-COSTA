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
  return formatBsAmount(usd * rate);
}

export function formatBsAmount(bsAmount) {
  const bs = Number(bsAmount) || 0;
  const formatted = new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(bs);
  return `Bs. ${formatted}`;
}

export function formatRate(tasa) {
  const rate = Number(tasa) || 0;
  if (rate <= 0) return '—';
  const formatted = new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(rate);
  return `Bs. ${formatted}`;
}

export function compressImageFileToDataUrl(file, { maxWidth = 900, quality = 0.68, maxLength = 420000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type || !file.type.startsWith('image/')) {
      reject(new Error('Selecciona un archivo de imagen válido (JPG, PNG o WebP).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagen no compatible.'));
      img.onload = () => {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxWidth) {
          h = Math.round((h * maxWidth) / w);
          w = maxWidth;
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, w);
        canvas.height = Math.max(1, h);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length > maxLength && quality > 0.45) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.45);
        }
        if (dataUrl.length > maxLength && w > 640) {
          const s = 640 / w;
          canvas.width = 640;
          canvas.height = Math.max(1, Math.round(h * s));
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          dataUrl = canvas.toDataURL('image/jpeg', 0.5);
        }
        if (dataUrl.length > maxLength) {
          reject(new Error('La imagen es demasiado grande. Intenta con una captura más ligera.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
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

let modalCloseTimer = null;

export function openModal(title, bodyHtml, onMount) {
  const modalRoot = document.getElementById('modal-root');
  if (!modalRoot) return;
  if (modalCloseTimer) {
    clearTimeout(modalCloseTimer);
    modalCloseTimer = null;
  }
  document.body.classList.add('modal-open');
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
  const backdrop = modalRoot.querySelector('.modal-backdrop');
  backdrop?.addEventListener('click', (e) => {
    if (e.target === backdrop) {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    }
  });
  modalRoot.querySelectorAll('.btn-icon-close').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    });
  });
  if (typeof onMount === 'function') {
    onMount(modalRoot.querySelector('.modal-sheet'));
  }
}

export function closeModal() {
  const modalRoot = document.getElementById('modal-root');
  document.body.dataset.modalClosedAt = String(Date.now());
  document.body.classList.remove('modal-open');
  if (!modalRoot) return;
  const backdrop = modalRoot.querySelector('.modal-backdrop');
  if (backdrop) {
    backdrop.style.pointerEvents = 'none';
    backdrop.style.opacity = '0';
  }
  if (modalCloseTimer) clearTimeout(modalCloseTimer);
  modalCloseTimer = setTimeout(() => {
    modalRoot.innerHTML = '';
    modalCloseTimer = null;
  }, 60);
}
