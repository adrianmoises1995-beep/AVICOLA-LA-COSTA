import { store, generateId } from './store.js';
import { getGalponStats, getGalponMortalities, getTodayISO } from './calculations.js';
import { escapeHtml, showToast, openModal, closeModal } from './ui-helpers.js';

export function openCreateGalponModal(state, onCreated) {
  const { settings } = state;
  const galpones = settings.galpones || [];
  const nextNum = galpones.length + 1;

  openModal('Crear Nuevo Galpón', `
    <form id="modal-create-galpon" class="modal-form">
      <label class="field">
        <span>Nombre del galpón *</span>
        <input type="text" id="cg-nombre" value="Galpón ${nextNum}" placeholder="Ej: Galpón Norte" required />
      </label>
      <label class="field">
        <span>Cantidad de gallinas en este galpón *</span>
        <input type="number" id="cg-aves" min="0" step="1" inputmode="numeric" value="100" required />
      </label>
      <label class="field">
        <span>Línea / Raza / Ciclo (opcional)</span>
        <input type="text" id="cg-raza" value="Ponedoras Rojas" placeholder="Ej: Ponedoras Rojas - Inicio postura" />
      </label>
      <button type="submit" class="btn btn-primary btn-lg btn-block">✅ Crear Galpón</button>
    </form>
  `, (sheet) => {
    sheet.querySelector('#cg-nombre')?.focus();
    sheet.querySelector('#modal-create-galpon')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const nombre = sheet.querySelector('#cg-nombre').value.trim() || `Galpón ${nextNum}`;
      const aves = Math.max(0, Math.round(Number(sheet.querySelector('#cg-aves').value) || 0));
      const raza = sheet.querySelector('#cg-raza').value.trim();
      const nuevo = {
        id: generateId('galp'),
        nombre,
        aves,
        avesIniciales: aves,
        raza
      };
      await store.saveSettings({
        ...settings,
        galpones: [...galpones, nuevo]
      });
      closeModal();
      showToast(`Galpón "${nombre}" creado con ${aves} aves`);
      if (typeof onCreated === 'function') onCreated(nuevo);
    });
  });
}

export function openEditGalponModal(state, galponId) {
  const { settings, mortalities = [] } = state;
  const galpones = settings.galpones || [];
  const target = galpones.find((g) => g.id === galponId);
  if (!target) return;

  const stats = getGalponStats(target, mortalities);

  openModal(`Editar: ${target.nombre}`, `
    <form id="modal-edit-galpon" class="modal-form">
      <label class="field">
        <span>Nombre del galpón *</span>
        <input type="text" id="eg-nombre" value="${escapeHtml(target.nombre)}" required />
      </label>
      <label class="field">
        <span>Gallinas activas actuales en este galpón *</span>
        <input type="number" id="eg-aves" min="0" step="1" inputmode="numeric" value="${stats.avesActivas}" required />
      </label>
      <p class="muted small mb-sm">
        Mortalidad registrada en este galpón: <strong>${stats.muertas} ave(s)</strong>.
        Si ajustas el número arriba, se mantendrá tu historial de bajas intacto.
      </p>
      <label class="field">
        <span>Línea / Raza / Ciclo</span>
        <input type="text" id="eg-raza" value="${escapeHtml(target.raza || '')}" />
      </label>
      <button type="submit" class="btn btn-primary btn-lg btn-block">💾 Guardar Cambios</button>
      ${galpones.length > 1 ? `
        <button type="button" id="btn-del-galpon-modal" class="btn btn-ghost-danger btn-block mt-xs">
          🗑️ Eliminar este galpón
        </button>
      ` : ''}
    </form>
  `, (sheet) => {
    sheet.querySelector('#modal-edit-galpon')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const nombre = sheet.querySelector('#eg-nombre').value.trim() || target.nombre;
      const activas = Math.max(0, Math.round(Number(sheet.querySelector('#eg-aves').value) || 0));
      const raza = sheet.querySelector('#eg-raza').value.trim();
      const muertas = getGalponMortalities(target.id, mortalities);

      const updatedGalpones = galpones.map((g) =>
        g.id === target.id
          ? { ...g, nombre, aves: activas, avesIniciales: activas + muertas, raza }
          : g
      );
      await store.saveSettings({ ...settings, galpones: updatedGalpones });
      closeModal();
      showToast(`Galpón "${nombre}" actualizado (${activas} aves activas)`);
    });

    sheet.querySelector('#btn-del-galpon-modal')?.addEventListener('click', async () => {
      if (!confirm(`¿Eliminar "${target.nombre}"?`)) return;
      const remaining = galpones.filter((g) => g.id !== target.id);
      await store.saveSettings({ ...settings, galpones: remaining });
      closeModal();
      showToast(`Galpón "${target.nombre}" eliminado`);
    });
  });
}

