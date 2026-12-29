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
      <div class="form-row-2">
        <label class="field">
          <span>Fecha ingreso lote (opc.)</span>
          <input type="date" id="cg-fecha-ingreso" value="" />
        </label>
        <label class="field">
          <span>Edad inicial (semanas)</span>
          <input type="number" id="cg-semanas-ini" min="0" step="0.5" inputmode="decimal" value="0" />
        </label>
      </div>
      <button type="submit" class="btn btn-primary btn-lg btn-block">✅ Crear Galpón</button>
    </form>
  `, (sheet) => {
    sheet.querySelector('#cg-nombre')?.focus();
    sheet.querySelector('#modal-create-galpon')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const nombre = sheet.querySelector('#cg-nombre').value.trim() || `Galpón ${nextNum}`;
      const aves = Math.max(0, Math.round(Number(sheet.querySelector('#cg-aves').value) || 0));
      const raza = sheet.querySelector('#cg-raza').value.trim();
      const fechaIngreso = sheet.querySelector('#cg-fecha-ingreso').value || '';
      const semanasIniciales = Math.max(0, Number(sheet.querySelector('#cg-semanas-ini').value) || 0);
      const nuevo = {
        id: generateId('galp'),
        nombre,
        aves,
        avesIniciales: aves,
        raza,
        ...(fechaIngreso ? { fechaIngreso, semanasIniciales } : {})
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
      <div class="form-row-2">
        <label class="field">
          <span>Fecha ingreso lote (opc.)</span>
          <input type="date" id="eg-fecha-ingreso" value="${escapeHtml(target.fechaIngreso || '')}" />
        </label>
        <label class="field">
          <span>Edad inicial (semanas)</span>
          <input type="number" id="eg-semanas-ini" min="0" step="0.5" inputmode="decimal" value="${Number(target.semanasIniciales) || 0}" />
        </label>
      </div>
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
      const fechaIngreso = sheet.querySelector('#eg-fecha-ingreso').value || '';
      const semanasIniciales = Math.max(0, Number(sheet.querySelector('#eg-semanas-ini').value) || 0);
      const muertas = getGalponMortalities(target.id, mortalities);

      const updatedGalpones = galpones.map((g) =>
        g.id === target.id
          ? { ...g, nombre, aves: activas, avesIniciales: activas + muertas, raza, fechaIngreso, semanasIniciales }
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

export function openSanidadModal(state, defaultGalponId = null) {
  const { settings } = state;
  const galpones = settings.galpones || [];
  const selectedId = galpones.some((g) => g.id === defaultGalponId) ? defaultGalponId : galpones[0]?.id;
  const tipos = ['Vacuna', 'Vitamina', 'Desparasitación', 'Tratamiento', 'Otro'];

  openModal('💉 Registrar Sanidad / Vacunación', `
    <form id="modal-sanidad-form" class="modal-form">
      <div class="form-row-2">
        <label class="field">
          <span>Fecha *</span>
          <input type="date" id="san-fecha" value="${getTodayISO()}" required />
        </label>
        <label class="field">
          <span>Galpón *</span>
          <select id="san-galpon" required>
            ${galpones.map((g) => `<option value="${escapeHtml(g.id)}" ${g.id === selectedId ? 'selected' : ''}>${escapeHtml(g.nombre)}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="form-row-2">
        <label class="field">
          <span>Tipo *</span>
          <select id="san-tipo">
            ${tipos.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('')}
          </select>
        </label>
        <label class="field">
          <span>Producto *</span>
          <input type="text" id="san-producto" placeholder="Ej: Newcastle, Complejo B" required />
        </label>
      </div>
      <div class="form-row-2">
        <label class="field">
          <span>Dosis (opcional)</span>
          <input type="text" id="san-dosis" placeholder="Ej: 1 ml/litro" />
        </label>
        <label class="field">
          <span>Costo USD (opcional)</span>
          <input type="number" id="san-costo" min="0" step="0.01" inputmode="decimal" value="0" />
        </label>
      </div>
      <label class="field">
        <span>Próxima dosis / Recordatorio (opcional)</span>
        <input type="date" id="san-proxima" />
      </label>
      <label class="field">
        <span>Notas (opcional)</span>
        <input type="text" id="san-notas" placeholder="Observaciones del lote" />
      </label>
      <label class="small" style="display:flex;align-items:center;gap:6px;cursor:pointer;">
        <input type="checkbox" id="san-add-expense" checked />
        <span>Si hay costo (&gt;$0), registrarlo también en Gastos</span>
      </label>
      <button type="submit" class="btn btn-primary btn-lg btn-block">💾 Guardar Registro Sanitario</button>
    </form>
  `, (sheet) => {
    sheet.querySelector('#modal-sanidad-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const galponId = sheet.querySelector('#san-galpon').value;
      const g = galpones.find((x) => x.id === galponId) || galpones[0];
      const fecha = sheet.querySelector('#san-fecha').value || getTodayISO();
      const tipo = sheet.querySelector('#san-tipo').value;
      const producto = sheet.querySelector('#san-producto').value.trim();
      const dosis = sheet.querySelector('#san-dosis').value.trim();
      const costo = Math.max(0, Math.round((Number(sheet.querySelector('#san-costo').value) || 0) * 100) / 100);
      const proximaFecha = sheet.querySelector('#san-proxima').value || '';
      const notas = sheet.querySelector('#san-notas').value.trim();
      const addExp = Boolean(sheet.querySelector('#san-add-expense')?.checked);

      await store.addSanidadLog({
        fecha,
        galponId: g?.id || '',
        galponNombre: g?.nombre || 'Galpón',
        tipo,
        producto,
        dosis,
        costo,
        proximaFecha,
        notas,
        completada: false
      });

      if (addExp && costo > 0) {
        await store.addExpense({
          fecha,
          categoria: 'Otros',
          descripcion: `${tipo}: ${producto}${g?.nombre ? ` (${g.nombre})` : ''}`,
          cantidad: 1,
          costoUnitario: costo,
          total: costo,
          estadoPago: 'Pagado',
          notas
        });
      }
      closeModal();
      showToast(`Sanidad registrada: ${tipo} — ${producto}`);
    });
  });
}