export async function unifyGalpones(state) {
  const { settings, mortalities = [] } = state;
  const galpones = settings.galpones || [];
  if (galpones.length <= 1) return;

  const totalActivas = galpones.reduce((s, g) => s + getGalponStats(g, mortalities).avesActivas, 0);
  const totalMuertas = galpones.reduce((s, g) => s + getGalponMortalities(g.id, mortalities), 0);
  const primary = galpones[0];

  if (!confirm(`¿Unificar los ${galpones.length} galpones en uno solo con ${totalActivas} aves activas en total?`)) {
    return;
  }

  // Reasignar registros de mortalidad de los demás galpones al galpón unificado
  for (const m of mortalities) {
    if (m.galponId !== primary.id) {
      await store.saveDoc('mortalities', {
        ...m,
        galponId: primary.id,
        galponNombre: 'Galpón Unificado'
      });
    }
  }

  const unified = {
    id: primary.id,
    nombre: 'Galpón Principal',
    aves: totalActivas,
    avesIniciales: totalActivas + totalMuertas,
    raza: primary.raza || 'Ponedoras Rojas (Ciclo Alto)'
  };

  await store.saveSettings({ ...settings, galpones: [unified] });
  showToast(`Galpones unificados en "${unified.nombre}" (${totalActivas} aves activas)`);
}

export function openMortalityModal(state, defaultGalponId) {
  const { settings, mortalities = [] } = state;
  const galpones = settings.galpones || [];
  const selectedId = galpones.some((g) => g.id === defaultGalponId) ? defaultGalponId : galpones[0]?.id;

  openModal('Registrar Mortalidad / Baja de Aves', `
    <form id="modal-mortality-form" class="modal-form">
      <div class="form-row-2">
        <label class="field">
          <span>Fecha</span>
          <input type="date" id="mort-fecha" value="${getTodayISO()}" required />
        </label>
        <label class="field">
          <span>Galpón</span>
          <select id="mort-galpon" required>
            ${galpones.map((g) => {
              const st = getGalponStats(g, mortalities);
              return `<option value="${escapeHtml(g.id)}" ${g.id === selectedId ? 'selected' : ''}>${escapeHtml(g.nombre)} (${st.avesActivas} activas)</option>`;
            }).join('')}
          </select>
        </label>
      </div>
      <div class="form-row-2">
        <label class="field">
          <span>Cantidad de aves muertas *</span>
          <input type="number" id="mort-cantidad" min="1" step="1" inputmode="numeric" value="1" required />
        </label>
        <label class="field">
          <span>Motivo / Causa</span>
          <select id="mort-causa">
            <option value="Muerte natural">Muerte natural</option>
            <option value="Enfermedad">Enfermedad</option>
            <option value="Calor / Asfixia">Calor / Asfixia</option>
            <option value="Accidente / Depredador">Accidente / Depredador</option>
            <option value="Descarte / Sacrificio">Descarte / Sacrificio</option>
            <option value="Otro">Otro</option>
          </select>
        </label>
      </div>
      <label class="field">
        <span>Notas (opcional)</span>
        <input type="text" id="mort-notas" placeholder="Ej: Encontrada en la mañana, revisar lote" />
      </label>
      <button type="submit" class="btn btn-primary btn-lg btn-block">💀 Registrar Baja y Actualizar Postura</button>
    </form>
  `, (sheet) => {
    sheet.querySelector('#modal-mortality-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const galponId = sheet.querySelector('#mort-galpon').value;
      const g = galpones.find((x) => x.id === galponId) || galpones[0];
      const cantidad = Math.max(1, Math.round(Number(sheet.querySelector('#mort-cantidad').value) || 0));
      const stBefore = getGalponStats(g, mortalities);

      await store.addMortality({
        fecha: sheet.querySelector('#mort-fecha').value || getTodayISO(),
        galponId: g.id,
        galponNombre: g.nombre,
        cantidad,
        causa: sheet.querySelector('#mort-causa').value,
        notas: sheet.querySelector('#mort-notas').value.trim()
      });

      const remaining = Math.max(0, stBefore.avesActivas - cantidad);
      closeModal();
      showToast(`Mortalidad registrada (-${cantidad} ave(s)). Quedan ${remaining} activas en ${g.nombre}.`);
    });
  });
}
